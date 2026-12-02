import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSchedule, localNow, isDue, captionFor, compose, DEFAULTS } from '../src/repostSchedule.js';

const DAY = 24 * 3600 * 1000;
const NOW = Date.parse('2026-12-02T15:30:00Z'); // 12:30 en Santiago (verano, UTC-3)
const rules = { maxPerDay: 3, minGapHours: 4, cooldownDays: 14, maxPerOriginal: 3, minAgeDays: 7 };
const reel = (id, caption = 'Mi reel') => ({ id, caption, media_type: 'VIDEO', timestamp: new Date(NOW - 30 * DAY).toISOString() });

test('programador: solo campos conocidos; cola sin repetidos ni ids raros; ganchos sin vacíos', () => {
  assert.deepEqual(sanitizeSchedule(null), DEFAULTS);
  const s = sanitizeSchedule({ enabled: true, time: '25:00', dryRun: false, graduation: 'X', queue: ['1', '1', '../x', 2, '3'], hooks: [' Mira esto ', '', 'Mira esto', 'Otro'], token: 'no' });
  assert.deepEqual(s, { enabled: true, time: '10:00', dryRun: false, graduation: 'MANUAL', queue: ['1', '3'], hooks: ['Mira esto', 'Otro'] });
});

test('programador: hora local en la zona elegida y cuándo toca', () => {
  assert.deepEqual(localNow(NOW, 'America/Santiago'), { date: '2026-12-02', minutes: 12 * 60 + 30 });
  const base = { ...DEFAULTS, enabled: true, time: '10:00', lastDate: '', retryAt: 0 };
  assert.equal(isDue(base, NOW, 'America/Santiago'), true);
  assert.equal(isDue({ ...base, time: '13:00' }, NOW, 'America/Santiago'), false);
  assert.equal(isDue({ ...base, lastDate: '2026-12-02' }, NOW, 'America/Santiago'), false); // ya corrió hoy
  assert.equal(isDue({ ...base, retryAt: NOW + 1000 }, NOW, 'America/Santiago'), false);
  assert.equal(isDue({ ...base, enabled: false }, NOW, 'America/Santiago'), false);
});

test('programador: gancho + descripción original, rotando y sin repetir lo ya usado', () => {
  assert.equal(compose('Mira esto', '  Mi reel '), 'Mira esto\n\nMi reel');
  assert.equal(compose('Mira esto', ''), 'Mira esto');
  const r = reel('A');
  assert.deepEqual(captionFor(r, ['Uno', 'Dos'], [], rules, NOW), { caption: 'Uno\n\nMi reel' });
  // Ya se resubió con «Uno» hace 20 días: toca «Dos».
  const entries = [{ originalId: 'A', caption: 'Uno\n\nMi reel', status: 'published', at: new Date(NOW - 20 * DAY).toISOString() }];
  assert.deepEqual(captionFor(r, ['Uno', 'Dos'], entries, rules, NOW), { caption: 'Dos\n\nMi reel' });
  // Solo queda el gancho ya usado.
  assert.match(captionFor(r, ['Uno'], entries, rules, NOW).reason, /todos los ganchos/);
  assert.match(captionFor(r, [], [], rules, NOW).reason, /ganchos/);
});

test('programador: reglas que no dependen del gancho se informan tal cual', () => {
  const recent = { ...reel('B'), timestamp: new Date(NOW - 2 * DAY).toISOString() };
  assert.match(captionFor(recent, ['Uno', 'Dos'], [], rules, NOW).reason, /menos de 7 días/);
  const cooldown = [{ originalId: 'A', caption: 'Uno\n\nMi reel', status: 'published', at: new Date(NOW - 5 * DAY).toISOString() }];
  assert.match(captionFor(reel('A'), ['Uno', 'Dos'], cooldown, rules, NOW).reason, /hace poco/);
});
