// Páginas de descarga de remixes («puente» a SoundCloud) en data/gates.json.
// La página manda primero a SoundCloud (comentar, like, repost, seguir) y después ofrece la descarga.
// Los pasos de SoundCloud son opcionales y no se verifican: las reglas de la API de SoundCloud prohíben
// exigir o premiar follows y likes, así que la descarga nunca depende de ellos.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { dataDir } from './store.js';

const file = path.join(dataDir, 'gates.json');
const MAX_GATES = 200;
export const ACTIONS = ['comment', 'like', 'repost', 'follow'];
export const STAT_KEYS = ['visits', ...ACTIONS, 'downloads', 'signups'];
const SC_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com']);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bad = (message) => Object.assign(new Error(message), { status: 400 });

function httpsUrl(v, label, { required = false } = {}) {
  const raw = text(v, 2000);
  if (!raw) {
    if (required) throw bad(`Falta ${label}`);
    return '';
  }
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw bad(`${label[0].toUpperCase()}${label.slice(1)} no es un enlace válido`);
  }
  if (u.protocol !== 'https:') throw bad(`${label[0].toUpperCase()}${label.slice(1)} debe empezar con https://`);
  return u.href;
}

// Enlace de un tema de SoundCloud. Sin parámetros de seguimiento (?si=…, utm_…).
export function soundcloudTrackUrl(v, { required = true } = {}) {
  const href = httpsUrl(v, 'el enlace de SoundCloud', { required });
  if (!href) return '';
  const u = new URL(href);
  if (!SC_HOSTS.has(u.hostname)) throw bad('El enlace de SoundCloud tiene que ser de soundcloud.com');
  const parts = u.pathname.split('/').filter(Boolean);
  if (u.hostname !== 'on.soundcloud.com' && parts.length < 2) throw bad('Pega el enlace del tema, no el de tu perfil');
  return `https://${u.hostname === 'on.soundcloud.com' ? 'on.soundcloud.com' : 'soundcloud.com'}/${parts.join('/')}`;
}

// Perfil del artista para «Seguir»: la primera parte del enlace del tema. Los enlaces cortos no lo traen.
export function soundcloudProfileUrl(trackUrl) {
  try {
    const u = new URL(trackUrl);
    if (u.hostname !== 'soundcloud.com') return '';
    const [user] = u.pathname.split('/').filter(Boolean);
    return user ? `https://soundcloud.com/${user}` : '';
  } catch {
    return '';
  }
}

export function slugify(title) {
  const s = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || 'remix';
}

const emptyStats = () => Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));

// El ID no cambia al editar. Las páginas anteriores reciben el mismo código en cada reinicio.
const gateCode = (id) => createHash('sha256').update(id).digest('hex').slice(0, 12);

// Valida lo que llega del formulario de administración. Devuelve solo campos conocidos.
export function sanitizeGateInput(input) {
  if (!isObject(input)) throw bad('Datos no válidos');
  const title = text(input.title, 120);
  if (!title) throw bad('Falta el título');
  const steps = isObject(input.steps) ? input.steps : {};
  const out = {
    title,
    artist: text(input.artist, 80),
    description: text(input.description, 500),
    soundcloudUrl: soundcloudTrackUrl(input.soundcloudUrl),
    artworkUrl: httpsUrl(input.artworkUrl, 'la carátula'),
    downloadUrl: httpsUrl(input.downloadUrl, 'el enlace de descarga', { required: true }),
    commentPrompt: text(input.commentPrompt, 160),
    steps: Object.fromEntries(ACTIONS.map((a) => [a, steps[a] !== false])),
    askEmail: input.askEmail !== false,
    showPlayer: input.showPlayer !== false,
    enabled: input.enabled !== false,
  };
  if (input.slug !== undefined && input.slug !== '') {
    const slug = text(input.slug, 60).toLowerCase();
    if (!SLUG.test(slug)) throw bad('El nombre del enlace solo puede tener letras, números y guiones');
    out.slug = slug;
  }
  return out;
}

