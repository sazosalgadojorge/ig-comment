import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientSummary, feeRows, mainCurrency, matchesClient, moneyText, monthlySummary, sumByCurrency, years } from '../src/feesData.js';
import { formatMoney } from '../src/calendarData.js';

const fee = (amount, currency = 'CLP', paidAt = '') => ({ amount, currency, client: 'Club', paidAt });
const events = [
  { id: 'a', title: 'Show Nov', allDay: true, start: '2026-11-14', end: '2026-11-14', fee: fee(300000, 'CLP', '2026-11-20') },
  { id: 'b', title: 'Show Dic', allDay: false, start: '2026-12-20T02:00:00Z', end: '2026-12-20T05:00:00Z', fee: fee(200000) },
  { id: 'c', title: 'Festival', allDay: true, start: '2027-01-10', end: '2027-01-10', fee: fee(500, 'USD') },
  { id: 'd', title: 'Sin cobro', allDay: true, start: '2026-12-01', end: '2026-12-01', fee: null },
];

test('cada cobro se asigna al mes en que empezó el evento, según su estado', () => {
  const rows = feeRows(events, 'America/Santiago', '2026-12-28T12:00');
  assert.deepEqual(rows.map((r) => [r.id, r.day, r.status]), [['a', '2026-11-14', 'paid'], ['b', '2026-12-19', 'due'], ['c', '2027-01-10', 'upcoming']]);
  const months = monthlySummary(rows, '2026');
  assert.equal(months.length, 12);
  assert.deepEqual(months[10].totals.CLP, { paid: 300000, due: 0, upcoming: 0, expenses: 0, net: 300000, count: 1 });
  assert.deepEqual(months[11].totals.CLP, { paid: 0, due: 200000, upcoming: 0, expenses: 0, net: 200000, count: 1 });
  assert.deepEqual(monthlySummary(rows, '2027')[0].totals, { USD: { paid: 0, due: 0, upcoming: 500, expenses: 0, net: 500, count: 1 } });
  assert.deepEqual(years(rows, '2026'), ['2027', '2026']);
});

test('suma por moneda y elige la moneda principal', () => {
  const rows = feeRows(events, 'America/Santiago', '2026-12-28T12:00');
  assert.deepEqual(sumByCurrency(rows), { CLP: 500000, USD: 500 });
  assert.equal(moneyText(sumByCurrency(rows)), formatMoney(500000, 'CLP') + ' + ' + formatMoney(500, 'USD'));
  assert.equal(moneyText({}), formatMoney(0));
  assert.equal(mainCurrency(rows), 'CLP');
  assert.equal(mainCurrency(rows.filter((r) => r.currency === 'USD')), 'USD');
  assert.equal(mainCurrency([]), 'CLP');
});

test('separa anticipo, saldo y gastos, y agrupa por quién paga', () => {
  const list = [
    { id: 'p', title: 'Show', allDay: true, start: '2026-12-05', end: '2026-12-05', fee: { amount: 400000, currency: 'CLP', client: 'Prod', contactId: 'c1', paidAt: '',
      payments: [{ amount: 100000, date: '2026-11-30' }], expenses: [{ label: 'Taxi', amount: 30000 }] } },
    { id: 'q', title: 'Otro', allDay: true, start: '2026-12-12', end: '2026-12-12', fee: { amount: 50000, currency: 'CLP', client: 'prod', paidAt: '2026-12-13' } },
    { id: 'r', title: 'Libre', allDay: true, start: '2026-12-20', end: '2026-12-20', fee: { amount: 80000, currency: 'CLP', client: 'Bar Uno', paidAt: '' } },
  ];
  const rows = feeRows(list, 'America/Santiago', '2026-12-28T12:00');
  assert.deepEqual(monthlySummary(rows, '2026')[11].totals.CLP, { paid: 150000, due: 380000, upcoming: 0, expenses: 30000, net: 500000, count: 3 });
  const groups = clientSummary(rows, [{ id: 'c1', name: 'Productora Sur', role: 'Promotor' }]);
  assert.deepEqual(groups.map((g) => [g.name, g.count, g.late]), [['Bar Uno', 1, 1], ['Productora Sur', 1, 1], ['prod', 1, 0]]);
  assert.deepEqual(groups[1].owed, { CLP: 300000 });
  assert.ok(matchesClient(rows[0], 'id:c1') && !matchesClient(rows[1], 'id:c1'));
  assert.ok(matchesClient(rows[1], 'name:prod'));
});
