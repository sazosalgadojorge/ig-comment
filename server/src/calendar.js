import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { isMock } from './meta.js';
import { zonedToUtc } from './publish.js';
import { localNow, timeZone } from './repostSchedule.js';

const categories = ['release', 'show', 'studio', 'delivery', 'promotion', 'meeting', 'other'];
const file = path.join(dataDir, isMock() ? 'calendar.mock.json' : 'calendar.json');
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
  return { title, category, allDay, start, end, timeZone: zone, location: field('location', 250), notes: field('notes', 4000) };
}

export async function listEvents() {
  try {
    const events = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(events)) throw error('No se pudo leer el calendario.', 500);
    return events;
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

// Serializa el ciclo completo de lectura y escritura para conservar cambios simultáneos.
let queue = Promise.resolve();
function change(update) {
  const operation = queue.then(async () => {
    const events = await listEvents();
    const result = update(events);
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(file + '.tmp', JSON.stringify(events, null, 2));
    await fs.rename(file + '.tmp', file);
    return result;
  });
  queue = operation.catch(() => {});
  return operation;
}

function currentIndex(events, id, version) {
  const index = events.findIndex((event) => event.id === id);
  if (index < 0) throw error('El evento ya no existe. Recarga el calendario.', 404);
  if (events[index].version !== version) throw error('El evento cambió. Recarga el calendario antes de continuar.', 409);
  return index;
}

export function saveEvent(input, id) {
  return change((events) => {
    const fields = validateEvent(input);
    const now = new Date().toISOString();
    if (!id) {
      const event = { id: randomUUID(), ...fields, version: 1, createdAt: now, updatedAt: now };
      events.push(event);
      return event;
    }
    const index = currentIndex(events, id, input.version);
    const previous = events[index];
    const event = { ...previous, ...fields, version: previous.version + 1, updatedAt: now };
    events[index] = event;
    return event;
  });
}

export function deleteEvent(id, version) {
  return change((events) => {
    events.splice(currentIndex(events, id, version), 1);
    return { ok: true };
  });
}
