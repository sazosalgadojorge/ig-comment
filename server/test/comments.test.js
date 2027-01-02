import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annotateComments, isExpired } from '../src/comments.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const H = 3600 * 1000;
const ago = (ms) => new Date(NOW - ms).toISOString();
const byId = (list) => Object.fromEntries(list.map((c) => [c.id, c]));

test('ventana de 7 días con 30 min de margen', () => {
  assert.equal(isExpired(ago(1 * H), NOW), false);
  assert.equal(isExpired(ago(7 * 24 * H - 31 * 60 * 1000), NOW), false);
  assert.equal(isExpired(ago(7 * 24 * H - 29 * 60 * 1000), NOW), true);
  assert.equal(isExpired(ago(8 * 24 * H), NOW), true);
});

test('comentario vencido no es elegible', () => {
  const c = byId(annotateComments([
    { id: 'a', username: 'ana', text: 'link', timestamp: ago(H) },
    { id: 'b', username: 'luis', text: 'link', timestamp: ago(8 * 24 * H) },
  ], {}, NOW));
  assert.equal(c.a.eligible, true);
  assert.equal(c.b.expired, true);
  assert.equal(c.b.eligible, false);
});

test('del mismo usuario solo es elegible el comentario más antiguo, sin importar mayúsculas', () => {
  const c = byId(annotateComments([
    { id: 'nuevo', username: 'Ana', text: 'otra vez', timestamp: ago(1 * H) },
    { id: 'viejo', username: 'ana', text: 'link', timestamp: ago(5 * H) },
  ], {}, NOW));
  assert.equal(c.viejo.eligible, true);
  assert.equal(c.nuevo.duplicateUser, true);
  assert.equal(c.nuevo.eligible, false);
});

test('comentarios sin usuario no se marcan como duplicados entre sí', () => {
  const list = annotateComments([
    { id: 'x', text: 'a', timestamp: ago(1 * H) },
    { id: 'y', text: 'b', timestamp: ago(2 * H) },
  ], {}, NOW);
  assert.ok(list.every((c) => !c.duplicateUser && c.eligible));
});

test('comentario ya enviado no es elegible; un fallo previo sí permite reintentar', () => {
  const log = {
    a: { username: 'ana', status: 'sent' },
    b: { username: 'luis', status: 'failed', error: 'x' },
  };
  const c = byId(annotateComments([
    { id: 'a', username: 'ana', text: 'link', timestamp: ago(H) },
    { id: 'b', username: 'luis', text: 'link', timestamp: ago(H) },
  ], log, NOW));
  assert.equal(c.a.alreadySent, true);
  assert.equal(c.a.eligible, false);
  assert.equal(c.b.alreadySent, false);
  assert.equal(c.b.eligible, true);
});

test('usuario que ya recibió mensaje por otro comentario no es elegible', () => {
  const log = { otro: { username: 'Sofia', status: 'sent' } };
  const c = byId(annotateComments([{ id: 'n', username: 'sofia', text: 'link', timestamp: ago(H) }], log, NOW));
  assert.equal(c.n.userAlreadySent, true);
  assert.equal(c.n.eligible, false);
});

test('ya recibió por otra publicación: con mediaId sí es elegible, sin mediaId en el registro sigue bloqueado', () => {
  const log = { viejo: { username: 'paco', mediaId: 'post1', status: 'sent' }, antiguo: { username: 'rosa', status: 'sent' } };
  const comments = [
    { id: 'p', username: 'Paco', text: 'mix', timestamp: ago(H) },
    { id: 'r', username: 'rosa', text: 'mix', timestamp: ago(H) },
  ];
  const otro = byId(annotateComments(comments, log, NOW, 'post2'));
  assert.equal(otro.p.userAlreadySent, false);
  assert.equal(otro.p.eligible, true);
  assert.equal(otro.r.userAlreadySent, true);
  const mismo = byId(annotateComments(comments, log, NOW, 'post1'));
  assert.equal(mismo.p.userAlreadySent, true);
});

test('sin campo text se marca como GIF/sticker y sigue siendo elegible', () => {
  const c = byId(annotateComments([
    { id: 'gif', username: 'ana', timestamp: ago(H) },
    { id: 'vacio', username: 'luis', text: '  ', timestamp: ago(H) },
  ], {}, NOW));
  assert.equal(c.gif.mediaOnly, true);
  assert.equal(c.gif.noText, true);
  assert.equal(c.gif.eligible, true);
  assert.equal(c.vacio.mediaOnly, false);
  assert.equal(c.vacio.noText, true);
});

test('no modifica el arreglo original', () => {
  const input = [
    { id: 'b', username: 'b', text: 't', timestamp: ago(1 * H) },
    { id: 'a', username: 'a', text: 't', timestamp: ago(2 * H) },
  ];
  annotateComments(input, {}, NOW);
  assert.deepEqual(input.map((c) => c.id), ['b', 'a']);
});

test('marcado a mano: el comentario y el usuario dejan de ser enviables', () => {
  const log = { m1: { username: 'ana', status: 'manual', source: 'user' }, m2: { username: 'luis', status: 'manual', source: 'meta' } };
  const c = byId(annotateComments([
    { id: 'm1', username: 'ana', text: 'link', timestamp: ago(H) },
    { id: 'otro', username: 'Ana', text: 'de nuevo', timestamp: ago(H / 2) },
    { id: 'm2', username: 'luis', text: 'link', timestamp: ago(H) },
  ], log, NOW));
  assert.equal(c.m1.manual, 'user');
  assert.equal(c.m1.eligible, false);
  assert.equal(c.otro.userAlreadySent, true);
  assert.equal(c.m2.manual, 'meta');
  assert.equal(c.m2.eligible, false);
});

test('respaldo: la importación solo agrega, valida y no pisa entradas existentes', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'igc-'));
  const store = await import(`../src/store.js?import-test`);
  await store.record('ya', { username: 'ana', status: 'sent' });
  const r = await store.importEntries({
    ya: { username: 'otra', status: 'manual' },
    nuevo: { username: 'luis', status: 'sent', at: '2026-12-01', raro: { x: 1 } },
    malo: { username: 'x', status: 'hackeado' },
    'id con espacios': { status: 'sent' },
  });
  assert.deepEqual(r, { added: 1, skipped: 3 });
  const log = await store.getLog();
  assert.equal(log.ya.username, 'ana');
  assert.deepEqual(log.nuevo, { username: 'luis', status: 'sent', at: '2026-12-01' });
  await assert.rejects(store.importEntries([1, 2]), /no es válido/);
});
