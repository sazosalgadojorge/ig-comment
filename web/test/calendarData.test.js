import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarItems, monthDays, onDay, shiftMonth } from '../src/calendarData.js';

test('meses de lunes a domingo, febrero bisiesto y salto de año', () => {
  const days = monthDays('2028-02-29');
  assert.equal(days[0], '2028-01-31');
  assert.equal(days.at(-1), '2028-03-05');
  assert.ok(days.includes('2028-02-29'));
  assert.equal(shiftMonth('2026-12-31', 1), '2027-01-01');
});

test('ubica publicaciones y eventos en Santiago sin desplazar días completos', () => {
  const events = [
    { allDay: true, start: '2026-12-31', end: '2027-01-01' },
    { start: '2027-01-01T02:00:00Z', end: '2027-01-01T03:00:00Z' },
  ];
  const posts = [{ id: '1', scheduledAt: '2027-01-01T01:00:00Z', network: 'tiktok', kind: 'video' }];
  const [release, post, set] = calendarItems(events, posts, 'America/Santiago');
  assert.equal(post.start, '2026-12-31T22:00');
  assert.ok(onDay(post, '2026-12-31'));
  assert.ok(onDay(release, '2027-01-01'));
  assert.ok(!onDay(set, '2027-01-01'));
  assert.ok(onDay({ ...set, end: '2027-01-01T00:01' }, '2027-01-01'));
});

test('la agenda identifica la audiencia de los reels de prueba', () => {
  const [post] = calendarItems([], [{ id: '2', scheduledAt: '2027-01-01T01:00:00Z', kind: 'reel', graduation: 'MANUAL' }], 'America/Santiago');
  assert.equal(post.location, 'Instagram · Reel de prueba');
});
