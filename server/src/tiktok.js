// TikTok: conectar la cuenta (Login Kit, OAuth) y publicar videos con la Content Posting API (Direct Post).
// Documentación: developers.tiktok.com › Content Posting API y Login Kit for Web.
//
// - Hasta que TikTok audite la app, todo lo que se publica queda en «Solo yo» (SELF_ONLY), la cuenta tiene que
//   estar en privado al publicar y solo 5 cuentas pueden publicar cada 24 h. Con TIKTOK_AUDITED=1 se habilitan
//   las demás opciones de privacidad que TikTok le ofrezca a la cuenta.
// - Los tokens se guardan en data/tiktok.json (con MOCK_META=1, en data/tiktok.mock.json). El de acceso dura 2 h
//   y se renueva solo con el de renovación (180 días), que TikTok cambia en cada renovación.
// - Con MOCK_META=1 y sin TIKTOK_CLIENT_KEY no se llama a TikTok: la cuenta y la publicación son simuladas.
import { randomBytes } from 'node:crypto';
import { promises as fs, createReadStream } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { isMock } from './meta.js';

const AUTH_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const API = 'https://open.tiktokapis.com';
export const SCOPES = ['user.info.basic', 'video.publish'];
export const PRIVACY = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'];
export const MAX_TITLE = 2200;
const STATE_TTL = 15 * 60 * 1000;
const REFRESH_MARGIN = 5 * 60 * 1000;
const MB = 1024 * 1024;
const CHUNK = 10 * MB;
const SINGLE_MAX = 64 * MB;

const err = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });

// Para las pruebas: reemplazar fetch sin tocar el global.
let doFetch = (...a) => globalThis.fetch(...a);
export function _setFetch(fn) {
  doFetch = fn || ((...a) => globalThis.fetch(...a));
}

const env = (k) => (process.env[k] || '').trim();
const clientKey = () => env('TIKTOK_CLIENT_KEY');
const clientSecret = () => env('TIKTOK_CLIENT_SECRET');
export const isSimulated = () => isMock() && !clientKey();
export const isConfigured = () => isSimulated() || Boolean(clientKey() && clientSecret());
export const isAudited = () => /^(1|true|si|sí|yes)$/i.test(env('TIKTOK_AUDITED'));
const publicBase = () => env('PUBLIC_URL').replace(/\/$/, '');
export const redirectUri = () => env('TIKTOK_REDIRECT_URI') || (publicBase() ? `${publicBase()}/tiktok/callback` : '');

// ---------- Tokens ----------
const fileName = () => path.join(dataDir, isMock() ? 'tiktok.mock.json' : 'tiktok.json');
let cache;

async function load() {
  if (cache !== undefined) return cache;
  try {
    cache = JSON.parse(await fs.readFile(fileName(), 'utf8'));
    if (!cache || typeof cache !== 'object' || !cache.accessToken) cache = null;
  } catch {
    cache = null;
  }
  return cache;
}

async function save(value) {
  cache = value;
  await fs.mkdir(dataDir, { recursive: true });
  if (!value) return fs.rm(fileName(), { force: true });
  const f = fileName();
  await fs.writeFile(`${f}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600 });
  await fs.rename(`${f}.tmp`, f);
}

// Solo para las pruebas.
export function _reload() {
  cache = undefined;
  states.clear();
}

function fromTokenResponse(d, now = Date.now()) {
  return {
    accessToken: d.access_token,
    expiresAt: now + Number(d.expires_in || 0) * 1000,
    refreshToken: d.refresh_token,
    refreshExpiresAt: now + Number(d.refresh_expires_in || 0) * 1000,
    openId: d.open_id,
    scope: String(d.scope || ''),
  };
}

async function tokenRequest(params) {
  const res = await doFetch(`${API}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: clientKey(), client_secret: clientSecret(), ...params }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error || !d.access_token) {
    throw err(`TikTok no entregó el token: ${d.error_description || d.error || `error ${res.status}`}`, 502, { code: d.error });
  }
  return d;
}

