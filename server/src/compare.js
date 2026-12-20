// Comparar tu cuenta con otras cuentas profesionales (otros DJs, productores) con Business Discovery de Meta.
//
// Business Discovery solo existe en la API de Instagram con inicio de sesión de Facebook:
// pide un token de Facebook (empieza con EAA) con instagram_basic, instagram_manage_insights y
// pages_read_engagement, más el id de tu cuenta de Instagram. Con el token de Instagram Login (IGAA) no se puede.
// Para no cambiar el token del resto de la app, se puede dar uno aparte solo para esto:
// COMPARE_ACCESS_TOKEN y COMPARE_IG_USER_ID. Sin ellos se usan IG_ACCESS_TOKEN e IG_USER_ID.
// Solo devuelve datos públicos de cuentas Business o Creator: seguidores, cantidad de publicaciones y,
// por publicación, me gusta, comentarios y vistas. Cuentas personales o con restricción de edad: nada.
//
// La lista de cuentas y una foto por día de sus números quedan en data/compare.json.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { getMe, memo } from './meta.js';

const file = path.join(dataDir, 'compare.json');
export const MAX_ACCOUNTS = 20;
const MAX_SNAPSHOTS = 365; // una por día y cuenta
const RECENT = 25; // publicaciones recientes que se miran para los promedios
const DAY = 24 * 3600 * 1000;

// ---------- Nombre de usuario ----------
// Acepta «@usuario», «usuario» o un enlace a instagram.com/usuario. Devuelve '' si no es válido.
export function parseUsername(input) {
  if (typeof input !== 'string') return '';
  let s = input.trim();
  const url = s.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)/i);
  if (url) s = url[1];
  s = s.replace(/^@/, '').toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(s) && !/^\.|\.$|\.\./.test(s) ? s : '';
}

// ---------- ¿El token sirve para esto? ----------
// ok: se puede consultar. Si no, `reason` y un mensaje para mostrar en la pantalla.
// Token e id que usa esta pestaña: los propios si están, si no los de la app.
export function discoveryCreds(env = process.env) {
  const own = (env.COMPARE_ACCESS_TOKEN || '').trim();
  return own
    ? { token: own, igUserId: (env.COMPARE_IG_USER_ID || '').trim(), separate: true }
    : { token: (env.IG_ACCESS_TOKEN || '').trim(), igUserId: (env.IG_USER_ID || '').trim(), separate: false };
}

export function discoveryMode(env = process.env) {
  if (env.MOCK_META === '1') return { ok: true, mock: true };
  const { token, igUserId, separate } = discoveryCreds(env);
  if (!token) return { ok: false, reason: 'no_token', message: 'Falta IG_ACCESS_TOKEN en el archivo .env.' };
  if (/^IG/.test(token)) {
    return {
      ok: false,
      reason: 'instagram_login',
      message: separate
        ? 'COMPARE_ACCESS_TOKEN es de Instagram Login (empieza con IG). Esta pestaña necesita un token de Facebook (empieza con EAA).'
        : 'Tu token es de Instagram Login (empieza con IG). Comparar cuentas usa Business Discovery, que Meta solo ofrece con un token de Facebook (empieza con EAA). Puedes agregarlo aparte en COMPARE_ACCESS_TOKEN y COMPARE_IG_USER_ID, sin cambiar el token del resto de la app.',
    };
  }
  if (!igUserId) {
    const name = separate ? 'COMPARE_IG_USER_ID' : 'IG_USER_ID';
    return {
      ok: false,
      reason: 'missing_ig_user_id',
      message: `Para comparar cuentas con un token de Facebook falta ${name} (el id de tu cuenta de Instagram profesional) en las variables.`,
    };
  }
  return { ok: true };
}

// ---------- Llamada a Meta ----------
const FULL_MEDIA = 'id,timestamp,media_type,media_product_type,like_count,comments_count,view_count,permalink';
const BASIC_MEDIA = 'id,timestamp,like_count,comments_count';
export const discoveryFields = (username, media = FULL_MEDIA) =>
  `business_discovery.username(${username}){username,biography,website,followers_count,media_count,media.limit(${RECENT}){${media}}}`;

async function graph(env, fields) {
  const base = env.META_BASE_URL || 'https://graph.facebook.com';
  const { token, igUserId } = discoveryCreds(env);
  const url = new URL(`${base}/${env.IG_API_VERSION || 'v23.0'}/${igUserId}`);
  url.searchParams.set('fields', fields);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  console.log(`[meta] GET business_discovery ${res.status}${data?.error ? ` error ${data.error.code}: ${data.error.message}` : ''}`);
  if (!res.ok) {
    const e = data?.error || {};
    throw Object.assign(new Error(e.message || `HTTP ${res.status}`), { status: res.status, code: e.code, subcode: e.error_subcode });
  }
  return data;
}

