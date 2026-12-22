import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspaceData } from '../src/workspaceData.js';
import { weekDays, occurrences, onDay } from '../src/calendarData.js';

test('semana de lunes a domingo y series mensuales sin desbordar meses cortos', () => {
  assert.deepEqual(weekDays('2027-01-01').slice(0, 2), ['2026-12-28', '2026-12-29']);
  const event = { start: '2026-01-31T23:00', end: '2026-02-01T02:00', repeat: 'monthly', until: '2026-03-31' };
  const rows = occurrences(event, '2026-02-01', '2026-10-01');
  assert.deepEqual(rows.map((e) => e.start), ['2026-01-31T23:00', '2026-03-31T23:00']);
  assert.ok(onDay(rows[1], '2026-04-01'));
  assert.equal(rows[1].series, event);
});

test('avisos por fecha local, recordatorio de una serie, errores y múltiplos de cien', () => {
  const data = {
    timeZone: 'America/Santiago',
    events: [{ id: 'a', category: 'studio', repeat: 'weekly', start: '2026-12-16T02:50:00Z', end: '2026-12-16T03:50:00Z', reminder: '15', title: 'Ensayo' }],
    people: [{ id: 'b', name: 'DJ', followUp: '2026-12-22' }],
    scheduled: [], history: [{ id: 'c', status: 'failed', scheduledAt: '2026-12-22T14:00Z' }],
    gates: [{ id: 'd', title: 'Remix', stats: { downloads: 103 } }], stories: [], sends: [],
  };
  const result = workspaceData(data, [], false, Date.parse('2026-12-23T02:40:00Z'));
  assert.deepEqual(result.day.map((item) => item.title), ['Ensayo', 'DJ']);
  assert.deepEqual(result.alerts.map((item) => item.screen), ['calendario', 'networking', 'programadas', 'descargas']);
  assert.match(result.alerts.at(-1).detail, /100/);
  assert.equal(result.alerts[0].target.day, '2026-12-22');
  const later = workspaceData(data, [], false, Date.parse('2026-12-24T19:00:00Z'));
  assert.equal(later.day.length, 0);
  assert.ok(!later.alerts.some((a) => a.screen === 'calendario'));
});

test('una caída del resumen conserva alertas de conexión y automatizaciones', () => {
  const result = workspaceData(null, [{ status: 'error', mediaId: 'a' }], true);
  assert.deepEqual(result.alerts.map((n) => n.screen), ['ajustes', 'dms']);
});
