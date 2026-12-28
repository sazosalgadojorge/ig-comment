import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposal } from '../src/batchSlots.js';

test('propone horarios en Chile respetando publicaciones, repeticiones, excepciones y días ocupados', () => {
  const slots = proposal({
    now: Date.parse('2026-12-20T00:00:00Z'), start: '2026-12-21', time: '19:00', weekdays: [1, 3, 5], count: 3, zone: 'America/Santiago',
    events: [{ allDay: true, start: '2026-12-25', end: '2026-12-25' },
      { start: '2026-12-21T21:00Z', end: '2026-12-21T23:00Z', repeat: 'weekly' }],
    posts: [{ scheduledAt: '2026-12-23T22:00Z', kind: 'reel' }], taken: ['2026-12-30T19:00'],
  });
  assert.deepEqual(slots, ['2027-01-01T19:00', '2027-01-06T19:00', '2027-01-08T19:00']);
});
