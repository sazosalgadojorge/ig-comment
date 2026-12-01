import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.APP_PASSWORD = 'clave-de-prueba';
const { authRequired, isAuthenticated, createSessionCookie, checkPassword } = await import('../src/auth.js');

const reqWith = (cookie, extra = {}) => ({ headers: { cookie }, ...extra });
const cookieValue = (setCookie) => setCookie.split(';')[0];

test('sesión: la cookie firmada da acceso; alterada o ausente, no', () => {
  assert.equal(authRequired(), true);
  const set = createSessionCookie({ secure: true });
  assert.match(set, /HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
  const good = cookieValue(set);
  assert.equal(isAuthenticated(reqWith(good)), true);
  assert.equal(isAuthenticated(reqWith(`otra=1; ${good}`)), true);
  assert.equal(isAuthenticated(reqWith(good.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))), false);
  assert.equal(isAuthenticated(reqWith('')), false);
  const expired = `igc_session=${Date.now() - 1000}.${good.split('.')[1]}`;
  assert.equal(isAuthenticated(reqWith(expired)), false);
});

test('contraseña: correcta entra; tras 5 fallos la IP queda bloqueada', () => {
  const req = { ip: '203.0.113.7' };
  assert.equal(checkPassword(req, 'clave-de-prueba').ok, true);
  for (let i = 0; i < 4; i++) assert.deepEqual(checkPassword(req, 'mala'), { ok: false, blocked: false });
  assert.deepEqual(checkPassword(req, 'mala'), { ok: false, blocked: true });
  assert.equal(checkPassword(req, 'clave-de-prueba').blocked, true); // bloqueada aunque ahora acierte
  assert.equal(checkPassword({ ip: '198.51.100.1' }, 'clave-de-prueba').ok, true); // otra IP no se ve afectada
  assert.equal(checkPassword({ ip: '198.51.100.2' }, undefined).ok, false);
});

test('sesión: el token también sirve como Authorization: Bearer (frontend en otro dominio)', async () => {
  const { createSessionToken } = await import('../src/auth.js');
  const token = createSessionToken();
  assert.equal(isAuthenticated({ headers: { authorization: `Bearer ${token}` } }), true);
  assert.equal(isAuthenticated({ headers: { authorization: `Bearer ${token}x` } }), false);
  assert.equal(isAuthenticated({ headers: { authorization: 'Bearer basura' } }), false);
  assert.equal(isAuthenticated({ headers: { authorization: `Basic ${token}` } }), false);
  // Un Bearer inválido no se salva con una cookie válida: se rechaza.
  assert.equal(isAuthenticated({ headers: { authorization: 'Bearer basura', cookie: `igc_session=${token}` } }), false);
});