// Token de acceso vigente; lo renueva si vence en menos de 5 min.
async function accessToken() {
  const t = await load();
  if (!t) throw err('Conecta tu cuenta de TikTok primero.', 409, { code: 'not_connected' });
  if (isSimulated()) return t.accessToken;
  if (t.expiresAt - Date.now() > REFRESH_MARGIN) return t.accessToken;
  if (t.refreshExpiresAt && t.refreshExpiresAt < Date.now()) {
    throw err('La conexión con TikTok venció (dura 180 días). Vuelve a conectar la cuenta.', 401, { code: 'access_token_invalid' });
  }
  const d = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refreshToken });
  await save({ ...t, ...fromTokenResponse(d) });
  return cache.accessToken;
}

// ---------- Conectar (OAuth) ----------
// `state` de un solo uso, creado con sesión iniciada: así el regreso desde TikTok (que no trae la cookie
// de sesión, porque es SameSite=Strict) solo se acepta si lo empezó alguien con la contraseña de la app.
const states = new Map();

function safeReturn(returnTo) {
  const base = publicBase();
  const allowed = new Set([base, ...env('ALLOWED_ORIGINS').split(',').map((o) => o.trim().replace(/\/$/, ''))].filter(Boolean));
  try {
    const u = new URL(String(returnTo || ''));
    if (allowed.has(u.origin)) return `${u.origin}${u.pathname}${u.hash}`;
  } catch {}
  return base ? `${base}/` : '/';
}

export function startConnect({ returnTo } = {}) {
  if (!isConfigured()) throw err('Faltan TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET en el servidor.', 400, { code: 'not_configured' });
  if (!isSimulated() && !redirectUri()) throw err('Falta PUBLIC_URL en el servidor: TikTok tiene que volver a una dirección https fija.', 400);
  const now = Date.now();
  for (const [k, v] of states) if (v.expires < now) states.delete(k);
  const state = randomBytes(24).toString('base64url');
  states.set(state, { expires: now + STATE_TTL, returnTo: safeReturn(returnTo) });
  if (isSimulated()) return { url: `/tiktok/callback?code=simulado&scopes=${SCOPES.join(',')}&state=${state}` };
  const q = new URLSearchParams({ client_key: clientKey(), scope: SCOPES.join(','), response_type: 'code', redirect_uri: redirectUri(), state });
  return { url: `${AUTH_URL}?${q}` };
}

// Regreso desde TikTok. Devuelve a dónde mandar el navegador, con ?tiktok=ok o ?tiktok=error&motivo=….
export async function finishConnect(query) {
  const entry = states.get(String(query.state || ''));
  states.delete(String(query.state || ''));
  if (!entry || entry.expires < Date.now()) {
    return withResult(safeReturn(''), 'error', 'El enlace para conectar TikTok venció o no es válido. Vuelve a intentarlo desde FlashReply.');
  }
  const back = (result, motivo) => withResult(entry.returnTo, result, motivo);
  if (query.error) return back('error', query.error === 'access_denied' ? 'Cancelaste la conexión en TikTok.' : `TikTok respondió: ${query.error_description || query.error}`);
  if (!query.code) return back('error', 'TikTok no devolvió el código de autorización.');
  const granted = String(query.scopes || '').split(',');
  if (!granted.includes('video.publish')) return back('error', 'No se dio el permiso para publicar videos (video.publish). Vuelve a conectar y déjalo activado.');
  try {
    let token;
    if (isSimulated()) {
      token = { accessToken: 'simulado', expiresAt: Date.now() + 2 * 3600 * 1000, refreshToken: 'simulado', refreshExpiresAt: Date.now() + 180 * 86400 * 1000, openId: 'simulado', scope: SCOPES.join(',') };
    } else {
      token = fromTokenResponse(await tokenRequest({ grant_type: 'authorization_code', code: String(query.code), redirect_uri: redirectUri() }));
    }
    if (!token.scope.split(',').includes('video.publish')) return back('error', 'El token de TikTok no trae el permiso video.publish.');
    await save({ ...token, connectedAt: new Date().toISOString() });
    const info = await creatorInfo().catch(() => null);
    if (info) await save({ ...cache, username: info.creator_username, nickname: info.creator_nickname });
    return back('ok');
  } catch (e) {
    return back('error', e.message);
  }
}

