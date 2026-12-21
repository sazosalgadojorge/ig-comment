// Token de Instagram Login (IGAA…) con un IG_USER_ID viejo de un token de Facebook: se ignora el ID y se
// llama a graph.instagram.com con /me. Antes se llamaba a graph.facebook.com/<IG_USER_ID> y todo fallaba.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.IG_ACCESS_TOKEN = ' IGAAprueba123\n';
process.env.IG_USER_ID = '17841400000000000';
delete process.env.META_BASE_URL;
delete process.env.MOCK_META;
const calls = [];
globalThis.fetch = async (url, opts) => {
  calls.push({ url: String(url), auth: opts.headers.Authorization });
  return new Response(JSON.stringify({ user_id: '1784', username: 'doblesmusic' }), { status: 200 });
};
const meta = await import('../src/meta.js');

test('token IGAA con IG_USER_ID viejo: usa graph.instagram.com/me y avisa que IG_USER_ID sobra', async () => {
  const me = await meta.getMe();
  assert.equal(me.username, 'doblesmusic');
  const u = new URL(calls[0].url);
  assert.equal(u.host, 'graph.instagram.com');
  assert.match(u.pathname, /\/me$/);
  assert.equal(calls[0].auth, 'Bearer IGAAprueba123', 'sin espacios ni salto de línea');
  const t = meta.tokenSetup();
  assert.equal(t.kind, 'instagram');
  assert.equal(t.path, '/me');
  assert.match(t.notes.join(' '), /IG_USER_ID se ignora/);
});

test('token de Facebook sin IG_USER_ID: lo avisa', () => {
  const t = meta.tokenSetup({ IG_ACCESS_TOKEN: 'EAAxyz', IG_USER_ID: '' });
  assert.equal(t.kind, 'facebook');
  assert.match(t.notes.join(' '), /falta IG_USER_ID/);
  assert.deepEqual(meta.tokenSetup({ IG_ACCESS_TOKEN: 'EAAxyz', IG_USER_ID: '1784' }).notes, []);
});
