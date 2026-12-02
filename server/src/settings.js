// Configuración del formulario por reel (mensajes, botón, filtro) en data/settings.json,
// para no rellenar todo al reiniciar. No guarda el Modo prueba ni el estado del envío automático.
// Formato: { mediaId: último reel abierto, reels: { [mediaId]: configuración }, defaults?: configuración vieja }.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';

const file = path.join(dataDir, 'settings.json');
const INTERVALS = [1, 2, 5, 10];
const MAX_REELS = 300;
const MEDIA_ID = /^[\w-]{1,64}$/;

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const list = (v, max) => (Array.isArray(v) ? v.filter((t) => typeof t === 'string').slice(0, 10).map((t) => t.slice(0, max)) : undefined);
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const validMediaId = (id) => typeof id === 'string' && MEDIA_ID.test(id);

// Configuración de un reel: solo campos conocidos, con tipo y largo controlados; lo demás se descarta.
export function sanitizeConfig(input) {
  if (!isObject(input)) return {};
  const out = {
    templates: list(input.templates, 1000),
    publicOn: bool(input.publicOn),
    publicReplies: list(input.publicReplies, 300),
    buttonOn: bool(input.buttonOn),
    buttonTitle: str(input.buttonTitle, 20),
    buttonUrl: str(input.buttonUrl, 2000),
    keywords: str(input.keywords, 500),
    includeMedia: bool(input.includeMedia),
    intervalMin: INTERVALS.includes(input.intervalMin) ? input.intervalMin : undefined,
    updatedAt: typeof input.updatedAt === 'string' && !Number.isNaN(Date.parse(input.updatedAt)) ? input.updatedAt : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export function sanitizeSettings(input) {
  if (!isObject(input)) return { reels: {} };
  const mediaId = validMediaId(input.mediaId) ? input.mediaId : undefined;
  const reels = {};
  let defaults;
  if (isObject(input.reels)) {
    for (const [id, cfg] of Object.entries(input.reels).slice(0, MAX_REELS)) {
      if (validMediaId(id) && isObject(cfg)) reels[id] = sanitizeConfig(cfg);
    }
    if (isObject(input.defaults)) defaults = sanitizeConfig(input.defaults);
  } else {
    // Formato anterior: una sola configuración para todos. Queda como punto de partida de los reels nuevos.
    const legacy = sanitizeConfig(input);
    if (Object.keys(legacy).length) defaults = legacy;
  }
  return { ...(mediaId && { mediaId }), reels, ...(defaults && Object.keys(defaults).length && { defaults }) };
}

export async function getSettings() {
  try {
    return sanitizeSettings(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch {
    return { reels: {} };
  }
}

// Escrituras en fila y atómicas (archivo temporal + rename), para no dejar el JSON a medias.
let queue = Promise.resolve();
function update(change) {
  const write = async () => {
    const settings = sanitizeSettings(change(await getSettings()));
    await fs.mkdir(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(settings, null, 2));
    await fs.rename(tmp, file);
    return settings;
  };
  queue = queue.then(write, write);
  return queue;
}

export function saveReel(mediaId, config) {
  return update((s) => ({ ...s, mediaId, reels: { ...s.reels, [mediaId]: { ...sanitizeConfig(config), updatedAt: new Date().toISOString() } } }));
}

export function removeReel(mediaId) {
  return update((s) => {
    const { [mediaId]: _, ...reels } = s.reels;
    return { ...s, reels };
  });
}

export function setLastMedia(mediaId) {
  return update((s) => ({ ...s, mediaId }));
}
