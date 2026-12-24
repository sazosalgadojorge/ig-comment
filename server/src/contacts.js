import { recordStore } from './recordStore.js';
import { limits, roles, stages, demoPolicies } from './contactFields.js';

const error = (message, status = 400) => Object.assign(new Error(message), { status });

function date(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw error('Revisa las fechas del contacto.');
  }
  return value;
}

function validate(input, records, id) {
  const contact = {};
  for (const [key, max] of Object.entries(limits)) {
    const value = input?.[key] ?? '';
    if (typeof value !== 'string' || value.length > max) throw error('Revisa los datos del contacto.');
    contact[key] = value.trim();
  }
  if (!contact.name) throw error('Ingresa un nombre o alias.');
  contact.role = input.role ?? roles[0];
  contact.stage = input.stage ?? stages[0];
  if (!roles.includes(contact.role) || !stages.includes(contact.stage)) throw error('Revisa el rol y el estado.');
  contact.lastContact = date(input.lastContact);
  contact.followUp = date(input.followUp);
  contact.instagram = contact.instagram.replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, '')
    .split(/[?#]/)[0].replace(/^@|\/$/g, '').toLowerCase();
  if (contact.instagram && !/^[a-z0-9._]{1,30}$/.test(contact.instagram)) throw error('Revisa el usuario de Instagram.');
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) throw error('Revisa el correo.');
  for (const field of ['link', 'demoUrl']) {
    if (!contact[field]) continue;
    const url = URL.canParse(contact[field]) && new URL(contact[field]);
    if (!url || !['https:', 'http:'].includes(url.protocol)) throw error('El enlace debe comenzar con https:// o http://');
    contact[field] = url.href;
  }
  contact.demoPolicy = input.demoPolicy ?? demoPolicies[0];
  if (!demoPolicies.includes(contact.demoPolicy)) throw error('Revisa la recepción de demos.');
  if (contact.instagram && records.some((r) => r.id !== id && r.instagram === contact.instagram)) {
    throw error('Ya hay un contacto con ese Instagram. Busca @' + contact.instagram + ' para editarlo.', 409);
  }
  contact.favorite = input.favorite === true;
  contact.photo = input.photo ?? '';
  if (typeof contact.photo !== 'string' || contact.photo.length > 800 || (contact.photo && (!URL.canParse(contact.photo) || new URL(contact.photo).protocol !== 'https:'))) throw error('Usa una URL segura para la fotografía.');
  const entries = input.conversations ?? [];
  if (!Array.isArray(entries) || entries.length > 500) throw error('Máximo 500 conversaciones por contacto.');
  contact.conversations = entries.map((entry) => {
    if (!date(entry?.date) || typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > 800) throw error('Completa la fecha y el texto de cada conversación.');
    return { date: entry.date, text: entry.text.trim() };
  }).sort((a, b) => b.date.localeCompare(a.date));
  return contact;
}

export const contacts = recordStore('contacts', validate);

// El calendario solo necesita la fecha y el nombre. Al reprogramar o borrar no quedan copias.
export async function followUps() {
  return (await contacts.list()).filter((c) => c.followUp).map((c) => ({
    id: 'contact-' + c.id, contactId: c.id, isLabel: c.role === 'Sello', title: c.name, category: 'followUp',
    start: c.followUp, end: c.followUp, allDay: true,
  }));
}
