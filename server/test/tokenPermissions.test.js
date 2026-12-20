// Token EAA del login unificado: al arrancar se avisa qué permiso falta (p. ej. el de métricas).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.IG_ACCESS_TOKEN = 'EAAprueba';
process.env.IG_USER_ID = '17841400274422578';
delete process.env.META_BASE_URL;
delete process.env.MOCK_META;
const calls = [];
globalThis.fetch = async (url) => {
  calls.push(String(url));
  const data = ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages', 'instagram_content_publish'].map((permission) => ({ permission, status: 'granted' }));
  data.push({ permission: 'instagram_manage_insights', status: 'declined' });
  return new Response(JSON.stringify({ data }), { status: 200 });
};
const meta = await import('../src/meta.js');

test('login unificado (EAA): graph.facebook.com y avisa que falta instagram_manage_insights', async () => {
  assert.deepEqual(await meta.missingPermissions(), ['instagram_manage_insights']);
  const u = new URL(calls[0]);
  assert.equal(u.host, 'graph.facebook.com');
  assert.match(u.pathname, /\/me\/permissions$/);
  assert.equal(meta.tokenSetup().path, 'IG_USER_ID');
});
