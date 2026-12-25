// Cuando la llamada a Meta no llega (red, DNS, tiempo agotado) fetch solo dice «fetch failed»: se reintenta
// la lectura y, si sigue fallando, el error dice el motivo real en vez de «fetch failed».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.IG_ACCESS_TOKEN = 'IGAAprueba123';
delete process.env.IG_USER_ID;
delete process.env.META_BASE_URL;
delete process.env.MOCK_META;
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'flashreply-net-'));
let calls = [];
let script = [];
globalThis.fetch = async (url, opts) => {
  calls.push({ url: String(url), method: opts.method });
  const next = script.shift();
  if (next instanceof Error) throw next;
  return new Response(JSON.stringify(next ?? { data: [] }), { status: 200 });
};
const failed = (code) => new TypeError('fetch failed', { cause: Object.assign(new Error(`connect ${code}`), { code }) });
const meta = await import('../src/meta.js');
meta._setRetryDelays([1, 1]);
const quiet = (fn) => async () => {
  const original = console.error;
  console.error = () => {};
  try { await fn(); } finally { console.error = original; }
};

test('lectura: un corte pasajero se reintenta y la revisión sale bien', quiet(async () => {
  calls = [];
  script = [failed('UND_ERR_CONNECT_TIMEOUT'), { data: [{ id: 'c1', username: 'ana', timestamp: new Date().toISOString() }] }];
  const comments = await meta.listComments('reel1', { fresh: true });
  assert.equal(comments.length, 1);
  assert.equal(calls.length, 2);
}));

test('lectura: si sigue sin conectar, el error dice el motivo y no «fetch failed»', quiet(async () => {
  calls = [];
  script = [failed('ENOTFOUND'), failed('ENOTFOUND'), failed('ENOTFOUND')];
  await assert.rejects(meta.listComments('reel2', { fresh: true }), (e) => {
    assert.equal(e.network, true);
    assert.equal(e.causeCode, 'ENOTFOUND');
    assert.match(e.message, /No se pudo conectar con Instagram \(graph\.instagram\.com\): no se encontró el servidor \(DNS\) \(ENOTFOUND\)/);
    assert.doesNotMatch(e.message, /fetch failed/);
    return true;
  });
  assert.equal(calls.length, 3, 'un intento y dos reintentos');
}));

test('envío (POST): no se repite, para no mandar dos veces el mismo DM', quiet(async () => {
  calls = [];
  script = [failed('ECONNRESET'), { recipient_id: '1' }];
  await assert.rejects(meta.sendPrivateReply('1784', 'c9', 'hola'), /se cortó la conexión \(ECONNRESET\)/);
  assert.equal(calls.length, 1);
}));

test('tiempo agotado y códigos desconocidos también se explican', () => {
  const timeout = meta.networkError(Object.assign(new Error('aborted'), { name: 'TimeoutError' }), 'https://graph.facebook.com/v23.0/x');
  assert.equal(timeout.message, 'No se pudo conectar con Instagram (graph.facebook.com): Meta no respondió a tiempo');
  const odd = meta.networkError(new TypeError('fetch failed', { cause: { code: 'EPROTO', message: 'algo raro' } }), 'https://graph.instagram.com/x');
  assert.match(odd.message, /algo raro \(EPROTO\)/);
});

test('automático: una revisión sin red no lo detiene y el aviso dice qué pasó', quiet(async () => {
  const { startAutomation, stopAutomation, getAutomations } = await import('../src/automation.js');
  calls = [];
  script = [failed('UND_ERR_CONNECT_TIMEOUT'), failed('UND_ERR_CONNECT_TIMEOUT'), failed('UND_ERR_CONNECT_TIMEOUT')];
  startAutomation({ igUserId: '1784', ownUsername: 'doblesmusic', mediaId: 'reel3', templates: ['hola'], intervalMin: 1 });
  try {
    let a;
    for (let i = 0; i < 50 && !(a = getAutomations().find((x) => x.mediaId === 'reel3'))?.lastError; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(a.status, 'running');
    assert.equal(a.checks, 0);
    assert.match(a.lastError, /^Falló una revisión: No se pudo conectar con Instagram .*se agotó el tiempo para conectar.*Sigue activo: vuelve a revisar en 1 min\.$/);
    assert.ok(a.nextCheck);
  } finally {
    stopAutomation('reel3');
  }
}));
