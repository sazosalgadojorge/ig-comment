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

test('detecta los cobros pendientes cuando termina el evento', async () => {
  const { feeStatus, pendingFees, feeTotals, formatMoney, daysSince } = await import('../src/calendarData.js');
  const fee = { amount: 300000, currency: 'CLP', client: 'Club', paidAt: '' };
  const show = { id: 'a', allDay: false, start: '2027-01-10T23:00', end: '2027-01-11T02:00', fee };
  const day = { id: 'b', allDay: true, start: '2027-01-10', end: '2027-01-10', fee: { ...fee, amount: 100, currency: 'USD' } };
  assert.equal(feeStatus({ ...show, fee: null }, '2027-02-01T00:00'), '');
  assert.equal(feeStatus(show, '2027-01-11T01:59'), 'upcoming');
  assert.equal(feeStatus(show, '2027-01-11T02:00'), 'due');
  assert.equal(feeStatus(day, '2027-01-10T23:59'), 'upcoming');
  assert.equal(feeStatus(day, '2027-01-11T00:00'), 'due');
  assert.equal(feeStatus({ ...show, fee: { ...fee, paidAt: '2027-01-09' } }, '2027-01-12T00:00'), 'paid');
  const due = pendingFees([show, day], '2027-01-12T10:00');
  assert.deepEqual(due.map((e) => e.id), ['b', 'a']);
  assert.equal(feeTotals(due), formatMoney(300000, 'CLP') + ' + ' + formatMoney(100, 'USD'));
  assert.equal(daysSince(show.end, '2027-01-12'), 1);
});

test('los abonos descuentan del saldo y los cobros antiguos con paidAt cuentan como pagados', async () => {
  const { feeBalance, feePaid, feePayments, feeExpenses, feeStatus, feeTotals, formatMoney } = await import('../src/calendarData.js');
  const fee = { amount: 400000, currency: 'CLP', paidAt: '', payments: [{ amount: 150000, date: '2027-01-01' }], expenses: [{ label: 'Taxi', amount: 20000 }] };
  assert.equal(feePaid(fee), 150000);
  assert.equal(feeBalance(fee), 250000);
  assert.equal(feeExpenses(fee), 20000);
  const show = { allDay: true, start: '2027-01-10', end: '2027-01-10', fee };
  assert.equal(feeStatus(show, '2027-01-11T00:00'), 'due');
  assert.equal(feeTotals([show]), formatMoney(250000, 'CLP'));
  const legacy = { amount: 100, currency: 'USD', paidAt: '2027-01-02' };
  assert.deepEqual(feePayments(legacy), [{ amount: 100, date: '2027-01-02', note: '' }]);
  assert.equal(feeBalance(legacy), 0);
  assert.equal(feeStatus({ ...show, fee: { ...fee, payments: [...fee.payments, { amount: 250000, date: '2027-01-12' }] } }, '2027-02-01T00:00'), 'paid');
});