function withResult(url, result, motivo) {
  const [base, hash = ''] = url.split('#');
  const q = new URLSearchParams({ tiktok: result, ...(motivo && { motivo }) });
  return `${base}${base.includes('?') ? '&' : '?'}${q}${hash ? `#${hash}` : ''}`;
}

export async function disconnect() {
  const t = await load();
  if (t && !isSimulated()) {
    await doFetch(`${API}/v2/oauth/revoke/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: clientKey(), client_secret: clientSecret(), token: t.accessToken }),
    }).catch(() => {}); // si TikTok no responde, igual se olvida aquí
  }
  await save(null);
  return { ok: true };
}

// ---------- API ----------
const MESSAGES = {
  access_token_invalid: 'La conexión con TikTok venció. Vuelve a conectar la cuenta.',
  scope_not_authorized: 'Falta el permiso video.publish. Vuelve a conectar TikTok y déjalo activado.',
  spam_risk_too_many_posts: 'TikTok no deja publicar más hoy desde esta cuenta (límite diario).',
  spam_risk_user_banned_from_posting: 'TikTok tiene bloqueada la publicación en esta cuenta.',
  reached_active_user_cap: 'La app ya alcanzó el máximo de cuentas que pueden publicar hoy (sin auditar son 5 cada 24 h).',
  unaudited_client_can_only_post_to_private_accounts: 'Mientras TikTok no apruebe la app, la cuenta tiene que estar en privado para publicar. En TikTok: Perfil › Configuración y privacidad › Privacidad › Cuenta privada.',
  privacy_level_option_mismatch: 'Esa privacidad ya no está disponible para la cuenta. Elige otra.',
  rate_limit_exceeded: 'TikTok pidió esperar un poco: demasiadas solicitudes seguidas.',
  url_ownership_unverified: 'TikTok solo descarga enlaces de dominios verificados.',
};

async function call(pathName, body) {
  const token = await accessToken();
  const res = await doFetch(`${API}${pathName}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(body || {}),
  });
  const d = await res.json().catch(() => ({}));
  const code = d.error?.code;
  if (!res.ok || (code && code !== 'ok')) {
    const message = MESSAGES[code] || `TikTok: ${d.error?.message || code || `error ${res.status}`}`;
    if (code === 'access_token_invalid') await save(null); // ya no sirve: que la pantalla pida conectar de nuevo
    throw err(message, res.status >= 400 ? res.status : 400, { code, final: !(res.status >= 500 || res.status === 429 || code === 'rate_limit_exceeded') });
  }
  return d.data || {};
}

const MOCK_CREATOR = {
  creator_avatar_url: '',
  creator_username: 'cuenta_demo',
  creator_nickname: 'Cuenta demo',
  privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
  comment_disabled: false,
  duet_disabled: false,
  stitch_disabled: true,
  max_video_post_duration_sec: 600,
};

// Datos actuales de la cuenta para la pantalla de publicar (TikTok pide pedirlos cada vez).
export async function creatorInfo() {
  if (isSimulated()) {
    await accessToken();
    return { ...MOCK_CREATOR };
  }
  return call('/v2/post/publish/creator_info/query/');
}

