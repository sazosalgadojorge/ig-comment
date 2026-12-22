// Archivos de las páginas de descarga guardados en el servidor (data/gate-files/, en Railway dentro del
// volumen de DATA_DIR). Se bajan desde /:code/file con un permiso firmado que entrega la página,
// así el archivo no se puede enlazar directo saltándose los pasos.
import { promises as fs, createWriteStream } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dataDir } from './store.js';
import { signToken, checkToken } from './signing.js';

const filesDir = path.join(dataDir, 'gate-files');
export const EXTENSIONS = ['wav', 'mp3', 'aiff', 'flac', 'm4a', 'ogg', 'zip'];
export const FILE_NAME = new RegExp(`^[a-f0-9]{32}\\.(?:${EXTENSIONS.join('|')})$`);
const ORPHAN_MS = 24 * 60 * 60 * 1000;
const FILE_TTL = 60 * 60 * 1000;

const err = (message, status = 400) => Object.assign(new Error(message), { status });
export const maxBytes = () => {
  const mb = Number(process.env.GATE_MAX_FILE_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : 500) * 1024 * 1024;
};

// Tipo real según los primeros bytes (no se confía en el nombre ni en lo que diga el navegador).
export function sniffAudio(head) {
  const at = (start, end) => head.subarray(start, end).toString('latin1');
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WAVE') return 'wav';
  if (at(0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(at(8, 12))) return 'aiff';
  if (at(0, 4) === 'fLaC') return 'flac';
  if (at(0, 4) === 'OggS') return 'ogg';
  if (at(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return 'mp3';
  if (at(4, 8) === 'ftyp') return 'm4a';
  if (at(0, 4) === 'PK\u0003\u0004') return 'zip';
  return '';
}

// Nombre con que se descarga: el original sin rutas ni caracteres raros, con la extensión real.
export function downloadName(original, ext) {
  const base = String(original || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .trim()
    .slice(0, 110);
  return `${base || 'descarga'}.${ext}`;
}

// Guarda lo que llega (un archivo, sin formulario) con un nombre imposible de adivinar.
export async function saveGateFile(stream, { name = '' } = {}) {
  await fs.mkdir(filesDir, { recursive: true });
  const tmp = path.join(filesDir, `upload-${randomBytes(8).toString('hex')}.part`);
  const limit = maxBytes();
  let size = 0;
  let head = Buffer.alloc(0);
  const counter = new Transform({
    transform(chunk, enc, cb) {
      size += chunk.length;
      if (head.length < 16) head = Buffer.concat([head, chunk]).subarray(0, 16);
      if (size > limit) return cb(err(`El archivo pesa más de ${Math.round(limit / 1024 / 1024)} MB.`, 413));
      cb(null, chunk);
    },
  });
  try {
    await pipeline(stream, counter, createWriteStream(tmp));
    if (!size) throw err('El archivo llegó vacío.');
    const ext = sniffAudio(head);
    if (!ext) throw err('Formato no admitido: sube WAV, MP3, AIFF, FLAC, M4A, OGG o un ZIP.', 415);
    const file = `${randomBytes(16).toString('hex')}.${ext}`;
    await fs.rename(tmp, path.join(filesDir, file));
    return { file, fileName: downloadName(name, ext), fileSize: size };
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export const gateFilePath = (name) => (FILE_NAME.test(String(name)) ? path.join(filesDir, name) : null);

export async function gateFileExists(name) {
  const file = gateFilePath(name);
  if (!file) return false;
  return fs.stat(file).then((s) => s.isFile(), () => false);
}

export async function removeGateFile(name) {
  const file = gateFilePath(name);
  if (file) await fs.rm(file, { force: true }).catch(() => {});
}

// Borra lo subido que ninguna página usa (formularios que se cancelaron) después de un día.
export async function cleanupGateFiles(used, now = Date.now()) {
  let names = [];
  try {
    names = await fs.readdir(filesDir);
  } catch {
    return;
  }
  for (const name of names) {
    if (used.has(name)) continue;
    const full = path.join(filesDir, name);
    const st = await fs.stat(full).catch(() => null);
    if (st && now - st.mtimeMs > ORPHAN_MS) await fs.rm(full, { force: true }).catch(() => {});
  }
}

// Permiso de una hora para bajar el archivo de una página (lo entrega «Descargar»).
export const fileToken = (gateId, now = Date.now()) => signToken('gate-file', gateId, FILE_TTL, now);
export const checkFileToken = (gateId, token, now = Date.now()) => checkToken('gate-file', gateId, token, now);
