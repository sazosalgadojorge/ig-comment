import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekStrip, measureHint, upcoming } from '../src/homeData.js';

test('franja: muestra lo que hay y marca con — lo que Meta no entregó', () => {
  const s = weekStrip({ follows: { follows: 142, unfollows: 30 }, reach: null, profileViews: 1050, errors: { reach: { message: 'Sin permiso' } } });
  assert.deepEqual(s.map((x) => x.text), ['+142', '—', '1050'.replace(/(\d)(\d{3})$/, '$1.$2')]);
  assert.equal(s[1].error, 'Sin permiso');
  assert.deepEqual(weekStrip(null).map((x) => x.text), ['—', '—', '—']);
  assert.equal(weekStrip({ follows: { follows: 0 } })[0].text, '0');
});

test('tarjeta Medir: alcance a no seguidores, si no seguidores netos, si no el total', () => {
  const h = measureHint({ reach: { total: 1000, nonFollowers: 250 } });
  assert.equal(h.big, '25%');
  assert.equal(h.detail, '250 de 1.000 cuentas alcanzadas no te siguen.');
  assert.equal(measureHint({ reach: { total: 1000, nonFollowers: null }, follows: { follows: 50, unfollows: 20 } }).big, '+30');
  assert.equal(measureHint({ account: { followers: 15100 } }).label, 'seguidores');
  assert.equal(measureHint({}), null);
});

test('próximas publicaciones: programadas y resubida diaria', () => {
  const u = upcoming({ scheduled: [{ status: 'scheduled' }, { status: 'failed' }] }, { enabled: true, next: 'hoy a las 19:00', dryRun: true });
  assert.equal(u.posts.length, 1);
  assert.deepEqual(u.repost, { next: 'hoy a las 19:00', dryRun: true });
  assert.equal(upcoming(null, { enabled: false }).empty, true);
});
