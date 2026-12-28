import { snapshotWorker } from './releaseMetrics.js';
// Publicar y programar desde la app: reels, fotos, carruseles e historias (pestaña «Publicar»),
// y videos en TikTok (network: 'tiktok', ver tiktok.js).
// Instagram no tiene agenda por API: el servidor guarda cada publicación con su hora y la publica él mismo.
// Los contenedores de Meta vencen a las 24 h, así que se crean recién al momento de publicar.
// Registro en data/publish.json (con MOCK_META=1, en data/publish.mock.json, para no mezclar pruebas con lo real).
// Archivos subidos en data/publish-media/: Meta los descarga desde PUBLIC_URL/publish-media/<nombre aleatorio>.
import { randomBytes, randomUUID } from 'node:crypto';
import { promises as fs, createWriteStream } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { dataDir } from './store.js';
import { GRADUATIONS, trialParams, isMock, getMe, getMedia, createContainer, getContainerStatus, publishContainer, getPublishingLimit, clearMediaCache } from './meta.js';
import { timeZone } from './repostSchedule.js';
import { draftMessages } from './messages.js';
import { parseKeywords } from './keywords.js';
import { sanitizeConfig, saveReel } from './settings.js';
import { automationLimitWarning, getAutomations, startAutomation } from './automation.js';
import * as tiktok from './tiktok.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const KINDS = ['reel', 'image', 'carousel', 'story'];
export const NETWORKS = ['instagram', 'tiktok'];
export const MAX_CAPTION = 2200;
export const MAX_HASHTAGS = 30;
export const MAX_MENTIONS = 20;
export const MAX_CAROUSEL = 20;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
export const MAX_STORY_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_AHEAD_DAYS = 60; // hasta cuándo se puede programar
const LATE_LIMIT = 12 * HOUR; // si el servidor estuvo apagado más que esto después de la hora, no se publica solo
const RETRY_MS = 15 * MINUTE;
const MAX_ATTEMPTS = 3;
const LIMIT_WAIT = HOUR; // cupo de Meta lleno: se vuelve a intentar en 1 h
const ORPHAN_MS = DAY; // archivos subidos que nadie usó
const FILE_NAME = /^[a-f0-9]{32}\.(jpg|mp4|mov)$/;

const err = (message, status = 400) => Object.assign(new Error(message), { status });

// ---------- Horas en la zona elegida (REPOST_TZ, por defecto America/Santiago) ----------
// Diferencia entre la hora local de `tz` y UTC en ese instante, en ms.
function offsetAt(ts, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
}

// «2026-12-21T19:00» en la zona `tz` → milisegundos UTC (o NaN si no es válido).
export function zonedToUtc(local, tz = timeZone()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local || ''));
  if (!m) return NaN;
  const wall = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]);
  let ts = wall - offsetAt(wall, tz);
  ts = wall - offsetAt(ts, tz); // segunda vuelta por si ese día cambia la hora (horario de verano)
  return ts;
}

// ---------- Archivos ----------
const mediaDir = path.join(dataDir, 'publish-media');
const publicBase = () => (process.env.PUBLIC_URL || '').trim().replace(/\/$/, '');

// Tipo real según los primeros bytes (no se confía en el nombre ni en lo que diga el navegador).
export function sniff(head) {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { type: 'image', ext: 'jpg' };
  const box = head.subarray(4, 8).toString('latin1');
  if (box === 'ftyp') {
    const brand = head.subarray(8, 12).toString('latin1');
    return { type: 'video', ext: brand === 'qt  ' ? 'mov' : 'mp4' };
  }
  if (['moov', 'wide', 'mdat', 'free'].includes(box)) return { type: 'video', ext: 'mov' };
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { error: 'Instagram solo acepta fotos JPG. Esta es PNG.' };
  if (head.subarray(4, 12).toString('latin1').startsWith('ftypheic') || head.subarray(8, 12).toString('latin1') === 'heic') return { error: 'Instagram solo acepta fotos JPG. Esta es HEIC.' };
  return { error: 'Formato no admitido: sube una foto JPG o un video MP4 o MOV.' };
}

