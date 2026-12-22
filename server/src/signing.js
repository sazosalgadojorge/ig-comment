// Permisos firmados de corta duración («vencimiento.firma») para las páginas de descarga:
// desbloquear tras conectar SoundCloud y bajar el archivo guardado en el servidor.
// Firmados con SESSION_SECRET, o con una clave por proceso (dejan de valer al reiniciar).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const processKey = randomBytes(32);
const key = () => (process.env.SESSION_SECRET || '').trim() || processKey;
const sign = (purpose, id, exp) => createHmac('sha256', key()).update(`${purpose}|${id}|${exp}`).digest('base64url');

export function signToken(purpose, id, ttlMs, now = Date.now()) {
  const exp = now + ttlMs;
  return `${exp}.${sign(purpose, id, exp)}`;
}

export function checkToken(purpose, id, token, now = Date.now()) {
  const [exp, sig] = String(token || '').split('.');
  if (!/^\d{13}$/.test(exp || '') || Number(exp) < now || !sig) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(purpose, id, exp));
  return a.length === b.length && timingSafeEqual(a, b);
}
