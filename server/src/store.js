// Registro local de envíos reales, para no enviar dos veces al mismo comentario o usuario.
// `manual`: enviado a mano fuera de la app (marcado con «Ya se lo mandé», o Meta dijo que ya tenía respuesta).
// `replied`: solo se respondió en público (modo «Solo responder»); no cuenta como DM enviado.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// DATA_DIR permite usar un volumen persistente (Railway); por defecto, data/ en la raíz del proyecto.
export const dataDir = process.env.DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const dir = dataDir;
const file = path.join(dir, 'sent.json');

let cache = null;

async function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    cache = {};
  }
  return cache;
}

export async function getLog() {
  return { ...(await load()) };
}

// Estados que cuentan como "esta persona ya recibió el enlace".
export const DONE = new Set(['sent', 'manual']);
export const isDone = (entry) => DONE.has(entry?.status);

// Escrituras en fila y atómicas (archivo temporal + rename): el registro es lo que evita duplicados.
let queue = Promise.resolve();
function persist() {
  const write = async () => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(cache, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  queue = queue.then(write, write);
  return queue;
}

// Espera a que terminen las escrituras pendientes (al apagar el servidor).
export const flush = () => queue.catch(() => {});

export async function record(commentId, entry) {
  const log = await load();
  log[commentId] = entry;
  await persist();
}

// Importa un respaldo: solo agrega comentarios que no estén ya en el registro (nunca pisa ni borra).
const STATUSES = new Set(['sent', 'manual', 'failed', 'replied']);
export async function importEntries(entries) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw Object.assign(new Error('El respaldo no es válido'), { status: 400 });
  const log = await load();
  let added = 0;
  let skipped = 0;
  for (const [id, e] of Object.entries(entries)) {
    const valid = /^[\w-]{1,64}$/.test(id) && e && typeof e === 'object' && STATUSES.has(e.status);
    if (!valid || log[id]) {
      skipped++;
      continue;
    }
    log[id] = Object.fromEntries(
      Object.entries(e).filter(([k, v]) => /^[a-zA-Z]{1,20}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 500) : v]),
    );
    added++;
  }
  if (added) await persist();
  return { added, skipped };
}

export async function remove(commentId) {
  const log = await load();
  delete log[commentId];
  await persist();
}

// Con mediaId solo cuenta a quien recibió por esa publicación: cada post tiene su propio enlace.
// Los registros sin mediaId (muy antiguos) siguen contando para todas, por si acaso.
export function sentUsernames(log, mediaId) {
  return new Set(
    Object.values(log)
      .filter((e) => isDone(e) && e.username && (!mediaId || !e.mediaId || e.mediaId === mediaId))
      .map((e) => e.username.toLowerCase()),
  );
}
