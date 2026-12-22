import { recordStore } from './recordStore.js';
import { limits, roles, stages } from './contactFields.js';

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
  if (contact.link) {
    const url = URL.canParse(contact.link) && new URL(contact.link);
    if (!url || !['https:', 'http:'].includes(url.protocol)) throw error('El enlace debe comenzar con https:// o http://');
    contact.link = url.href;
  }
  if (contact.instagram && records.some((r) => r.id !== id && r.instagram === contact.instagram)) {
    throw error('Ya hay un contacto con ese Instagram. Busca @' + contact.instagram + ' para editarlo.', 409);
  }
  return contact;
}

export const contacts = recordStore('contacts', validate);

// El calendario solo necesita la fecha y el nombre. Al reprogramar o borrar no quedan copias.
export async function followUps() {
  return (await contacts.list()).filter((c) => c.followUp).map((c) => ({
    id: 'contact-' + c.id, contactId: c.id, title: c.name, category: 'followUp',
    start: c.followUp, end: c.followUp, allDay: true,
  }));
}