// Guarda lo que llega (un archivo, sin formulario) en data/publish-media con un nombre imposible de adivinar.
export async function saveUpload(stream, { maxBytes = MAX_VIDEO_BYTES } = {}) {
  await fs.mkdir(mediaDir, { recursive: true });
  const tmp = path.join(mediaDir, `upload-${randomBytes(8).toString('hex')}.part`);
  let size = 0;
  let head = Buffer.alloc(0);
  const counter = new Transform({
    transform(chunk, enc, cb) {
      size += chunk.length;
      if (head.length < 16) head = Buffer.concat([head, chunk]).subarray(0, 16);
      if (size > maxBytes) return cb(err('El archivo pesa más de 300 MB, el máximo de Instagram para videos.', 413));
      cb(null, chunk);
    },
  });
  try {
    await pipeline(stream, counter, createWriteStream(tmp));
    if (!size) throw err('El archivo llegó vacío.');
    const kind = sniff(head);
    if (kind.error) throw err(kind.error, 415);
    if (kind.type === 'image' && size > MAX_IMAGE_BYTES) throw err('La foto pesa más de 8 MB, el máximo de Instagram.', 413);
    const file = `${randomBytes(16).toString('hex')}.${kind.ext}`;
    await fs.rename(tmp, path.join(mediaDir, file));
    return { file, type: kind.type, size };
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

// Ruta del archivo para servirlo en /publish-media/<nombre> (Meta lo descarga de ahí), o null.
export function mediaFilePath(name) {
  return FILE_NAME.test(String(name)) ? path.join(mediaDir, name) : null;
}

// La portada se conserva mientras cualquier publicación todavía pueda necesitarla.
const attachments = (p) => p.coverFile ? [...p.items, { file: p.coverFile }] : p.items;

export async function deleteUpload(name) {
  const file = mediaFilePath(name);
  if (!file) throw err('Archivo no válido');
  const posts = await load();
  if (posts.some((p) => KEEP_FILES.has(p.status) && attachments(p).some((i) => i.file === name))) throw err('Ese archivo es parte de una publicación: cancélala primero.', 409);
  await fs.rm(file, { force: true });
  return { ok: true };
}

// ---------- Validación ----------
const countTags = (text, re) => (String(text).match(re) || []).length;

export function checkCaption(caption, kind) {
  const text = String(caption || '');
  if (kind === 'story') return text.trim() ? 'Las historias publicadas por API no llevan texto. Escríbelo en la imagen o el video.' : '';
  if (text.length > MAX_CAPTION) return `La descripción tiene ${text.length} caracteres (máximo ${MAX_CAPTION}).`;
  if (countTags(text, /#[^\s#]+/g) > MAX_HASHTAGS) return `Instagram permite hasta ${MAX_HASHTAGS} hashtags.`;
  if (countTags(text, /(^|[^\w])@[\w.]+/g) > MAX_MENTIONS) return `Instagram permite hasta ${MAX_MENTIONS} menciones (@).`;
  return '';
}

// La prueba de respuestas es independiente de la revisión sin publicar.
function prepareAutomation(input) {
  const prefs = sanitizeConfig(input.prefs);
  delete prefs.media;
  delete prefs.updatedAt;
  if (!prefs.mode || typeof prefs.keywords !== 'string' || typeof prefs.includeMedia !== 'boolean' || !prefs.intervalMin) {
    throw err('Revisa el tipo de respuesta, el filtro y la frecuencia del envío automático.');
  }
  if (prefs.keywords !== input.prefs.keywords || (prefs.keywords.trim() && !parseKeywords(prefs.keywords).length)) {
    throw err('Revisa las palabras clave del envío automático.');
  }
  const messages = draftMessages(input.prefs);
  if (messages.error) throw err(messages.error);
  if (messages.button && messages.button.url.length > 2000) throw err('El enlace del botón es demasiado largo.');
  // No permitir que el recorte de campos cambie el mensaje que se revisó.
  if (!isDeepStrictEqual(messages, draftMessages(prefs))) throw err('Revisa los mensajes del envío automático.');
  return { prefs, dryRun: input.dryRun !== false, status: 'pending' };
}

function username(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_.]{1,30}$/.test(name)) throw err('Revisa los nombres de usuario de Instagram.');
  return name;
}

function instagramOptions(v, kind) {
  const options = {};
  if (v.collaborators != null) {
    if (!Array.isArray(v.collaborators) || v.collaborators.length > 3) throw err('Puedes invitar hasta 3 colaboradores.');
    if (v.collaborators.length) options.collaborators = v.collaborators.map(username);
  }
  if (v.locationId) {
    if (typeof v.locationId !== 'string' || !/^[1-9]\d{0,24}$/.test(v.locationId)) throw err('Usa el ID numérico del lugar de Facebook.');
    options.locationId = v.locationId;
  }
  if (v.audioName) {
    if (kind !== 'reel' || typeof v.audioName !== 'string') throw err('El nombre del audio solo se admite en reels.');
    options.audioName = v.audioName.trim();
  }
  if (kind === 'story' && Object.keys(options).length) throw err('Estas opciones no están disponibles para historias.');
  return options;
}

function itemOptions(raw, item, kind, index) {
  const label = 'Lámina ' + (index + 1);
  if (raw.altText) {
    if (item.type !== 'image' || kind === 'story' || typeof raw.altText !== 'string' || raw.altText.length > 1000) {
      throw err(label + ' · El texto alternativo admite hasta 1000 caracteres en fotos del feed.');
    }
    item.altText = raw.altText;
  }
  if (raw.tags != null) {
    if (!Array.isArray(raw.tags) || kind === 'story') throw err(label + ' · Revisa las etiquetas.');
    if (raw.tags.length) item.tags = raw.tags.map((tag) => {
      const name = username(tag?.username);
      if (item.type === 'video') return { username: name };
      const { x, y } = tag;
      if (![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) throw err(label + ' · La etiqueta está fuera de la imagen.');
      return { username: name, x, y };
    });
  }
}

// Limpia y revisa lo que manda la pantalla. Devuelve { post } listo para guardar o lanza un error con el motivo.
export async function validatePost(input, { now = Date.now(), tz = timeZone(), fileInfo = statUpload, libraryVideo } = {}) {
  const v = input && typeof input === 'object' ? input : {};
  if (v.automation != null && (v.network === 'tiktok' || v.kind === 'story')) {
    throw err('El envío automático solo está disponible para reels, fotos y carruseles de Instagram.');
  }
  if (v.graduation != null) {
    if (v.network === 'tiktok' || v.kind !== 'reel' || !GRADUATIONS.includes(v.graduation)) throw err('Opción de reel de prueba no válida.');
    if (v.automation != null) throw err('Los reels de prueba no admiten respuestas automáticas.');
  }
  if (v.network === 'tiktok') return validateTikTok(v, { now, tz, fileInfo });
  const kind = KINDS.includes(v.kind) ? v.kind : null;
  if (!kind) throw err('Elige qué quieres publicar: reel, foto, carrusel o historia.');
  const raw = Array.isArray(v.items) ? v.items : [];
  if (!raw.length) throw err('Agrega la foto o el video.');
  if (raw.length > MAX_CAROUSEL) throw err(`Un carrusel lleva como máximo ${MAX_CAROUSEL} fotos o videos.`);

  const items = [];
  for (const [i, it] of raw.entries()) {
    const n = raw.length > 1 ? ` ${i + 1}` : '';
    if (libraryVideo && it?.assetId === libraryVideo.id && kind === 'reel') {
      items.push({ type: 'video', assetId: libraryVideo.id, size: libraryVideo.size });
    } else if (it?.file) {
      if (!mediaFilePath(it.file)) throw err(`El archivo${n} no es válido.`);
      const info = await fileInfo(it.file);
      if (!info) throw err(`El archivo${n} ya no está en el servidor: vuelve a subirlo.`);
      items.push({ type: info.type, file: it.file, size: info.size });
    } else if (it?.url) {
      let url;
      try {
        url = new URL(String(it.url).trim());
      } catch {
        throw err(`El enlace${n} no es válido.`);
      }
      if (url.protocol !== 'https:') throw err(`El enlace${n} tiene que empezar con https:// (Meta lo descarga desde ahí).`);
      if (!['image', 'video'].includes(it.type)) throw err(`Indica si el enlace${n} es foto o video.`);
      items.push({ type: it.type, url: url.href.slice(0, 2000) });
    } else {
      throw err(`Falta el archivo o el enlace${n}.`);
    }
    itemOptions(it, items[i], kind, i);
  }

  const videos = items.filter((x) => x.type === 'video').length;
  if (kind === 'reel' && (items.length !== 1 || videos !== 1)) throw err('Un reel es un solo video.');
  if (kind === 'image' && (items.length !== 1 || videos !== 0)) throw err('Una foto es una sola imagen JPG. Para varias, elige Carrusel.');
  if (kind === 'story' && items.length !== 1) throw err('Una historia es una sola foto o un solo video.');
  if (kind === 'carousel' && items.length < 2) throw err('Un carrusel necesita al menos 2 fotos o videos.');
  for (const it of items) {
    if (it.type === 'video' && kind === 'story' && it.size > MAX_STORY_VIDEO_BYTES) throw err('Los videos de historia pueden pesar hasta 100 MB.');
  }
  if (v.coverFile != null) {
    if (kind !== 'reel' || typeof v.coverFile !== 'string' || !mediaFilePath(v.coverFile)) throw err('Portada de reel no válida.');
    const cover = await fileInfo(v.coverFile);
    if (cover?.type !== 'image' || cover.size > MAX_IMAGE_BYTES) throw err('Vuelve a subir una portada JPG de hasta 8 MB.');
  }
  if ((libraryVideo || v.coverFile || items.some((x) => x.file)) && !publicBase()) {
    throw err('Para publicar archivos subidos falta PUBLIC_URL (la dirección pública de este servidor): Meta los descarga desde ahí. Otra opción: usa un enlace https.');
  }

  const caption = kind === 'story' ? '' : String(v.caption || '');
  const captionError = checkCaption(v.caption, kind);
  if (captionError) throw err(captionError);

  const scheduledAt = whenOf(v, now, tz);

  const shareToFeed = kind === 'reel' && !v.graduation ? v.shareToFeed !== false : undefined;
  let thumbOffsetMs;
  if (kind === 'reel' && v.thumbOffsetSec !== '' && v.thumbOffsetSec != null) {
    if (v.coverFile) throw err('Elige una portada o un fotograma.');
    thumbOffsetMs = Math.round(Number(v.thumbOffsetSec) * 1000);
    if (!(thumbOffsetMs >= 0 && thumbOffsetMs < 15 * 60 * 1000 && (v.duration == null || thumbOffsetMs < v.duration * 1000))) throw err('El segundo de la portada no es válido.');
  }

  return {
    post: {
      kind, items, caption, ...instagramOptions(v, kind),
      ...(v.graduation && { graduation: v.graduation }),
      ...(v.coverFile && { coverFile: v.coverFile }),
      ...(v.automation != null && { automation: prepareAutomation(v.automation) }),
      ...(shareToFeed !== undefined && { shareToFeed }),
      ...(thumbOffsetMs !== undefined && { thumbOffsetMs }),
      scheduledAt: new Date(scheduledAt).toISOString(),
      now: v.when !== 'later',
    },
  };
}

function whenOf(v, now, tz) {
  if (v.when !== 'later') return now;
  const ts = zonedToUtc(v.scheduledLocal, tz);
  if (!Number.isFinite(ts) || new Date(ts + offsetAt(ts, tz)).toISOString().slice(0, 16) !== v.scheduledLocal) throw err('Elige el día y la hora.');
  if (ts < now + MINUTE) throw err('Esa hora ya pasó. Elige una hora futura.');
  if (ts > now + MAX_AHEAD_DAYS * DAY) throw err(`Se puede programar hasta ${MAX_AHEAD_DAYS} días adelante.`);
  return ts;
}

// TikTok: un solo video subido a este servidor (TikTok solo descarga enlaces de dominios verificados),
// con la privacidad y las opciones que eligió la persona (sin valores por defecto, como pide TikTok).
async function validateTikTok(v, { now, tz, fileInfo }) {
  const raw = Array.isArray(v.items) ? v.items : [];
  if (raw.length !== 1) throw err('En TikTok se publica un solo video.');
  const it = raw[0];
  if (!it?.file) throw err('Sube el video desde tu computador o celular: TikTok no acepta enlaces de otros sitios.');
  if (!mediaFilePath(it.file)) throw err('El archivo no es válido.');
  const info = await fileInfo(it.file);
  if (!info) throw err('El archivo ya no está en el servidor: vuelve a subirlo.');
  if (info.type !== 'video') throw err('En TikTok se publica un video (MP4 o MOV).');
  const caption = String(v.caption || '');
  if (caption.length > tiktok.MAX_TITLE) throw err(`La descripción tiene ${caption.length} caracteres (máximo ${tiktok.MAX_TITLE}).`);
  const options = tiktok.validateOptions(v.tiktok);
  let thumbOffsetMs;
  if (v.thumbOffsetSec !== '' && v.thumbOffsetSec != null) {
    if (v.coverFile) throw err('Elige una portada o un fotograma.');
    thumbOffsetMs = Math.round(Number(v.thumbOffsetSec) * 1000);
    if (!(thumbOffsetMs >= 0 && thumbOffsetMs < 15 * 60 * 1000 && (v.duration == null || thumbOffsetMs < v.duration * 1000))) throw err('El segundo de la portada no es válido.');
  }
  const scheduledAt = whenOf(v, now, tz);
  return {
    post: {
      network: 'tiktok', kind: 'video', items: [{ type: 'video', file: it.file, size: info.size }], caption, tiktok: options,
      ...(thumbOffsetMs !== undefined && { thumbOffsetMs }),
      scheduledAt: new Date(scheduledAt).toISOString(),
      now: v.when !== 'later',
    },
  };
}

async function statUpload(name) {
  const file = mediaFilePath(name);
  if (!file) return null;
  try {
    const st = await fs.stat(file);
    return { type: name.endsWith('.jpg') ? 'image' : 'video', size: st.size };
  } catch {
    return null;
  }
}

// ---------- Registro ----------
// Estados: scheduled → publishing → published | failed | missed · canceled.
// `phase` dice hasta dónde llegó una publicación en curso: si el servidor se reinicia antes de pedirle a Meta
// que publique (`containers`), se vuelve a intentar; si ya se lo pidió (`publish`), no se repite, para no duplicar.
const KEEP_FILES = new Set(['scheduled', 'publishing', 'failed', 'missed']);
const fileName = () => path.join(dataDir, isMock() ? 'publish.mock.json' : 'publish.json');
let cache = null;
let loading;

function load() {
  if (loading) return loading;
  if (cache) return Promise.resolve(cache);
  return loading = readPosts().finally(() => { loading = null; });
}

async function readPosts() {
  try {
    cache = JSON.parse(await fs.readFile(fileName(), 'utf8'));
    if (!Array.isArray(cache)) cache = [];
  } catch {
    cache = [];
  }
  let changed = false;
  for (const p of cache) {
    if (p.status === 'published' && p.automation?.status === 'starting') {
      Object.assign(p.automation, { status: 'failed', error: 'El servidor se reinició durante la activación. Revisa el envío en Comentarios y DMs.' });
      changed = true;
    }
    if (p.status !== 'publishing') continue;
    changed = true;
    if (p.phase === 'publish') {
      Object.assign(p, { status: 'failed', step: '', error: `El servidor se reinició justo cuando se publicaba. Revisa en ${netName(p)} si salió antes de reintentar.` });
    } else {
      Object.assign(p, { status: 'scheduled', step: '', notBefore: 0 }); // nada se publicó todavía: se reintenta solo
    }
  }
  if (changed) await persist();
  return cache;
}

let writes = Promise.resolve();
function persist() {
  const write = async () => {
    await fs.mkdir(dataDir, { recursive: true });
    const f = fileName();
    await fs.writeFile(`${f}.tmp`, JSON.stringify(cache, null, 2));
    await fs.rename(`${f}.tmp`, f);
  };
  writes = writes.then(write, write);
  return writes;
}

// Solo para las pruebas: olvida lo cargado en memoria, como si el servidor se reiniciara.
export function _reload() {
  cache = null;
}

const netName = (p) => (p.network === 'tiktok' ? 'TikTok' : 'Instagram');
const view = (p) => ({ network: 'instagram', ...p });

// La sala necesita el historial del tema incluso si ya salió de las 50 entradas recientes.
export async function releasePosts(campaignId) {
  return (await load()).filter((p) => p.campaign?.id === campaignId)
    .map(({ id, kind, network = 'instagram', graduation, caption, status, scheduledAt, doneAt, mediaId, permalink, snapshots }) =>
      ({ id, kind, network, graduation, caption, status, scheduledAt, doneAt, mediaId, permalink, snapshots }))
    .sort((a, b) => Date.parse(b.doneAt || b.scheduledAt) - Date.parse(a.doneAt || a.scheduledAt));
}

export async function listPosts() {
  const posts = await load();
  const scheduled = posts.filter((p) => p.status === 'scheduled' || p.status === 'publishing')
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const history = posts.filter((p) => p.status !== 'scheduled' && p.status !== 'publishing')
    .sort((a, b) => Date.parse(b.doneAt || b.scheduledAt) - Date.parse(a.doneAt || a.scheduledAt))
    .slice(0, 50);
  return { scheduled: scheduled.map(view), history: history.map(view), timeZone: timeZone(), publicUrl: Boolean(publicBase()), mock: isMock() };
}

export async function findBatchPost(id) {
  return id && (await load()).find((p) => p.batchDraftId === id);
}

// Revisa (dryRun) o guarda una publicación. «Ahora» queda con la hora actual y el programador la toma de inmediato.
export async function createPost(input, { dryRun = true, now = Date.now(), campaign, batchDraftId } = {}) {
  const { post } = await validatePost(input, { now });
  if (campaign) post.campaign = campaign;
  let limit = null;
  if (post.network === 'tiktok') {
    // Se revisa contra lo que TikTok permite hoy a la cuenta (también se revisa de nuevo al publicar).
    post.tiktok = tiktok.checkAgainstCreator(post.tiktok, await tiktok.creatorInfo());
  } else {
    limit = await getPublishingLimit((await getMe()).user_id).catch(() => null);
  }
  if (dryRun) {
    const warning = post.automation && automationLimitWarning();
    return { dryRun: true, ok: true, post, limit, ...(warning && { automationWarning: warning }) };
  }
  const posts = await load();
  if (batchDraftId) {
    if (posts.some((p) => p.batchDraftId === batchDraftId)) throw err('Este borrador ya se programó.', 409);
    if (posts.some((p) => ['scheduled', 'publishing'].includes(p.status) && p.scheduledAt === post.scheduledAt)) throw err('Ya hay una publicación a esta hora. Elige otra.', 409);
    post.batchDraftId = batchDraftId;
  }
  const entry = { id: randomUUID(), ...post, status: 'scheduled', createdAt: new Date(now).toISOString(), attempts: 0 };
  delete entry.now;
  posts.push(entry);
  await persist();
  if (post.now) setImmediate(() => tick().catch(() => {}));
  return { ok: true, post: view(entry), limit };
}

// Solo mueve entradas todavía en cola. La copia no arrastra intentos, identificadores ni automatizaciones.
export async function planPost(id, input, now = Date.now()) {
  const posts = await load();
  const p = posts.find((x) => x.id === id);
  if (!p || p.status !== 'scheduled' || p.scheduledAt !== input?.previous || p.attempts || p.phase) throw err('La publicación cambió o ya comenzó. Actualiza la lista.', 409);
  if (!['duplicate', 'reschedule'].includes(input.action)) throw err('Acción desconocida.');
  const scheduledAt = new Date(whenOf({ when: 'later', scheduledLocal: input.scheduledLocal }, now, timeZone())).toISOString();
  if (p.scheduledAt === scheduledAt) throw err('Elige otra fecha u hora.');
  let result = p;
  if (input.action === 'duplicate') {
    if (p.network === 'tiktok') throw err('Para TikTok, prepara un nuevo envío y confirma la privacidad.');
    const { kind, caption, items, shareToFeed, thumbOffsetMs, coverFile, graduation, collaborators, locationId, audioName } = p;
    result = { id: randomUUID(), kind, caption, ...(p.campaign && { campaign: { ...p.campaign } }), items: structuredClone(items), shareToFeed, thumbOffsetMs, coverFile, graduation, collaborators, locationId, audioName,
      scheduledAt, status: 'scheduled', createdAt: new Date(now).toISOString(), attempts: 0 };
    posts.push(result);
  } else {
    p.scheduledAt = scheduledAt;
  }
  await persist();
  return view(result);
}

async function dropFiles(p) {
  const posts = await load();
  for (const it of attachments(p)) {
    if (it.file && !posts.some((other) => other !== p && KEEP_FILES.has(other.status) && attachments(other).some((i) => i.file === it.file))) await fs.rm(path.join(mediaDir, it.file), { force: true }).catch(() => {});
  }
}

// Cancelar una programada, o descartar una fallida (borra sus archivos).
export async function cancelPost(id) {
  const posts = await load();
  const p = posts.find((x) => x.id === id);
  if (!p) throw err('No existe', 404);
  if (p.status === 'publishing') throw err('Ya se está publicando: no se puede cancelar.', 409);
  if (!['scheduled', 'failed', 'missed'].includes(p.status)) throw err('Esa publicación ya terminó.', 409);
  Object.assign(p, { status: 'canceled', doneAt: new Date().toISOString() });
  await persist();
  await dropFiles(p);
  return view(p);
}

// Volver a intentar una fallida o atrasada: queda para publicarse ahora.
export async function retryPost(id) {
  const posts = await load();
  const p = posts.find((x) => x.id === id);
  if (!p) throw err('No existe', 404);
  if (!['failed', 'missed'].includes(p.status)) throw err('Solo se puede reintentar una que falló o quedó atrasada.', 409);
  if (p.containerId && p.network !== 'tiktok') {
    const status = await getContainerStatus(p.containerId).catch(() => null);
    if (status?.status_code === 'PUBLISHED') throw err('Instagram ya publicó este contenido. No se repetirá.', 409);
    if (!['ERROR', 'EXPIRED', 'FINISHED'].includes(status?.status_code)) throw err('Instagram todavía no confirma el resultado. Revisa la cuenta antes de reintentar.', 409);
    delete p.containerId;
  }
  for (const it of attachments(p)) {
    if (it.file && !(await statUpload(it.file))) throw err('El archivo ya no está en el servidor: crea la publicación de nuevo.', 409);
  }
  Object.assign(p, { status: 'scheduled', scheduledAt: new Date().toISOString(), attempts: 0, error: '', notBefore: 0, doneAt: undefined });
  await persist();
  setImmediate(() => tick().catch(() => {}));
  return view(p);
}

// ---------- Publicar ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pollMs = () => (isMock() ? 100 : 10 * 1000);

const urlOf = (it) => (it.file ? `${publicBase()}/publish-media/${it.file}` : it.url);
const source = (it) => (it.type === 'video' ? { video_url: urlOf(it) } : { image_url: urlOf(it) });

const postParams = (p) => ({
  caption: p.caption,
  ...(p.collaborators && { collaborators: JSON.stringify(p.collaborators) }),
  ...(p.locationId && { location_id: p.locationId }),
});

const mediaParams = (item) => ({
  ...source(item),
  ...(item.altText && { alt_text: item.altText }),
  ...(item.tags && { user_tags: JSON.stringify(item.tags) }),
});

export function carouselParams(p, children) {
  return { media_type: 'CAROUSEL', children: children.join(','), ...postParams(p) };
}

export function containerParams(p) {
  if (p.kind === 'reel') {
    return [{
      media_type: 'REELS', ...mediaParams(p.items[0]), ...postParams(p),
      ...(p.graduation ? { trial_params: trialParams(p.graduation) } : { share_to_feed: p.shareToFeed !== false }),
      ...(p.coverFile ? { cover_url: urlOf({ file: p.coverFile }) } : { thumb_offset: p.thumbOffsetMs }),
      ...(p.audioName && { audio_name: p.audioName }),
    }];
  }
  if (p.kind === 'image') return [{ ...mediaParams(p.items[0]), ...postParams(p) }];
  if (p.kind === 'story') return [{ media_type: 'STORIES', ...source(p.items[0]) }];
  return p.items.map((it) => ({ ...(it.type === 'video' && { media_type: 'VIDEO' }), ...mediaParams(it), is_carousel_item: true }));
}

async function waitReady(containerId, p, label) {
  const deadline = Date.now() + 10 * MINUTE;
  while (Date.now() < deadline) {
    const s = await getContainerStatus(containerId);
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw Object.assign(new Error(`Meta no pudo procesar ${label}: ${s.status || s.status_code}`), { final: true });
    p.step = `Meta está procesando ${label}`;
    await sleep(pollMs());
  }
  throw Object.assign(new Error(`Meta tardó más de 10 minutos en procesar ${label}`), { final: true });
}

function explain(e) {
  if (e.code === 10 || e.code === 200 || /permission/i.test(e.message || '')) {
    return `${e.message}. Falta el permiso de publicar contenido (instagram_business_content_publish, o instagram_content_publish con token EAA): vuelve a generar el token con ese permiso.`;
  }
  if (e.code === 9004 || /download|fetch|url/i.test(e.message || '')) {
    return `${e.message}. Meta no pudo descargar el archivo: revisa que PUBLIC_URL sea la dirección pública de este servidor, o que el enlace se abra sin iniciar sesión.`;
  }
  return e.message;
}

// Errores de red, de Meta caído o de límite de uso: vale la pena reintentar.
const transient = (e) => !e.final && (!e.status || e.status >= 500 || e.status === 429 || [1, 2, 4, 17, 32, 613].includes(e.code));

// TikTok: se sube el archivo del servidor por partes y se espera a que TikTok lo procese.
async function publishTikTok(p) {
  Object.assign(p, { status: 'publishing', phase: 'containers', step: 'Enviando a TikTok', startedAt: new Date().toISOString(), attempts: (p.attempts || 0) + 1, error: '' });
  await persist();
  try {
    const it = p.items[0];
    const file = path.join(mediaDir, it.file);
    const st = await fs.stat(file).catch(() => null);
    if (!st) throw Object.assign(new Error('El video ya no está en el servidor: crea la publicación de nuevo.'), { final: true });
    const r = await tiktok.publishVideo(p, { file, size: st.size, mime: it.file.endsWith('.mov') ? 'video/quicktime' : 'video/mp4' }, {
      step: (s) => { p.step = s; },
      sent: async (publishId) => {
        Object.assign(p, { phase: 'publish', publishId });
        await persist();
      },
    });
    Object.assign(p, { status: 'published', phase: '', step: '', publishId: r.publishId, postId: r.postId, permalink: r.permalink, doneAt: new Date().toISOString() });
    await persist();
    await dropFiles(p);
  } catch (e) {
    if (p.phase === 'containers' && transient(e) && p.attempts < MAX_ATTEMPTS) {
      Object.assign(p, { status: 'scheduled', phase: '', step: '', notBefore: Date.now() + RETRY_MS, error: `${e.message} (intento ${p.attempts} de ${MAX_ATTEMPTS}; se reintenta en 15 min)` });
    } else {
      const unsure = p.phase === 'publish' ? ' Revisa en TikTok si salió antes de reintentar.' : '';
      Object.assign(p, { status: 'failed', phase: '', step: '', error: `${e.message}${unsure}`, doneAt: new Date().toISOString() });
    }
    await persist();
  }
}

// La publicación ya está confirmada. Ningún fallo aquí debe volver a enviarla a Meta.
async function activateResponses(p, account) {
  const a = p.automation;
  Object.assign(a, { status: 'starting', error: '' });
  await persist();
  try {
    const me = account || await getMe();
    const { prefs, dryRun } = a;
    const messages = draftMessages(prefs);
    if (messages.error) throw err(messages.error);
    const media = {
      media_type: { reel: 'VIDEO', image: 'IMAGE', carousel: 'CAROUSEL_ALBUM' }[p.kind],
      caption: p.caption, permalink: p.permalink, thumbnail_url: p.thumb, timestamp: p.doneAt,
    };
    await saveReel(p.mediaId, { ...prefs, media }, { onlyIfNew: true });
    // startAutomation reemplaza la regla existente. No pisar una que se activó a mano.
    if (getAutomations().some((x) => x.mediaId === p.mediaId && x.status === 'running')) {
      throw err('Ya hay un envío activo para esta publicación. Revísalo en Comentarios y DMs.');
    }
    startAutomation({
      igUserId: me.user_id, ownUsername: me.username, mediaId: p.mediaId, ...messages,
      keywords: parseKeywords(prefs.keywords), includeMedia: prefs.includeMedia,
      intervalMin: prefs.intervalMin, dryRun, since: Date.parse(p.doneAt),
    });
    a.status = 'started';
  } catch (e) {
    Object.assign(a, { status: 'failed', error: e.message });
  }
  await persist();
}

export async function retryPostAutomation(id) {
  const p = (await load()).find((x) => x.id === id);
  if (!p) throw err('No existe', 404);
  if (p.status !== 'published' || !p.mediaId || p.automation?.status !== 'failed') {
    throw err('Solo puedes reintentar un envío que no se pudo activar al publicar.', 409);
  }
  await activateResponses(p);
  return view(p);
}

async function publishOne(p) {
  if (p.network === 'tiktok') return publishTikTok(p);
  const account = await getMe();
  const igUserId = account.user_id;
  const limit = await getPublishingLimit(igUserId).catch(() => null);
  if (limit?.total && limit.used >= limit.total) {
    Object.assign(p, { status: 'scheduled', step: '', deferred: true, notBefore: Date.now() + LIMIT_WAIT, error: `Meta ya no permite más publicaciones por API hoy (${limit.used}/${limit.total} en 24 h). Se reintenta en 1 h.` });
    return persist();
  }
  Object.assign(p, { status: 'publishing', phase: 'containers', step: 'Enviando a Meta', startedAt: new Date().toISOString(), attempts: (p.attempts || 0) + 1, error: '' });
  await persist();
  try {
    const params = containerParams(p);
    let containerId;
    if (p.kind === 'carousel') {
      const children = [];
      for (const [i, c] of params.entries()) {
        p.step = `Enviando a Meta ${i + 1} de ${params.length}`;
        const { id } = await createContainer(igUserId, c);
        await waitReady(id, p, `el elemento ${i + 1}`);
        children.push(id);
      }
      ({ id: containerId } = await createContainer(igUserId, carouselParams(p, children)));
      await waitReady(containerId, p, 'el carrusel');
    } else {
      ({ id: containerId } = await createContainer(igUserId, params[0]));
      await waitReady(containerId, p, p.items[0].type === 'video' ? 'el video' : 'la foto');
    }
    Object.assign(p, { phase: 'publish', containerId, step: 'Publicando' });
    await persist();
    const { id } = await publishContainer(igUserId, containerId);
    if (!id) throw err('Instagram no confirmó el identificador de la publicación.');
    const doneAt = new Date().toISOString();
    const published = await getMedia(id).catch(() => ({}));
    clearMediaCache();
    Object.assign(p, {
      status: 'published', phase: '', step: '', mediaId: id, permalink: published.permalink || '',
      thumb: published.thumbnail_url || published.media_url || '', // miniatura de Instagram para el historial (vence en unos días)
      doneAt: Number.isFinite(Date.parse(published.timestamp)) ? new Date(published.timestamp).toISOString() : doneAt,
    });
  } catch (e) {
    const message = explain(e);
    if (p.phase === 'containers' && transient(e) && p.attempts < MAX_ATTEMPTS) {
      Object.assign(p, { status: 'scheduled', phase: '', step: '', notBefore: Date.now() + RETRY_MS, error: `${message} (intento ${p.attempts} de ${MAX_ATTEMPTS}; se reintenta en 15 min)` });
    } else {
      const unsure = p.phase === 'publish' ? ' Revisa en Instagram si salió antes de reintentar.' : '';
      Object.assign(p, { status: 'failed', phase: '', step: '', error: `${message}${unsure}`, doneAt: new Date().toISOString() });
    }
    return persist();
  }
  if (p.automation) await activateResponses(p, account);
  else await persist();
  await dropFiles(p);
}

// Archivos subidos que ninguna publicación usa (p. ej. se subió y no se programó), después de 24 h.
async function cleanOrphans(posts, now) {
  let names;
  try {
    names = await fs.readdir(mediaDir);
  } catch {
    return;
  }
  const used = new Set(posts.filter((p) => KEEP_FILES.has(p.status)).flatMap((p) => attachments(p).map((i) => i.file)).filter(Boolean));
  for (const name of names) {
    if (used.has(name)) continue;
    const file = path.join(mediaDir, name);
    const st = await fs.stat(file).catch(() => null);
    if (st && now - st.mtimeMs > ORPHAN_MS) await fs.rm(file, { force: true }).catch(() => {});
  }
}

// Una vuelta del programador: publica, de a una, las que ya llegaron a su hora. Si ya hay una vuelta
// en curso (p. ej. «Publicar ahora» mientras corre la de cada 30 s), se espera a que termine y se da otra.
let inflight = null;
let queued = null;
export function tick(now) {
  if (!inflight) {
    inflight = pass(now ?? Date.now()).finally(() => { inflight = null; });
    return inflight;
  }
  queued ||= inflight.catch(() => {}).then(() => {
    queued = null;
    return tick(now);
  });
  return queued;
}

async function pass(now) {
  const posts = await load();
  for (const p of posts) {
    if (p.status !== 'scheduled') continue;
    const at = Date.parse(p.scheduledAt);
    if (at > now || (p.notBefore || 0) > now) continue;
    if (now - at > LATE_LIMIT && !p.attempts && !p.deferred) {
      Object.assign(p, { status: 'missed', error: 'No se publicó a su hora porque el servidor estaba apagado. Reintenta si todavía quieres publicarla.', doneAt: new Date(now).toISOString() });
      await persist();
      continue;
    }
    await publishOne(p);
  }
  await cleanOrphans(posts, now);
}

export function startSnapshotScheduler(read) {
  const capture = snapshotWorker({ posts: load, read, save: persist });
  const run = () => capture().catch((e) => console.error('Capturas de lanzamientos', e.message));
  run();
  return setInterval(run, 60000);
}

export function startPublishScheduler() {
  const run = () => tick().catch((e) => console.error(`Publicar: ${e.message}`));
  run();
  return setInterval(run, 30 * 1000);
}