// Errores de Meta en palabras de la app.
export function explainError(e, username) {
  const msg = String(e?.message || '');
  if (e?.code === 110 || /cannot find user|invalid user id/i.test(msg) || e?.subcode === 2207013) {
    return { status: 404, message: `No encontré @${username}, o no es una cuenta profesional (Business o Creator). Las cuentas personales no se pueden consultar.` };
  }
  if (e?.code === 190) return { status: 401, message: 'El token venció o no es válido. Genera uno nuevo en tu app de Meta.' };
  if (e?.code === 10 || e?.code === 200 || /permission/i.test(msg)) {
    return { status: 403, message: 'Al token le falta un permiso. Business Discovery pide instagram_basic, instagram_manage_insights y pages_read_engagement.' };
  }
  if (e?.code === 4 || e?.code === 17 || e?.code === 32 || e?.code === 613) {
    return { status: 429, message: 'Meta pide esperar: se hicieron muchas consultas en la última hora. Prueba más tarde.' };
  }
  return { status: e?.status && e.status < 600 ? e.status : 502, message: msg || 'Meta no respondió' };
}

// Datos simulados (MOCK_META=1): números estables por nombre, sin llamar a Meta.
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
function mockAccount(username) {
  if (username.startsWith('noexiste')) throw Object.assign(new Error('Invalid user id'), { status: 400, code: 110 });
  const h = hash(username);
  const followers = 2000 + (h % 80000);
  const media = Array.from({ length: 12 }, (_, i) => ({
    id: `mock_${username}_${i}`,
    timestamp: new Date(Date.now() - (i * (2 + (h % 4)) + 1) * DAY).toISOString(),
    media_product_type: i % 3 ? 'REELS' : 'FEED',
    like_count: Math.round(followers * (0.01 + ((h >>> i) % 5) / 200)),
    comments_count: (h >>> (i + 2)) % 40,
    view_count: i % 3 ? Math.round(followers * (0.3 + ((h >>> i) % 7) / 10)) : undefined,
  }));
  return { username, followers_count: followers, media_count: 80 + (h % 600), media: { data: media } };
}

// Una cuenta tal como la devuelve Business Discovery. Si Meta rechaza algún campo de las publicaciones
// (cambia seguido qué existe, p. ej. view_count), se vuelve a pedir con lo mínimo.
export async function fetchAccount(username, env = process.env) {
  if (env.MOCK_META === '1') return mockAccount(username);
  try {
    return (await graph(env, discoveryFields(username))).business_discovery;
  } catch (e) {
    if (e.status !== 400 || e.code === 110 || e.subcode === 2207013) throw e;
    return (await graph(env, discoveryFields(username, BASIC_MEDIA))).business_discovery;
  }
}

// ---------- Resumen ----------
const avg = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
const nums = (list, key) => list.map((m) => m[key]).filter((v) => Number.isFinite(v));

// Números comparables de una cuenta: lo de Meta más promedios de sus publicaciones recientes.
export function summarize(raw, now = Date.now()) {
  const media = (raw?.media?.data || []).filter((m) => m && m.timestamp);
  const last30 = media.filter((m) => now - Date.parse(m.timestamp) <= 30 * DAY);
  const likes = avg(nums(media, 'like_count'));
  const comments = avg(nums(media, 'comments_count'));
  const views = avg(nums(media.filter((m) => m.media_product_type === 'REELS' || m.media_type === 'VIDEO'), 'view_count'));
  const followers = Number.isFinite(raw?.followers_count) ? raw.followers_count : null;
  // Interacción: (me gusta + comentarios promedio) / seguidores. Si la cuenta oculta los me gusta no se calcula:
  // con solo comentarios saldría muy baja y no se podría comparar con las demás.
  const engagement = followers && likes != null
    ? Math.round(((likes + (comments || 0)) / followers) * 10000) / 100
    : null;
  return {
    username: raw?.username || '',
    followers,
    mediaCount: Number.isFinite(raw?.media_count) ? raw.media_count : null,
    postsLast30: media.length ? last30.length : null,
    // Si las 25 recientes son todas de los últimos 30 días, publica al menos eso (el conteo queda corto).
    postsLast30Capped: media.length >= RECENT && last30.length === media.length,
    lastPostAt: media[0]?.timestamp || null,
    avgLikes: likes,
    avgComments: comments,
    avgViews: views,
    engagement,
    sample: media.length,
    likesHidden: media.length > 0 && likes == null,
  };
}

// ---------- Guardado ----------
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const SNAP_KEYS = ['followers', 'mediaCount', 'avgLikes', 'avgComments', 'avgViews', 'engagement'];

export function sanitizeStore(input) {
  const out = { accounts: [], snapshots: {} };
  if (!isObject(input)) return out;
  if (Array.isArray(input.accounts)) {
    out.accounts = [...new Set(input.accounts.map(parseUsername).filter(Boolean))].slice(0, MAX_ACCOUNTS);
  }
  if (isObject(input.snapshots)) {
    for (const [user, list] of Object.entries(input.snapshots)) {
      if (!parseUsername(user) || !Array.isArray(list)) continue;
      out.snapshots[user] = list
        .filter((s) => isObject(s) && /^\d{4}-\d{2}-\d{2}$/.test(s.date))
        .map((s) => ({ date: s.date, ...Object.fromEntries(SNAP_KEYS.filter((k) => Number.isFinite(s[k])).map((k) => [k, s[k]])) }))
        .slice(-MAX_SNAPSHOTS);
    }
  }
  return out;
}

