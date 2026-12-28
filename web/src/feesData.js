import { calendarItems, feeBalance, feeExpenses, feePaid, feeStatus, formatMoney } from './calendarData.js';

export const CURRENCIES = ['CLP', 'USD', 'EUR'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

// Un cobro por evento, en hora local. El mes de un cobro es el mes en que empezó el evento.
export function feeRows(events, zone, local) {
  return calendarItems(events, [], zone).filter((e) => e.fee).map((e) => ({
    id: e.id, event: e, title: e.title, client: e.fee.client, contactId: e.fee.contactId || '', day: e.start.slice(0, 10),
    amount: e.fee.amount, currency: e.fee.currency, paidAt: e.fee.paidAt, status: feeStatus(e, local),
    paid: feePaid(e.fee), balance: feeBalance(e.fee), expenses: feeExpenses(e.fee),
  }));
}

const empty = () => ({ paid: 0, due: 0, upcoming: 0, expenses: 0, net: 0, count: 0 });

export function sumByCurrency(rows, field = 'amount') {
  const totals = {};
  for (const r of rows) totals[r.currency] = (totals[r.currency] || 0) + (typeof field === 'function' ? field(r) : r[field]);
  return totals;
}

export function moneyText(totals) {
  const parts = CURRENCIES.filter((c) => totals[c]).map((c) => formatMoney(totals[c], c));
  return parts.length ? parts.join(' + ') : formatMoney(0);
}

// La moneda con más cobros manda en el gráfico; las demás quedan en la tabla.
export function mainCurrency(rows) {
  const count = {};
  for (const r of rows) count[r.currency] = (count[r.currency] || 0) + 1;
  return CURRENCIES.reduce((best, c) => (count[c] || 0) > (count[best] || 0) ? c : best, 'CLP');
}

export function monthlySummary(rows, year) {
  const months = MONTHS.map((label, i) => ({ month: year + '-' + String(i + 1).padStart(2, '0'), label, totals: {} }));
  for (const r of rows) {
    if (!r.day.startsWith(year + '-')) continue;
    const m = months[Number(r.day.slice(5, 7)) - 1];
    const t = m.totals[r.currency] ||= empty();
    // Lo abonado cuenta como cobrado; el saldo, como pendiente o próximo según la fecha.
    t.paid += r.paid;
    if (r.status !== 'paid') t[r.status] += r.balance;
    t.expenses += r.expenses;
    t.net += r.amount - r.expenses;
    t.count += 1;
  }
  return months;
}

export function years(rows, current) {
  return [...new Set([current, ...rows.map((r) => r.day.slice(0, 4))])].sort().reverse();
}

// Agrupa por contacto de Networking o, si no está vinculado, por el nombre escrito.
export function clientSummary(rows, contacts = []) {
  const names = new Map(contacts.map((c) => [c.id, c]));
  const groups = new Map();
  for (const r of rows) {
    const contact = r.contactId && names.get(r.contactId);
    const key = contact ? 'id:' + contact.id : r.client ? 'name:' + r.client.toLowerCase() : 'none';
    const g = groups.get(key) || { key, contactId: contact?.id || '', name: contact?.name || r.client || 'Sin indicar', role: contact?.role || '', rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    count: g.rows.length,
    owed: sumByCurrency(g.rows.filter((r) => r.status === 'due'), 'balance'),
    paid: sumByCurrency(g.rows, 'paid'),
    amount: sumByCurrency(g.rows),
    late: g.rows.filter((r) => r.status === 'due').length,
  })).sort((a, b) => b.late - a.late || b.count - a.count || a.name.localeCompare(b.name));
}

export function matchesClient(row, group) {
  if (!group) return true;
  if (group.startsWith('id:')) return row.contactId === group.slice(3);
  if (group === 'none') return !row.contactId && !row.client;
  return row.client.toLowerCase() === group.slice(5);
}
