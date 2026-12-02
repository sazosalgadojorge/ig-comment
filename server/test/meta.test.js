import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memo } from '../src/meta.js';

test('caché de comentarios: dos pedidos a la vez descargan una sola vez', async () => {
  let calls = 0;
  const cache = memo(20000);
  const load = () => new Promise((r) => setTimeout(() => r(['c' + ++calls]), 10));
  const [a, b] = await Promise.all([cache('reel', load), cache('reel', load)]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(await cache('reel', load), ['c1']); // dentro del plazo sale de la caché
  assert.equal(calls, 1);
  await cache('otro', load);
  assert.equal(calls, 2); // cada reel por separado
});

test('caché de comentarios: «fresh» vuelve a descargar y los errores no quedan guardados', async () => {
  let calls = 0;
  const cache = memo(20000);
  await cache('reel', async () => ++calls);
  assert.equal(await cache('reel', async () => ++calls, { fresh: true }), 2);
  await assert.rejects(cache('malo', async () => { throw new Error('Meta falló'); }), /Meta falló/);
  assert.equal(await cache('malo', async () => 'ok'), 'ok');
});

test('caché de comentarios: vence después del plazo', async () => {
  let calls = 0;
  const cache = memo(5);
  await cache('reel', async () => ++calls);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(await cache('reel', async () => ++calls), 2);
});