async function load() {
  try {
    return sanitizeStore(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch {
    return { accounts: [], snapshots: {} };
  }
}

// Escrituras en fila y atómicas (archivo temporal + rename), como el resto de data/.
let queue = Promise.resolve();
function update(change) {
  const write = async () => {
    const next = sanitizeStore(change(await load()));
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(next, null, 2));
    await fs.rename(`${file}.tmp`, file);
    return next;
  };
  queue = queue.then(write, write);
  return queue;
}

// Fecha local del servidor (Railway usa UTC; alcanza para una foto por día).
const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

// Agrega o reemplaza la foto del día de cada cuenta.
export function addSnapshots(store, summaries, now = Date.now()) {
  const date = today(now);
  const snapshots = { ...store.snapshots };
  for (const s of summaries) {
    if (!s?.username) continue;
    const snap = { date, ...Object.fromEntries(SNAP_KEYS.filter((k) => Number.isFinite(s[k])).map((k) => [k, s[k]])) };
    const list = (snapshots[s.username] || []).filter((x) => x.date !== date);
    snapshots[s.username] = [...list, snap].slice(-MAX_SNAPSHOTS);
  }
  return { ...store, snapshots };
}

// Cambio de seguidores contra la foto más vieja de hace al menos `days` días (o la más vieja que haya).
export function followerChange(list = [], days = 7, now = Date.now()) {
  const current = list.at(-1);
  if (!current || !Number.isFinite(current.followers)) return null;
  const limit = today(now - days * DAY);
  const older = [...list].reverse().find((s) => s.date <= limit && Number.isFinite(s.followers));
  const base = older || list.find((s) => Number.isFinite(s.followers));
  if (!base || base === current) return null;
  return { since: base.date, diff: current.followers - base.followers };
}

// ---------- Uso desde las rutas ----------
const cache = memo(30 * 60 * 1000); // Business Discovery cuenta contra el límite por hora de tu cuenta

async function lookup(username, fresh) {
  try {
    return { ...summarize(await cache(username, () => fetchAccount(username), { fresh })), username };
  } catch (e) {
    return { username, error: explainError(e, username).message };
  }
}

export async function getCompare({ fresh = false } = {}) {
  const mode = discoveryMode();
  const store = await load();
  if (!mode.ok) return { mode, own: null, accounts: store.accounts.map((username) => ({ username })), history: store.snapshots };

  const me = await getMe().catch(() => null);
  const own = me?.username ? parseUsername(me.username) : '';
  const names = [...new Set([own, ...store.accounts].filter(Boolean))];
  const rows = [];
  for (let i = 0; i < names.length; i += 4) rows.push(...(await Promise.all(names.slice(i, i + 4).map((u) => lookup(u, fresh)))));

  const saved = await update((s) => addSnapshots(s, rows.filter((r) => !r.error)));
  const withChange = rows.map((r) => ({ ...r, own: r.username === own, change7: followerChange(saved.snapshots[r.username]), change30: followerChange(saved.snapshots[r.username], 30) }));
  return {
    mode,
    own: withChange.find((r) => r.own) || null,
    accounts: withChange.filter((r) => !r.own),
    history: saved.snapshots,
  };
}

export async function addAccount(input) {
  const username = parseUsername(input);
  if (!username) throw Object.assign(new Error('Escribe un nombre de usuario de Instagram válido (por ejemplo @artbat).'), { status: 400 });
  const store = await load();
  if (discoveryMode().ok) {
    const me = await getMe().catch(() => null);
    if (me?.username && parseUsername(me.username) === username) {
      throw Object.assign(new Error('Esa es tu cuenta: ya aparece en la tabla.'), { status: 409 });
    }
  }
  if (store.accounts.includes(username)) throw Object.assign(new Error(`@${username} ya está en la lista.`), { status: 409 });
  if (store.accounts.length >= MAX_ACCOUNTS) throw Object.assign(new Error(`Máximo ${MAX_ACCOUNTS} cuentas.`), { status: 400 });
  // Si el token sirve, se comprueba antes de guardarla; si no, se guarda igual para cuando cambies el token.
  if (discoveryMode().ok) {
    try {
      await cache(username, () => fetchAccount(username), { fresh: true });
    } catch (e) {
      const { status, message } = explainError(e, username);
      throw Object.assign(new Error(message), { status });
    }
  }
  await update((s) => ({ ...s, accounts: [...s.accounts.filter((a) => a !== username), username] }));
  return { username };
}

// Quitar una cuenta borra también sus fotos guardadas.
export async function removeAccount(input) {
  const username = parseUsername(input);
  if (!username) throw Object.assign(new Error('Cuenta no válida'), { status: 400 });
  await update((s) => {
    const { [username]: _, ...snapshots } = s.snapshots;
    return { accounts: s.accounts.filter((a) => a !== username), snapshots };
  });
  return { ok: true };
}

