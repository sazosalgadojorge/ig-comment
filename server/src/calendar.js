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

// El cobro es opcional y pertenece a una fecha concreta, por eso no se admite en series.
function validateFee(fee, repeat) {
  if (fee == null || fee === '') return null;
  if (typeof fee !== 'object' || Array.isArray(fee)) throw error('Revisa el cobro del evento.');
  if (repeat) throw error('Los eventos que se repiten no pueden llevar cobro. Crea una fecha por cada cobro.');
  const amount = Number(fee.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) throw error('Escribe un monto mayor que cero.');
  const currency = fee.currency || 'CLP';
  if (!currencies.includes(currency)) throw error('Revisa la moneda del cobro.');
  const client = fee.client ?? '';
  if (typeof client !== 'string' || client.length > 160) throw error('Revisa quién paga.');
  const paidAt = fee.paidAt ? eventTime(fee.paidAt, true) : '';
  return { amount: currency === 'CLP' ? Math.round(amount) : Math.round(amount * 100) / 100, currency, client: client.trim(), paidAt };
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
