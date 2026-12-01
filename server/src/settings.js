// Configuración del formulario (mensajes, botón, filtro, última publicación) en data/settings.json,
// para no rellenar todo al reiniciar. No guarda el Modo prueba ni el estado del envío automático.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';

const file = path.join(dataDir, 'settings.json');
const INTERVALS = [1, 2, 5, 10];

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const list = (v, max) => (Array.isArray(v) ? v.filter((t) => typeof t === 'string').slice(0, 10).map((t) => t.slice(0, max)) : undefined);

// Solo campos conocidos, con tipo y largo controlados; lo demás se descarta.
export function sanitizeSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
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
    mediaId: str(input.mediaId, 64),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export async function getSettings() {
  try {
    return sanitizeSettings(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch {
    return {};
  }
}

// Escrituras en fila y atómicas (archivo temporal + rename), para no dejar el JSON a medias.
let queue = Promise.resolve();
export function saveSettings(input) {
  const settings = sanitizeSettings(input);
  const write = async () => {
    await fs.mkdir(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(settings, null, 2));
    await fs.rename(tmp, file);
    return settings;
  };
  queue = queue.then(write, write);
  return queue;
}