// Lo que necesita la pantalla: si está configurado, conectado, y las opciones de la cuenta.
export async function getStatus() {
  const base = { configured: isConfigured(), audited: isAudited(), simulated: isSimulated(), redirectUri: redirectUri(), connected: false };
  const t = await load();
  if (!t) return base;
  try {
    const creator = await creatorInfo();
    if (creator.creator_username && (creator.creator_username !== t.username || creator.creator_nickname !== t.nickname)) {
      await save({ ...cache, username: creator.creator_username, nickname: creator.creator_nickname });
    }
    return { ...base, connected: true, creator };
  } catch (e) {
    if (!(await load())) return { ...base, error: e.message };
    return { ...base, connected: true, username: t.username, nickname: t.nickname, error: e.message };
  }
}

// Privacidades que se pueden elegir: las que TikTok ofrece a la cuenta y, sin auditar, solo «Solo yo».
export const allowedPrivacy = (options = PRIVACY) => options.filter((o) => PRIVACY.includes(o) && (isAudited() || o === 'SELF_ONLY'));

// Revisa las opciones de TikTok que manda la pantalla. Lanza un error con el motivo si algo no corresponde.
export function validateOptions(input) {
  const v = input && typeof input === 'object' ? input : {};
  const privacy = String(v.privacy || '');
  if (!PRIVACY.includes(privacy)) throw err('Elige quién puede ver el video en TikTok.');
  if (!isAudited() && privacy !== 'SELF_ONLY') throw err('Mientras TikTok no apruebe la app, los videos solo pueden publicarse como «Solo yo».');
  const disclose = v.disclose === true;
  const yourBrand = disclose && v.yourBrand === true;
  const branded = disclose && v.branded === true;
  if (disclose && !yourBrand && !branded) throw err('Indica si el video te promociona a ti, a un tercero o a ambos.');
  if (branded && privacy === 'SELF_ONLY') throw err('El contenido de marca no puede ser privado: elige otra privacidad o quita «Contenido de marca».');
  return {
    privacy,
    allowComment: v.allowComment === true,
    allowDuet: v.allowDuet === true,
    allowStitch: v.allowStitch === true,
    yourBrand,
    branded,
  };
}

// Revisa las opciones contra lo que TikTok permite hoy a la cuenta.
export function checkAgainstCreator(opts, creator) {
  const options = allowedPrivacy(creator.privacy_level_options || []);
  if (!options.includes(opts.privacy)) throw err('Esa privacidad no está disponible para tu cuenta de TikTok ahora. Elige otra.', 409);
  return {
    ...opts,
    allowComment: opts.allowComment && !creator.comment_disabled,
    allowDuet: opts.allowDuet && !creator.duet_disabled,
    allowStitch: opts.allowStitch && !creator.stitch_disabled,
  };
}

// Cómo partir el archivo: hasta 64 MB va en un solo envío; si no, trozos de 10 MB y el último absorbe el resto.
export function chunkPlan(size) {
  if (!(size > 0)) throw err('El archivo está vacío.');
  if (size <= SINGLE_MAX) return { chunkSize: size, count: 1 };
  return { chunkSize: CHUNK, count: Math.floor(size / CHUNK) };
}

export function postBody(p, opts, size) {
  const plan = chunkPlan(size);
  return {
    post_info: {
      title: p.caption || '',
      privacy_level: opts.privacy,
      disable_comment: !opts.allowComment,
      disable_duet: !opts.allowDuet,
      disable_stitch: !opts.allowStitch,
      ...(p.thumbOffsetMs !== undefined && { video_cover_timestamp_ms: p.thumbOffsetMs }),
      brand_content_toggle: opts.branded,
      brand_organic_toggle: opts.yourBrand,
    },
    source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.count },
  };
}

async function readRange(file, start, end) {
  const parts = [];
  for await (const c of createReadStream(file, { start, end })) parts.push(c);
  return Buffer.concat(parts);
}

