// Conexión del fan con SoundCloud (OAuth 2.1 con PKCE) para dar like, repostear, seguir y comentar
// desde la página de descarga. El token se usa una sola vez, en el regreso, y no se guarda.
import { createHash, randomBytes } from 'node:crypto';
import { signToken, checkToken } from './signing.js';
import { isMock } from './meta.js';
import { ACTIONS } from './gates.js';

const AUTH_URL = 'https://secure.soundcloud.com/authorize';
const TOKEN_URL = 'https://secure.soundcloud.com/oauth/token';
const SIGN_OUT_URL = 'https://secure.soundcloud.com/sign-out';
const API = 'https://api.soundcloud.com';
const STATE_TTL = 10 * 60 * 1000;
const MAX_PENDING = 5000;
const TRACK_TTL = 60 * 60 * 1000;
export const MAX_COMMENT = 300;
// Orden en que se hacen: seguir primero, comentar al final (es lo que más falla).
const ORDER = ['follow', 'like', 'repost', 'comment'];

const env = (k) => (process.env[k] || '').trim();
const clientId = () => env('SOUNDCLOUD_CLIENT_ID');
const clientSecret = () => env('SOUNDCLOUD_CLIENT_SECRET');
export const isSimulated = () => isMock() && !clientId();
export const isConfigured = () => isSimulated() || Boolean(clientId() && clientSecret());

const nativeFetch = (...a) => globalThis.fetch(...a);
let fetchImpl = nativeFetch;
export function _setFetch(fn) {
  fetchImpl = fn || nativeFetch;
}

// La «Redirect URI» de la app de SoundCloud. Tiene que coincidir exacto con la registrada.
export const redirectUri = (base) => env('SOUNDCLOUD_REDIRECT_URI') || `${base}/soundcloud/callback`;

// `state` de un solo uso con lo que el fan eligió. Solo vive en memoria: si el servidor se reinicia
// en medio, el fan vuelve a tocar el botón.
const pending = new Map();
const tracks = new Map();

export function _reset() {
  pending.clear();
  tracks.clear();
}

const fail = (message, status) => Object.assign(new Error(message), { status });

export function startConnect({ gate, actions, comment = '', attemptId = '', base }) {
  if (!isConfigured()) throw fail('La conexión con SoundCloud no está configurada', 503);
  const now = Date.now();
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  if (pending.size >= MAX_PENDING) throw fail('Hay demasiadas conexiones abiertas. Prueba en unos minutos.', 429);
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const uri = redirectUri(base);
  pending.set(state, { gateId: gate.id, code: gate.code, actions, comment, attemptId, verifier, redirectUri: uri, expires: now + STATE_TTL });
  if (isSimulated()) return `/soundcloud/callback?code=simulado&state=${state}`;
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: uri,
    response_type: 'code',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state,
  });
  return `${AUTH_URL}?${q}`;
}

export function takeState(state) {
  const key = String(state || '');
  const entry = pending.get(key);
  pending.delete(key);
  return entry && entry.expires >= Date.now() ? entry : null;
}

async function exchangeCode(code, entry) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId(),
    client_secret: clientSecret(),
    redirect_uri: entry.redirectUri,
    code_verifier: entry.verifier,
    code: String(code || ''),
  });
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json; charset=utf-8' },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.access_token !== 'string') throw fail(`SoundCloud no entregó el acceso (${res.status})`, 502);
  return data.access_token;
}

