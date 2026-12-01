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
