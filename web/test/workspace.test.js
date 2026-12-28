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
    gates: [{ id: 'd', title: 'Remix', stats: { downloads: 103 }, milestoneAt: '2026-12-21' }], stories: [], sends: [],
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

test('la campana prioriza pendientes, limita a 20 y descarta actividad de más de 30 días', () => {
  const now = Date.parse('2026-12-23T16:00Z');
  const data = {
    timeZone: 'America/Santiago', events: [], scheduled: [], history: [], gates: [], sends: [],
    people: [{ id: 's', role: 'Sello', name: 'Norte', arContact: 'María', followUp: '2026-10-01', updatedAt: '2026-12-22' }],
    stories: [{ id: 'old', at: '2026-11-21', status: 'failed' }],
  };
  const first = workspaceData(data, [], false, now);
  assert.deepEqual(first.alerts.map((n) => n.screen), ['sellos']);
  assert.equal(first.activity[0].screen, 'sellos');
  assert.match(first.search.find((item) => item.title === 'Norte').detail, /María/);
  data.stories = Array.from({ length: 25 }, (_, i) => ({ id: i, at: new Date(now - (25 - i) * 60000).toISOString(), status: 'failed' }));
  const { alerts } = workspaceData(data, [], false, now);
  assert.equal(alerts.length, 20);
  assert.equal(alerts[0].screen, 'sellos');
  assert.equal(alerts[1].key, 'story24failed');
  assert.equal(alerts.at(-1).key, 'story6failed');
});

test('pregunta por el pago al día siguiente y vuelve a preguntar al posponer', () => {
  const fee = { amount: 250000, currency: 'CLP', client: 'Club Matta', paidAt: '', payments: [{ amount: 100000, date: '2026-12-01' }] };
  const show = { id: 's', category: 'show', allDay: false, start: '2026-12-20T02:00:00Z', end: '2026-12-20T05:00:00Z', title: 'Show', fee };
  const base = { timeZone: 'America/Santiago', people: [], scheduled: [], history: [], gates: [], stories: [], sends: [] };
  const at = (events, iso) => workspaceData({ ...base, events }, [], false, Date.parse(iso)).alerts.filter((a) => a.fee);
  // Termina el 20 a las 02:00 de Santiago: el mismo día todavía no pregunta.
  assert.equal(at([show], '2026-12-20T20:00:00Z').length, 0);
  const [ask] = at([show], '2026-12-21T12:00:00Z');
  assert.equal(ask.title, '¿Te pagaron «Show»?');
  assert.equal(ask.screen, 'cobros');
  assert.equal(ask.pending, true);
  assert.match(ask.detail, /^Falta .*150\.000 · Club Matta$/);
  assert.equal(ask.fee.today, '2026-12-21');
  const snoozed = { ...show, fee: { ...fee, remindAt: '2026-12-24' } };
  assert.equal(at([snoozed], '2026-12-23T12:00:00Z').length, 0);
  const [again] = at([snoozed], '2026-12-24T12:00:00Z');
  assert.notEqual(again.key, ask.key);
  assert.equal(at([{ ...show, fee: { ...fee, paidAt: '2026-12-22' } }], '2026-12-27T12:00:00Z').length, 0);
});