// Lo leído del archivo: se descarta lo que no tenga forma de página.
function sanitizeStored(g) {
  if (!isObject(g) || typeof g.id !== 'string' || !SLUG.test(g.slug || '')) return null;
  try {
    const clean = sanitizeGateInput(g);
    const stats = emptyStats();
    if (isObject(g.stats)) for (const k of STAT_KEYS) if (Number.isFinite(g.stats[k]) && g.stats[k] > 0) stats[k] = Math.floor(g.stats[k]);
    return { id: g.id, code: gateCode(g.id), ...clean, slug: g.slug, createdAt: g.createdAt, updatedAt: g.updatedAt, stats };
  } catch {
    return null;
  }
}

let cache = null;
async function load() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    cache = (Array.isArray(raw?.gates) ? raw.gates : []).map(sanitizeStored).filter(Boolean);
  } catch {
    cache = [];
  }
  return cache;
}

let queue = Promise.resolve();
function persist() {
  const write = async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify({ gates: cache }, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  queue = queue.then(write, write);
  return queue;
}

export async function listGates() {
  return (await load()).map((g) => ({ ...g, followUrl: soundcloudProfileUrl(g.soundcloudUrl) }));
}

export async function getGateByLink({ code, slug }) {
  const key = code ? 'code' : 'slug';
  const value = (code || slug).toLowerCase();
  const g = (await load()).find((x) => x[key] === value);
  return g ? { ...g, followUrl: soundcloudProfileUrl(g.soundcloudUrl) } : null;
}

function uniqueSlug(base, gates, ownId) {
  const taken = new Set(gates.filter((g) => g.id !== ownId).map((g) => g.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const s = `${base.slice(0, 55)}-${i}`;
    if (!taken.has(s)) return s;
  }
  return `${base.slice(0, 50)}-${randomBytes(3).toString('hex')}`;
}

export async function createGate(input) {
  const clean = sanitizeGateInput(input);
  const gates = await load();
  if (gates.length >= MAX_GATES) throw bad(`Máximo ${MAX_GATES} páginas`);
  if (clean.slug && gates.some((g) => g.slug === clean.slug)) throw Object.assign(new Error('Ya hay una página con ese enlace'), { status: 409 });
  const now = new Date().toISOString();
  let id, code;
  do {
    id = randomBytes(12).toString('hex');
    code = gateCode(id);
  } while (gates.some((g) => g.code === code));
  const gate = { id, code, ...clean, slug: clean.slug || uniqueSlug(slugify(clean.title), gates), createdAt: now, updatedAt: now, stats: emptyStats() };
  gates.push(gate);
  await persist();
  return gate;
}

export async function updateGate(id, input) {
  const gates = await load();
  const i = gates.findIndex((g) => g.id === id);
  if (i < 0) throw Object.assign(new Error('Esa página no existe'), { status: 404 });
  const clean = sanitizeGateInput(input);
  if (clean.slug && gates.some((g) => g.id !== id && g.slug === clean.slug)) throw Object.assign(new Error('Ya hay una página con ese enlace'), { status: 409 });
  gates[i] = { ...gates[i], ...clean, slug: clean.slug || gates[i].slug, updatedAt: new Date().toISOString() };
  await persist();
  return gates[i];
}

export async function deleteGate(id) {
  const gates = await load();
  const i = gates.findIndex((g) => g.id === id);
  if (i < 0) throw Object.assign(new Error('Esa página no existe'), { status: 404 });
  gates.splice(i, 1);
  await persist();
}

export async function countStat(id, key) {
  if (!STAT_KEYS.includes(key)) return;
  const g = (await load()).find((x) => x.id === id);
  if (!g) return;
  g.stats[key] = (g.stats[key] || 0) + 1;
  await persist();
}

// Solo para pruebas: vuelve a leer el archivo.
export function _resetCache() {
  cache = null;
}
