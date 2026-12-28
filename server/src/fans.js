// Lista de fans en data/fans.json: quienes dejaron sus datos en una página de descarga
// (solo lo que escribieron, y solo si aceptaron), más quienes comentaron tus reels y recibieron
// algo desde FlashReply (sale del registro de envíos, no se copia).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { dataDir, getLog } from './store.js';

const file = path.join(dataDir, 'fans.json');
const MAX_FANS = 50000;
const MAX_ATTEMPTS = 50;
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[a-z]{2,24}$/i;
const IG_USER = /^[a-z0-9._]{1,30}$/;
const SC_USER = /^[a-z0-9_-]{1,64}$/;

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function normalizeEmail(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.length > 254 || !EMAIL.test(s)) throw bad('Ese correo no parece válido');
  return s;
}

export function normalizeInstagram(v) {
  let s = String(v ?? '').trim().toLowerCase();
  if (!s) return '';
  const m = /instagram\.com\/([^/?#]+)/.exec(s);
  if (m) s = m[1];
  s = s.replace(/^@/, '');
  if (!IG_USER.test(s)) throw bad('Ese usuario de Instagram no parece válido');
  return s;
}

export function normalizeSoundcloud(v) {
  let s = String(v ?? '').trim().toLowerCase();
  if (!s) return '';
  const m = /soundcloud\.com\/([^/?#]+)/.exec(s);
  if (m) s = m[1];
  s = s.replace(/^@/, '');
  if (!SC_USER.test(s)) throw bad('Ese usuario de SoundCloud no parece válido');
  return s;
}

let cache = null;
async function load() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    cache = (Array.isArray(raw?.fans) ? raw.fans : []).filter((f) => isObject(f) && typeof f.id === 'string');
  } catch {
    cache = [];
  }
  return cache;
}

let queue = Promise.resolve();
function persist() {
  const write = async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify({ fans: cache }, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  queue = queue.then(write, write);
  return queue;
}

// Guarda o completa a un fan que dejó sus datos al descargar. Se une con uno existente
// si coincide el correo, el Instagram o el SoundCloud. Nunca borra un dato con un campo vacío.
export async function addSignup({ email, instagram, soundcloud, consentText, sourceMediaId, gate, now = new Date() }) {
  const data = { email: normalizeEmail(email), instagram: normalizeInstagram(instagram), soundcloud: normalizeSoundcloud(soundcloud) };
  if (!data.email && !data.instagram && !data.soundcloud) return null;
  const fans = await load();
  const at = now.toISOString();
  let fan = fans.find((f) => (data.email && f.email === data.email) || (data.instagram && f.instagram === data.instagram) || (data.soundcloud && f.soundcloud === data.soundcloud));
  if (!fan) {
    if (fans.length >= MAX_FANS) throw Object.assign(new Error('La lista está llena'), { status: 507 });
    fan = { id: randomBytes(6).toString('hex'), firstSeen: at, attempts: [] };
    fans.push(fan);
  }
  for (const k of ['email', 'instagram', 'soundcloud']) if (data[k]) fan[k] = data[k];
  fan.lastSeen = at;
  fan.consentAt = at;
  fan.consentText = String(consentText || '').slice(0, 300);
  const attempt = { id: randomBytes(12).toString('hex'), gateId: gate.id, title: gate.title, at, status: 'registered' };
  if (sourceMediaId) attempt.sourceMediaId = sourceMediaId;
  fan.attempts = [...(fan.attempts || []), attempt].slice(-MAX_ATTEMPTS);
  await persist();
  return attempt.id;
}

// Solo totales por pieza de la página elegida. Un enlace compartido conserva su origen.
export async function sourceCounts(gateId, mediaIds) {
  const counts = new Map();
  if (!gateId || !mediaIds.size) return counts;
  for (const fan of await load()) {
    for (const attempt of fan.attempts || []) {
      const id = attempt.sourceMediaId;
      if (!id || attempt.gateId !== gateId || !mediaIds.has(id)) continue;
      const count = counts.get(id) || { registrations: 0, requests: 0 };
      count.registrations++;
      if (attempt.status === 'requested') count.requests++;
      counts.set(id, count);
    }
  }
  return counts;
}

// Cada formulario obtiene un identificador aleatorio propio. Dos pestañas del mismo
// fan pueden conectar y pedir archivos en distinto orden, incluso para el mismo tema.
async function findAttempt(gateId, id) {
  if (!id) return;
  for (const fan of await load()) {
    const attempt = fan.attempts?.find((a) => a.id === id && a.gateId === gateId);
    if (attempt) return { fan, attempt };
  }
}

export async function matchesSignup(gateId, id, email) {
  const found = await findAttempt(gateId, id);
  return !!found && found.fan.email === email.trim().toLowerCase();
}

export async function updateAttempt(gateId, id, status, soundcloud) {
  const found = await findAttempt(gateId, id);
  if (!found) return;
  const { fan, attempt } = found;
  if (attempt.status === 'requested' || (status === 'error' && attempt.connectedAt)) return;
  const at = new Date().toISOString();
  if (status === 'connected') {
    attempt.connectedAt = at;
    // La autorización puede tener éxito aunque /me no devuelva un usuario válido.
    try {
      const user = normalizeSoundcloud(soundcloud);
      if (user) fan.soundcloud = user;
    } catch { /* conservar el perfil anterior */ }
  }
  attempt.status = status;
  attempt.updatedAt = fan.lastSeen = at;
  await persist();
}

export async function deleteFan(id) {
  const fans = await load();
  const i = fans.findIndex((f) => f.id === id);
  if (i < 0) throw Object.assign(new Error('Ese fan no existe'), { status: 404 });
  fans.splice(i, 1);
  await persist();
}

// Quienes comentaron y recibieron DM o respuesta desde FlashReply, por usuario de Instagram.
export function commentersFromLog(log) {
  const byUser = new Map();
  for (const e of Object.values(log || {})) {
    if (!e?.username || !['sent', 'manual', 'replied'].includes(e.status)) continue;
    const u = String(e.username).toLowerCase();
    const c = byUser.get(u) || { instagram: u, comments: 0, reels: new Set(), lastSeen: '' };
    c.comments++;
    if (e.at && (!c.firstSeen || e.at < c.firstSeen)) c.firstSeen = e.at;
    if (e.mediaId) c.reels.add(e.mediaId);
    if (e.at && e.at > c.lastSeen) c.lastSeen = e.at;
    byUser.set(u, c);
  }
  return byUser;
}

// Lista unida: fans de las páginas de descarga + quienes comentaron, una fila por persona.
export async function listFans() {
  const [fans, log] = await Promise.all([load(), getLog()]);
  const commenters = commentersFromLog(log);
  const rows = fans.map((f) => {
    const c = f.instagram ? commenters.get(f.instagram) : null;
    if (c) commenters.delete(f.instagram);
    // El campo antiguo «downloads» se escribía al registrar el correo. No acredita solicitudes.
    const activity = [
      ...(f.downloads || []).map(({ gateId, title, at }) => ({ gateId, title, at, status: 'legacy' })),
      ...(f.attempts || []).slice().reverse().map(({ id, ...event }) => event),
    ].sort((a, b) => (b.updatedAt || b.at).localeCompare(a.updatedAt || a.at));
    return {
      id: f.id,
      email: f.email || '',
      instagram: f.instagram || '',
      soundcloud: f.soundcloud || '',
      activity,
      downloads: activity.filter((a) => a.status === 'requested').map(({ gateId, title, updatedAt }) => ({ gateId, title, at: updatedAt })),
      comments: c?.comments || 0,
      reels: c?.reels.size || 0,
      firstSeen: [f.firstSeen, c?.firstSeen].filter(Boolean).sort()[0] || '',
      lastSeen: [f.lastSeen, c?.lastSeen].filter(Boolean).sort().at(-1) || '',
      consentAt: f.consentAt || '',
      source: c ? 'both' : 'download',
    };
  });
  for (const c of commenters.values()) {
    rows.push({ id: '', email: '', instagram: c.instagram, soundcloud: '', activity: [], downloads: [], comments: c.comments, reels: c.reels.size, firstSeen: c.firstSeen || '', lastSeen: c.lastSeen, consentAt: '', source: 'instagram' });
  }
  return rows.sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
}

export function _resetCache() {
  cache = null;
}
