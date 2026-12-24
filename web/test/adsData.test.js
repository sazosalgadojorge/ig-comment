import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetPresets, goodForNew, whyPromote } from '../src/adsData.js';

test('montos por día según moneda y tope', () => {
  assert.deepEqual(budgetPresets('USD', 30), [5, 10, 20, 30]);
  assert.deepEqual(budgetPresets('USD', 12), [5, 10]);
  assert.deepEqual(budgetPresets('CLP', 30000), [5000, 10000, 20000, 30000]);
  assert.deepEqual(budgetPresets('USD', 3), [3]);
});

const post = (id, reach, saved, shares, repost = false) => ({ id, repost, metrics: { reach, saved, shares } });

test('buenas para gente nueva: cuarto superior y resubidas de prueba que rindieron', () => {
  const posts = [
    post('a', 1000, 100, 50), // 0.15: la mejor
    post('b', 1000, 10, 5),
    post('c', 1000, 20, 5),
    post('d', 1000, 5, 0),
    post('e', 1000, 30, 0, true), // resubida sobre la mediana
    post('f', 1000, 1, 0, true), // resubida floja
    post('g', 50, 40, 40), // muy poco alcance: no cuenta
  ];
  const good = goodForNew(posts);
  assert.ok(good.has('a'));
  assert.ok(good.has('e'));
  assert.ok(!good.has('f'));
  assert.ok(!good.has('g'));
  assert.ok(!good.has('d'));
  assert.equal(goodForNew([]).size, 0);
});

test('por qué promocionar', () => {
  assert.equal(whyPromote(post('a', 1200, 30, 0)), 'Llegó a 1,200 personas, 30 la guardaron.'.replace('1,200', (1200).toLocaleString()));
  assert.match(whyPromote(post('a', 1200, 0, 4, true)), /^Como reel de prueba/);
  assert.equal(whyPromote({ metrics: {} }), null);
});
