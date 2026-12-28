export const categories = {
  release: { label: 'Lanzamiento', color: 'bg-violet-500' },
  show: { label: 'Show', color: 'bg-orange-500' },
  studio: { label: 'Estudio', color: 'bg-sky-500' },
  delivery: { label: 'Entrega', color: 'bg-rose-500' },
  promotion: { label: 'Promoción', color: 'bg-teal-500' },
  meeting: { label: 'Reunión', color: 'bg-amber-500' },
  other: { label: 'Otro', color: 'bg-slate-500' },
  post: { label: 'Publicación', color: 'bg-indigo-500' },
  followUp: { label: 'Seguimiento', color: 'bg-pink-500' },
};

// La cuadrícula opera sobre fechas civiles. UTC evita saltos de día por la zona del navegador.
const dayMs = 86400000;
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

export function monthDays(selected) {
  const first = new Date(selected.slice(0, 7) + '-01T00:00:00Z');
  const offset = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((count + offset) / 7) * 7 }, (_, i) => isoDate(+first + (i - offset) * dayMs));
}

export function shiftMonth(selected, delta) {
  const first = new Date(selected.slice(0, 7) + '-01T00:00:00Z');
  return isoDate(first.setUTCMonth(first.getUTCMonth() + delta));
}

const formatters = new Map();
export function localTime(instant, timeZone) {
  if (!formatters.has(timeZone)) formatters.set(timeZone, new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
  }));
  const parts = formatters.get(timeZone).formatToParts(new Date(instant));
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
}

export function shiftDay(value, delta) {
  return isoDate(Date.parse(value.slice(0, 10)) + delta * dayMs) + value.slice(10);
}

export function weekDays(selected) {
  const offset = (new Date(selected).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => shiftDay(selected, i - offset));
}

// Las repeticiones conservan la hora local, incluso al cambiar el horario de verano.
export function occurrences(event, first, last) {
  if (!event.repeat || !first) return [event];
  const base = event.start.slice(0, 10);
  const duration = (Date.parse(event.end.slice(0, 10)) - Date.parse(base)) / dayMs;
  const begin = Math.max(0, (Date.parse(first) - Date.parse(base)) / dayMs - duration);
  const stop = (Date.parse(event.until && event.until < last ? event.until : last) - Date.parse(base)) / dayMs;
  const result = [];
  for (let i = begin; i <= stop; i++) {
    if (event.repeat === 'weekly' && i % 7) continue;
    const start = shiftDay(event.start, i);
    if (event.repeat === 'monthly' && start.slice(8, 10) !== base.slice(8)) continue;
    result.push({ ...event, series: event, start, end: shiftDay(event.end, i) });
  }
  return result;
}

export function releaseEvents(releases) {
  return (releases || []).filter((r) => r.date).map((r) => ({
    id: 'release-' + r.id, releaseId: r.id, title: r.name, category: 'release', start: r.date, end: r.date, allDay: true, location: 'Sala de lanzamiento',
  }));
}

export function calendarItems(events, posts, zone, first, last) {
  const manual = events.map((e) => e.allDay ? e : { ...e, start: localTime(e.start, zone), end: localTime(e.end, zone) });
  const scheduled = posts.map((p) => {
    const start = localTime(p.scheduledAt, zone);
    const type = { reel: p.graduation ? 'Reel de prueba' : 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia', video: 'Video' }[p.kind];
    const network = p.network === 'tiktok' ? 'TikTok' : 'Instagram';
    return { id: 'post-' + p.id, category: 'post', start, end: start, title: p.caption || type || network, location: network + ' · ' + (type || 'Publicación') };
  });
  return [...manual.flatMap((e) => occurrences(e, first, last)), ...scheduled].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

export function onDay(event, day) {
  if (event.category === 'post') return event.start.slice(0, 10) === day;
  if (event.allDay) return event.start <= day && event.end >= day;
  return event.start.slice(0, 10) <= day && event.end > day + 'T00:00';
}

const money = new Map();
export function formatMoney(amount, currency = 'CLP') {
  if (!money.has(currency)) money.set(currency, new Intl.NumberFormat('es-CL', { style: 'currency', currency, maximumFractionDigits: currency === 'CLP' ? 0 : 2 }));
  return money.get(currency).format(amount);
}

// Los cobros guardados antes de los abonos solo tienen paidAt: cuentan como un único pago completo.
export function feePayments(fee) {
  if (!fee) return [];
  if (fee.payments?.length) return fee.payments;
  return fee.paidAt ? [{ amount: fee.amount, date: fee.paidAt, note: '' }] : [];
}

const cents = (value) => Math.round(value * 100) / 100;
export const feePaid = (fee) => cents(feePayments(fee).reduce((sum, p) => sum + p.amount, 0));
export const feeBalance = (fee) => fee ? Math.max(0, cents(fee.amount - feePaid(fee))) : 0;
export const feeExpenses = (fee) => cents((fee?.expenses || []).reduce((sum, x) => sum + x.amount, 0));

// Un cobro queda pendiente cuando terminó el evento y aún falta parte del monto.
// `local` es la hora local actual con formato AAAA-MM-DDTHH:MM.
export function feeStatus(event, local) {
  if (!event.fee) return '';
  if (event.fee.paidAt || feeBalance(event.fee) === 0) return 'paid';
  const ended = event.allDay ? event.end < local.slice(0, 10) : event.end <= local;
  return ended ? 'due' : 'upcoming';
}

// Recibe eventos ya convertidos a hora local (calendarItems). Los más antiguos primero.
export function pendingFees(items, local) {
  return items.filter((e) => feeStatus(e, local) === 'due').sort((a, b) => a.end.localeCompare(b.end));
}

// Suma lo que falta cobrar, por moneda.
export function feeTotals(items) {
  const totals = {};
  for (const { fee } of items) totals[fee.currency] = (totals[fee.currency] || 0) + feeBalance(fee);
  return ['CLP', 'USD', 'EUR'].filter((c) => totals[c]).map((c) => formatMoney(totals[c], c)).join(' + ');
}

export function daysSince(day, today) {
  return Math.round((Date.parse(today) - Date.parse(day.slice(0, 10))) / dayMs);
}

// Al día siguiente de terminar el evento, la campana pregunta si ya pagaron.
// «Aún no» guarda remindAt y la pregunta vuelve ese día.
export const ASK_AGAIN_DAYS = 3;
export function feeAskDay(event) {
  const next = shiftDay(event.end.slice(0, 10), 1);
  return event.fee?.remindAt && event.fee.remindAt > next ? event.fee.remindAt : next;
}
export function feeQuestions(items, local) {
  return pendingFees(items, local).filter((e) => feeAskDay(e) <= local.slice(0, 10));
}
