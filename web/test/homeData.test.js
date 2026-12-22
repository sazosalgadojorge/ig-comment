import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekStrip, measureHint, upcoming, weekAgenda, reachBreakdown } from '../src/homeData.js';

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

test('agenda combina reuniones, series, seguimientos y programadas en la zona del calendario', () => {
  const agenda = weekAgenda({
    timeZone: 'America/Santiago',
    events: [{ id: 'a', title: 'Sesión', category: 'studio', repeat: 'weekly', start: '2026-12-15T20:00:00Z', end: '2026-12-15T21:00:00Z' }],
    people: [{ id: 'b', name: 'DJ', followUp: '2026-12-22' }, { id: 'c', name: 'Sin fecha' }],
    scheduled: [{ id: 'd', caption: 'Tema', scheduledAt: '2026-12-23T01:30:00Z' }],
  }, '2026-12-22');
  assert.equal(agenda.length, 7);
  assert.deepEqual(agenda[1].items.map(({ time, screen, target }) => [time, screen, target.id]), [
    ['Todo el día', 'networking', 'b'], ['17:00', 'calendario', 'a'], ['22:30', 'programadas', 'd'],
  ]);
  assert.equal(agenda[2].items.length, 0);
});

test('el desglose no inventa seguidores si Meta omite categorías', () => {
  assert.equal(reachBreakdown({ total: 100 }), null);
  assert.equal(reachBreakdown({ total: 0, nonFollowers: 0 }), null);
  assert.equal(reachBreakdown({ total: 100, nonFollowers: 90 }).segments[1].label, 'Resto del alcance');
  const breakdown = reachBreakdown({ total: 6784, nonFollowers: 5700, followers: 1000 });
  assert.equal(breakdown.percent, 84);
  assert.deepEqual(breakdown.segments.map((s) => s.value), [5700, 1000, 84]);
});
