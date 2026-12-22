// Lista de fans en data/fans.json: quienes dejaron sus datos en una página de descarga
// (solo lo que escribieron, y solo si aceptaron), más quienes comentaron tus reels y recibieron
// algo desde FlashReply (sale del registro de envíos, no se copia).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { dataDir, getLog } from './store.js';

const file = path.join(dataDir, 'fans.json');
const MAX_FANS = 50000;
const MAX_DOWNLOADS = 50;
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
export async function addSignup({ email, instagram, soundcloud, consentText, gate, now = new Date() }) {
  const data = { email: normalizeEmail(email), instagram: normalizeInstagram(instagram), soundcloud: normalizeSoundcloud(soundcloud) };
  if (!data.email && !data.instagram && !data.soundcloud) return null;
  const fans = await load();
  const at = now.toISOString();
  let fan = fans.find((f) => (data.email && f.email === data.email) || (data.instagram && f.instagram === data.instagram) || (data.soundcloud && f.soundcloud === data.soundcloud));
  if (!fan) {
    if (fans.length >= MAX_FANS) throw Object.assign(new Error('La lista está llena'), { status: 507 });
    fan = { id: randomBytes(6).toString('hex'), firstSeen: at, downloads: [] };
    fans.push(fan);
  }
  for (const k of ['email', 'instagram', 'soundcloud']) if (data[k]) fan[k] = data[k];
  fan.lastSeen = at;
  fan.consentAt = at;
  fan.consentText = String(consentText || '').slice(0, 300);
  if (gate) fan.downloads = [...(fan.downloads || []), { gateId: gate.id, title: gate.title, at }].slice(-MAX_DOWNLOADS);
  await persist();
  return fan;
}

// Agrega el usuario de SoundCloud a quien ya dejó sus datos (con aceptación) y luego conectó su cuenta
// en la página de descarga. No crea fans ni toca la aceptación ni las descargas.
export async function linkSoundcloud({ fanId, soundcloud, now = new Date() }) {
  let user = '';
  try {
    user = normalizeSoundcloud(soundcloud);
  } catch {
    return null;
  }
  const fan = user && (await load()).find((f) => f.id === fanId);
  if (!fan) return null;
  fan.soundcloud = user;
  fan.lastSeen = now.toISOString();
  await persist();
  return fan;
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
    return {
      id: f.id,
      email: f.email || '',
      instagram: f.instagram || '',
      soundcloud: f.soundcloud || '',
      downloads: f.downloads || [],
      comments: c?.comments || 0,
      reels: c?.reels.size || 0,
      firstSeen: [f.firstSeen, c?.firstSeen].filter(Boolean).sort()[0] || '',
      lastSeen: [f.lastSeen, c?.lastSeen].filter(Boolean).sort().at(-1) || '',
      consentAt: f.consentAt || '',
      source: c ? 'both' : 'download',
    };
  });
  for (const c of commenters.values()) {
    rows.push({ id: '', email: '', instagram: c.instagram, soundcloud: '', downloads: [], comments: c.comments, reels: c.reels.size, firstSeen: c.firstSeen || '', lastSeen: c.lastSeen, consentAt: '', source: 'instagram' });
  }
  return rows.sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
}

export function _resetCache() {
  cache = null;
}
