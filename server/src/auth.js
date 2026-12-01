// Contraseña para usar la app cuando está publicada (Railway). Sin APP_PASSWORD no se pide nada,
// pero entonces el servidor solo acepta escuchar en localhost (ver index.js).
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const COOKIE = 'igc_session';
const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 15 * 60 * 1000;

export const authRequired = () => Boolean(process.env.APP_PASSWORD);

// Sin SESSION_SECRET se usa uno aleatorio: funciona, pero las sesiones se pierden al reiniciar.
const secret = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url');

const sameText = (a, b) => {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
};

// La sesión es "vencimiento.firma". Va en una cookie (frontend servido por este mismo servidor)
// o como `Authorization: Bearer` (frontend en otro dominio, donde el navegador bloquea las cookies).
export function createSessionToken() {
  const expires = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
  return `${expires}.${sign(String(expires))}`;
}

export function createSessionCookie(req, token = createSessionToken()) {
  const secure = req.secure ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 24 * 3600}${secure}`;
}

function validToken(token) {
  const [expires, mac] = String(token || '').split('.');
  if (!expires || !mac || !(Number(expires) > Date.now())) return false;
  return sameText(mac, sign(expires));
}

export const clearSessionCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

export function isAuthenticated(req) {
  if (!authRequired()) return true;
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (bearer) return validToken(bearer);
  const raw = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  return Boolean(raw) && validToken(raw.slice(COOKIE.length + 1));
}

// Intentos fallidos por IP, para frenar a quien intente adivinar la contraseña.
const fails = new Map();

export function checkPassword(req, password) {
  const ip = req.ip || 'desconocida';
  const now = Date.now();
  const recent = (fails.get(ip) || []).filter((t) => now - t < FAIL_WINDOW_MS);
  if (recent.length >= MAX_FAILS) return { ok: false, blocked: true };
  if (typeof password === 'string' && sameText(password, process.env.APP_PASSWORD)) {
    fails.delete(ip);
    return { ok: true };
  }
  fails.set(ip, [...recent, now]);
  return { ok: false, blocked: recent.length + 1 >= MAX_FAILS };
}
