import { recordStore } from './recordStore.js';
import { zonedToUtc } from './publish.js';
import { localNow, timeZone } from './repostSchedule.js';

const categories = ['release', 'show', 'studio', 'delivery', 'promotion', 'meeting', 'other'];
const error = (message, status = 400) => Object.assign(new Error(message), { status });

function eventTime(value, allDay, zone) {
  if (typeof value !== 'string') throw error('Falta la fecha del evento.');
  if (!/^[1-9]\d{3}-/.test(value)) throw error('Revisa el año del evento.');
  if (allDay) {
    const date = new Date(value + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
      throw error('Revisa la fecha del evento.');
    }
    return value;
  }
  if (!/T([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw error('Revisa la hora del evento.');
  const timestamp = zonedToUtc(value, zone);
  if (!Number.isFinite(timestamp)) throw error('Revisa la fecha y la hora.');
  // También rechaza horas inexistentes cuando se adelanta el reloj.
  const { date, minutes } = localNow(timestamp, zone);
  if (date !== value.slice(0, 10) || minutes !== Number(value.slice(11, 13)) * 60 + Number(value.slice(14))) {
    throw error('La fecha o la hora no existe en ' + zone + '.');
  }
  return new Date(timestamp).toISOString();
}

export const currencies = ['CLP', 'USD', 'EUR'];

const round = (value, currency) => currency === 'CLP' ? Math.round(value) : Math.round(value * 100) / 100;

function money(value, currency, message) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) throw error(message);
  return round(amount, currency);
}

function list(value, max, message) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw error(message);
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw error(message);
    return item;
  });
}

function text(value, max, message) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max) throw error(message);
  return value.trim();
}

// El cobro es opcional y pertenece a una fecha concreta, por eso no se admite en series.
// Los abonos registran anticipos y pagos parciales. paidAt se deriva: es la fecha del abono que completa el monto.
// Un paidAt sin abonos (cobros anteriores o «Marcar pagado») registra lo que falta como un abono de esa fecha.
function validateFee(fee, repeat) {
  if (fee == null || fee === '') return null;
  if (typeof fee !== 'object' || Array.isArray(fee)) throw error('Revisa el cobro del evento.');
  if (repeat) throw error('Los eventos que se repiten no pueden llevar cobro. Crea una fecha por cada cobro.');
  const currency = fee.currency || 'CLP';
  if (!currencies.includes(currency)) throw error('Revisa la moneda del cobro.');
  const amount = money(fee.amount, currency, 'Escribe un monto mayor que cero.');
  const client = text(fee.client, 160, 'Revisa quién paga.');
  const contactId = text(fee.contactId, 64, 'Revisa el contacto que paga.');
  if (contactId && !/^[\w-]+$/.test(contactId)) throw error('Revisa el contacto que paga.');
  const payments = list(fee.payments, 50, 'Revisa los abonos.').map((p) => ({
    amount: money(p.amount, currency, 'Cada abono debe ser mayor que cero.'),
    date: eventTime(p.date, true),
    note: text(p.note, 120, 'Revisa la nota del abono.'),
  }));
  const expenses = list(fee.expenses, 30, 'Revisa los gastos.').map((x) => {
    const label = text(x.label, 80, 'Revisa el nombre del gasto.');
    if (!label) throw error('Escribe en qué fue cada gasto.');
    return { label, amount: money(x.amount, currency, 'Cada gasto debe ser mayor que cero.') };
  });
  const sum = () => round(payments.reduce((total, p) => total + p.amount, 0), currency);
  if (fee.paidAt && sum() < amount) payments.push({ amount: round(amount - sum(), currency), date: eventTime(fee.paidAt, true), note: '' });
  payments.sort((a, b) => a.date.localeCompare(b.date));
  if (sum() > amount) throw error('Los abonos suman más que el monto del cobro.');
  let paidAt = '';
  if (sum() === amount) paidAt = payments.at(-1).date;
  // «Aún no» en el aviso pospone la pregunta hasta esta fecha. Se descarta al completar el pago.
  const remindAt = !paidAt && fee.remindAt ? eventTime(fee.remindAt, true) : '';
  return { amount, currency, client, contactId, payments, expenses, paidAt, remindAt };
}

export function validateEvent(input, zone = timeZone()) {
  if (typeof input?.allDay !== 'boolean' || !categories.includes(input.category)) throw error('Revisa el tipo de evento y el horario.');
  const { category, allDay } = input;
  const field = (key, max) => {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > max) throw error('Revisa el texto del evento.');
    return value.trim();
  };
  const title = field('title', 160);
  if (!title) throw error('Escribe un título.');
  const start = eventTime(input.start, allDay, zone);
  const end = eventTime(input.end, allDay, zone);
  // Las fechas de día completo incluyen el último día. Los intervalos con hora excluyen el instante final.
  if (end < start || (!allDay && end === start)) throw error('El fin debe ser posterior al inicio.');
  const repeat = input.repeat ?? '';
  const reminder = input.reminder ?? '';
  if (!['', 'daily', 'weekly', 'monthly'].includes(repeat) || !['', '15', '60', '1440'].includes(reminder)) throw error('Revisa la repetición o el aviso.');
  const until = repeat && input.until ? eventTime(input.until, true, zone) : '';
  if (until && until < input.start.slice(0, 10)) throw error('La repetición termina antes del inicio.');
  if (repeat && Date.parse(input.end) - Date.parse(input.start) > 31 * 86400000) throw error('Una cita recurrente puede durar hasta 31 días.');
  const fee = validateFee(input.fee, repeat);
  return { repeat, until, reminder, title, category, allDay, start, end, timeZone: zone, location: field('location', 250), notes: field('notes', 4000), fee };
}

export const { list: listEvents, save: saveEvent, remove: deleteEvent } = recordStore('calendar', (input) => validateEvent(input));
