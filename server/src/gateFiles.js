// Archivos de las páginas de descarga. Con R2 configurado (r2.js) van a Cloudflare R2: el navegador
// sube directo y el fan descarga directo de R2. Si no, quedan en el servidor (data/gate-files/, en
// Railway dentro del volumen de DATA_DIR). En ambos casos se bajan desde /:code/file con un permiso
// firmado que entrega la página, así el archivo no se puede enlazar directo saltándose los pasos.
import { promises as fs, createWriteStream } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dataDir } from './store.js';
import { signToken, checkToken } from './signing.js';
import * as r2 from './r2.js';

const filesDir = path.join(dataDir, 'gate-files');
const R2_PREFIX = 'gate-files/';
// Dónde quedan los archivos nuevos. Los ya subidos guardan el suyo en la página (`fileStore`).
export const storage = () => (r2.isConfigured() ? 'r2' : 'disk');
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
    return { file, fileName: downloadName(name, ext), fileSize: size, fileStore: 'disk' };
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

// ---------- R2 ----------
// Paso 1: enlace para que el navegador suba el archivo directo a R2 (vale una hora).
export function startR2Upload({ name, size }) {
  if (!r2.isConfigured()) throw err('R2 no está configurado', 503);
  const limit = maxBytes();
  if (!(Number(size) > 0)) throw err('El archivo llegó vacío.');
  if (Number(size) > limit) throw err(`El archivo pesa más de ${Math.round(limit / 1024 / 1024)} MB.`, 413);
  let ext = (/\.([a-z0-9]{2,5})$/i.exec(String(name || ''))?.[1] || '').toLowerCase();
  if (ext === 'aif') ext = 'aiff';
  if (!EXTENSIONS.includes(ext)) throw err('Formato no admitido: sube WAV, MP3, AIFF, FLAC, M4A, OGG o un ZIP.', 415);
  const file = `${randomBytes(16).toString('hex')}.${ext}`;
  return { file, uploadUrl: r2.objectUrl('PUT', R2_PREFIX + file) };
}

// Paso 2: ya subido, se revisa en R2 el tamaño y el formato real. Si no sirve, se borra.
export async function finishR2Upload({ file, name }) {
  if (!r2.isConfigured()) throw err('R2 no está configurado', 503);
  if (!FILE_NAME.test(String(file))) throw err('Archivo no válido');
  const info = await r2.inspect(R2_PREFIX + file);
  if (!info) throw err('El archivo no llegó a R2. Revisa el CORS del bucket y vuelve a subirlo.', 404);
  const ext = sniffAudio(info.head);
  const limit = maxBytes();
  const problem = !info.size ? 'El archivo llegó vacío.'
    : info.size > limit ? `El archivo pesa más de ${Math.round(limit / 1024 / 1024)} MB.`
    : !ext ? 'Formato no admitido: sube WAV, MP3, AIFF, FLAC, M4A, OGG o un ZIP.' : '';
  if (problem) {
    await r2.remove(R2_PREFIX + file).catch(() => {});
    throw err(problem, 415);
  }
  return { file, fileName: downloadName(name, ext), fileSize: info.size, fileStore: 'r2' };
}

// «attachment» con el nombre original (también con tildes, en filename*).
const disposition = (fileName) =>
  `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '')}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

// Enlace de descarga directo desde R2, de corta duración.
export const r2DownloadUrl = (file, fileName) =>
  r2.objectUrl('GET', R2_PREFIX + file, { expires: 15 * 60, query: { 'response-content-disposition': disposition(fileName) } });

// ---------- Disco ----------
export const gateFilePath = (name) => (FILE_NAME.test(String(name)) ? path.join(filesDir, name) : null);

export async function gateFileExists(name, store = 'disk') {
  if (store === 'r2') return FILE_NAME.test(String(name)) && r2.isConfigured() && r2.exists(R2_PREFIX + name);
  const file = gateFilePath(name);
  if (!file) return false;
  return fs.stat(file).then((s) => s.isFile(), () => false);
}

export async function removeGateFile(name, store = 'disk') {
  if (store === 'r2') {
    if (FILE_NAME.test(String(name)) && r2.isConfigured()) await r2.remove(R2_PREFIX + name).catch((e) => console.error(`R2: ${e.message}`));
    return;
  }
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