async function uploadFile(uploadUrl, file, size, mime, onStep) {
  const { chunkSize, count } = chunkPlan(size);
  for (let i = 0; i < count; i++) {
    const start = i * chunkSize;
    const end = i === count - 1 ? size - 1 : start + chunkSize - 1;
    onStep(count > 1 ? `Subiendo a TikTok ${i + 1} de ${count}` : 'Subiendo a TikTok');
    const body = await readRange(file, start, end);
    const res = await doFetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mime, 'Content-Length': String(body.length), 'Content-Range': `bytes ${start}-${end}/${size}` },
      body,
    });
    if (![200, 201, 206].includes(res.status)) {
      throw err(`TikTok rechazó la subida del video (error ${res.status}).`, res.status, { final: !(res.status >= 500) });
    }
  }
}

const FAIL_REASONS = {
  file_format_check_failed: 'TikTok no aceptó el formato del video (usa MP4 con H.264).',
  duration_check_failed: 'El video es más largo de lo que tu cuenta puede publicar.',
  frame_rate_check_failed: 'TikTok pide entre 23 y 60 cuadros por segundo.',
  picture_size_check_failed: 'TikTok pide entre 360 y 4096 píxeles de alto y de ancho.',
  internal: 'TikTok tuvo un error interno al procesarlo.',
  publish_cancelled: 'La publicación se canceló en TikTok.',
  auth_removed: 'Se quitó el acceso de FlashReply en TikTok.',
  spam_risk_too_many_posts: MESSAGES.spam_risk_too_many_posts,
  spam_risk_user_banned_from_posting: MESSAGES.spam_risk_user_banned_from_posting,
  spam_risk_text: 'TikTok marcó la descripción como posible spam.',
  spam_risk: 'TikTok lo marcó como posible spam.',
};

export async function fetchStatus(publishId) {
  if (isSimulated()) return { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] };
  return call('/v2/post/publish/status/fetch/', { publish_id: publishId });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pollMs = () => (isSimulated() ? 50 : 10 * 1000);
const WAIT_LIMIT = 15 * 60 * 1000;

// Publica un video ya guardado en el servidor. `hooks.step` informa el avance; `hooks.sent` se llama cuando
// TikTok ya recibió todo (desde ahí reintentar podría duplicar el video).
export async function publishVideo(p, { file, size, mime = 'video/mp4' }, hooks = {}) {
  const step = hooks.step || (() => {});
  step('Revisando la cuenta de TikTok');
  const creator = await creatorInfo();
  const opts = checkAgainstCreator(p.tiktok, creator);
  let publishId;
  if (isSimulated()) {
    publishId = `simulado-${randomBytes(6).toString('hex')}`;
  } else {
    step('Preparando la publicación en TikTok');
    const d = await call('/v2/post/publish/video/init/', postBody(p, opts, size));
    publishId = d.publish_id;
    await uploadFile(d.upload_url, file, size, mime, step);
  }
  await hooks.sent?.(publishId);
  step('TikTok está procesando el video');
  const deadline = Date.now() + WAIT_LIMIT;
  while (Date.now() < deadline) {
    await sleep(pollMs());
    let s;
    try {
      s = await fetchStatus(publishId);
    } catch (e) {
      if (e.final === false) continue; // TikTok caído o límite: se vuelve a consultar
      throw e;
    }
    if (s.status === 'PUBLISH_COMPLETE') {
      const id = (s.publicaly_available_post_id || [])[0];
      const user = creator.creator_username;
      return { publishId, postId: id ? String(id) : '', permalink: id && user ? `https://www.tiktok.com/@${user}/video/${id}` : user ? `https://www.tiktok.com/@${user}` : '' };
    }
    if (s.status === 'FAILED') throw err(FAIL_REASONS[s.fail_reason] || `TikTok no pudo publicarlo (${s.fail_reason || 'sin motivo'}).`, 400, { final: true });
  }
  throw err('TikTok tardó más de 15 minutos en procesar el video.', 504, { final: true });
}