async function api(token, method, path, body) {
  const res = await fetchImpl(`${API}${path}`, {
    method,
    headers: {
      Authorization: `OAuth ${token}`,
      Accept: 'application/json; charset=utf-8',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw fail(`SoundCloud respondió ${res.status} en ${method} ${path.split('?')[0]}`, res.status);
  return res.status === 204 ? null : res.json().catch(() => null);
}

const URN = /^(?:soundcloud:(?:tracks|users):)?\d+$/;
const urnOf = (obj) => {
  const v = String(obj?.urn || obj?.id || '');
  return URN.test(v) ? v : '';
};

// Tema y artista a partir del enlace guardado en la página. Se recuerda una hora.
async function resolveTrack(token, url) {
  const hit = tracks.get(url);
  if (hit && Date.now() - hit.at < TRACK_TTL) return hit;
  const data = await api(token, 'GET', `/resolve?url=${encodeURIComponent(url)}`);
  const track = urnOf(data);
  if (!track || (data.kind && data.kind !== 'track')) throw fail('Ese enlace de SoundCloud no es un tema', 404);
  const entry = { track, user: urnOf(data.user), at: Date.now() };
  tracks.set(url, entry);
  return entry;
}

// Hace lo que el fan eligió. Cada acción falla por separado: una que no resulta no frena a las demás.
export async function supportTrack(code, entry, gate) {
  const wanted = ORDER.filter((a) => entry.actions.includes(a) && (a !== 'comment' || entry.comment));
  if (isSimulated()) return { done: wanted, failed: [], profile: { permalink: 'fan-simulado' } };
  const token = await exchangeCode(code, entry);
  const done = [];
  const failed = [];
  let profile = null;
  try {
    // Usuario del fan, solo si dejó sus datos con aceptación (para su ficha en la lista de fans).
    if (entry.attemptId) {
      const me = await api(token, 'GET', '/me').catch((e) => console.error(`SoundCloud (${gate.slug}, perfil): ${e.message}`));
      if (typeof me?.permalink === 'string') profile = { permalink: me.permalink.slice(0, 64) };
    }
    const { track, user } = await resolveTrack(token, gate.soundcloudUrl);
    const calls = {
      follow: () => (user ? api(token, 'PUT', `/me/followings/${user}`) : Promise.reject(fail('Sin artista', 404))),
      like: () => api(token, 'POST', `/likes/tracks/${track}`),
      repost: () => api(token, 'POST', `/reposts/tracks/${track}`),
      comment: () => api(token, 'POST', `/tracks/${track}/comments`, { comment: { body: entry.comment } }),
    };
    for (const a of wanted) {
      try {
        await calls[a]();
        done.push(a);
      } catch (e) {
        console.error(`SoundCloud (${gate.slug}, ${a}): ${e.message}`);
        failed.push(a);
      }
    }
  } catch (e) {
    console.error(`SoundCloud (${gate.slug}): ${e.message}`);
    for (const a of wanted) if (!done.includes(a)) failed.push(a);
  } finally {
    // Se cierra la sesión del token: FlashReply no conserva acceso a la cuenta del fan.
    fetchImpl(SIGN_OUT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: token }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }
  return { done, failed, profile };
}

// Permiso para descargar tras conectar SoundCloud (páginas que lo exigen, como Droploud). Vale una hora.
const UNLOCK_TTL = 60 * 60 * 1000;
// El permiso incluye solo el identificador del intento, también cubierto por la firma.
// Se siguen aceptando los permisos anteriores y los de páginas sin registro.
export function unlockToken(gateId, now = Date.now(), attemptId = '') {
  const prefix = attemptId ? attemptId + '.' : '';
  return prefix + signToken('sc-unlock', prefix + gateId, UNLOCK_TTL, now);
}

export function readUnlock(gateId, token, now = Date.now()) {
  const match = /^(?:([a-f0-9]{24})\.)?(\d{13}\.[A-Za-z0-9_-]+)$/.exec(String(token || ''));
  if (!match) return null;
  const [, attemptId = '', signed] = match;
  const prefix = attemptId ? attemptId + '.' : '';
  return checkToken('sc-unlock', prefix + gateId, signed, now) ? { attemptId } : null;
}
export const checkUnlock = (gateId, token, now) => !!readUnlock(gateId, token, now);

// Lo que el formulario manda: solo acciones conocidas y activas en la página.
export function pickActions(raw, allowed) {
  const list = (Array.isArray(raw) ? raw : [raw]).filter((v) => typeof v === 'string');
  return ACTIONS.filter((a) => list.includes(a) && allowed.includes(a));
}
