// Resubir un reel propio como "reel de prueba" (trial reel): Instagram lo muestra primero solo a quienes
// no te siguen, así tus seguidores no ven el contenido repetido. Reglas para que resubir no te perjudique:
// pocas por día, con espacio entre una y otra, el mismo reel solo cada cierto tiempo y con descripción distinta.
// Registro en data/reposts.json (en modo simulación, solo en memoria).
import { randomBytes, randomUUID } from 'node:crypto';
import { promises as fs, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { dataDir } from './store.js';
import {
  GRADUATIONS, isMock, getMedia, createReelContainer, getContainerStatus, publishContainer, getPublishingLimit, getInsights, clearMediaCache, METRICS, listMedia,
} from './meta.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const num = (v, def) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : def);

export function getRules(env = process.env) {
  return {
    maxPerDay: num(env.REPOST_MAX_PER_DAY, 3),
    minGapHours: num(env.REPOST_MIN_GAP_HOURS, 4),
    cooldownDays: num(env.REPOST_COOLDOWN_DAYS, 14),
    maxPerOriginal: num(env.REPOST_MAX_PER_ORIGINAL, 3),
    minAgeDays: num(env.REPOST_MIN_AGE_DAYS, 7),
  };
}

export { GRADUATIONS };
const MAX_CAPTION = 2200;
const MAX_HASHTAGS = 30;

// Para comparar descripciones: sin mayúsculas, tildes ni espacios de más.
export const normCaption = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const wait = (ms) => {
  if (ms >= 2 * DAY) return `${Math.ceil(ms / DAY)} días`;
  const total = Math.ceil(ms / 60000);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};

const counts = (e) => e.status === 'published' || e.status === 'publishing';

// Límites que valen para cualquier reel (cupo de 24 h y espacio entre resubidas): motivo y cuándo se libera, o null.
export function globalBlock(entries, rules = getRules(), now = Date.now()) {
  const active = entries.filter(counts);
  const last24 = active.filter((e) => now - new Date(e.at).getTime() < DAY);
  if (last24.length >= rules.maxPerDay) {
    const freeAt = Math.min(...last24.map((e) => new Date(e.at).getTime())) + DAY;
    return { freeAt, reason: `Ya resubiste ${last24.length} en las últimas 24 h (máximo ${rules.maxPerDay}). Podrás otra en ${wait(freeAt - now)}.` };
  }
  const lastAt = Math.max(0, ...active.map((e) => new Date(e.at).getTime()));
  if (now - lastAt < rules.minGapHours * HOUR) {
    const freeAt = lastAt + rules.minGapHours * HOUR;
    return { freeAt, reason: `Deja al menos ${rules.minGapHours} h entre resubidas. Podrás otra en ${wait(freeAt - now)}.` };
  }
  return null;
}

// Motivo para no resubir (vacío = se puede). `entries` es el registro de resubidas.
export function checkRules(original, caption, entries, rules = getRules(), now = Date.now()) {
  if (original.media_type !== 'VIDEO') return 'Solo se pueden resubir reels (videos).';
  if (entries.some((e) => e.id && e.id === original.id)) return 'Esta publicación ya es una resubida: elige el reel original.';
  const age = now - new Date(original.timestamp).getTime();
  if (age < rules.minAgeDays * DAY) {
    return `El reel tiene menos de ${rules.minAgeDays} días: deja que termine su recorrido antes de resubirlo (faltan ${wait(rules.minAgeDays * DAY - age)}).`;
  }
  const block = globalBlock(entries, rules, now);
  if (block) return block.reason;
  const active = entries.filter(counts);
  const same = active.filter((e) => e.originalId === original.id);
  if (same.length >= rules.maxPerOriginal) return `Este reel ya se resubió ${same.length} veces (máximo ${rules.maxPerOriginal}). Prueba con otro.`;
  const lastSame = Math.max(0, ...same.map((e) => new Date(e.at).getTime()));
  if (now - lastSame < rules.cooldownDays * DAY) {
    return `Este reel se resubió hace poco. Espera ${rules.cooldownDays} días entre resubidas del mismo reel (faltan ${wait(lastSame + rules.cooldownDays * DAY - now)}).`;
  }
  const text = String(caption || '');
  if (text.length > MAX_CAPTION) return `La descripción tiene más de ${MAX_CAPTION} caracteres.`;
  if ((text.match(/#[^\s#]+/g) || []).length > MAX_HASHTAGS) return `Instagram permite hasta ${MAX_HASHTAGS} hashtags.`;
  const norm = normCaption(text);
  if (norm === normCaption(original.caption)) return 'Cambia la descripción: si es igual a la original, Instagram puede tomarlo como contenido repetido. Prueba otro gancho en la primera línea.';
  if (same.some((e) => normCaption(e.caption) === norm)) return 'Esa descripción ya se usó en otra resubida de este reel. Cámbiala.';
  return '';
}

// ---------- Registro ----------
const file = path.join(dataDir, 'reposts.json');
let cache = null;

async function load() {
  if (cache) return cache;
  if (isMock()) return (cache = []);
  try {
    cache = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(cache)) cache = [];
  } catch {
    cache = [];
  }
  return cache;
}

let queue = Promise.resolve();
function persist() {
  if (isMock()) return Promise.resolve();
  const write = async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(cache, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  queue = queue.then(write, write);
  return queue;
}

async function update(key, changes) {
  const entries = await load();
  const e = entries.find((x) => x.key === key);
  if (e) Object.assign(e, changes);
  await persist();
}

export async function getReposts() {
  return [...(await load())];
}

// ---------- Video público temporal (respaldo si Meta no acepta el enlace original) ----------
// Solo con PUBLIC_URL (p. ej. la URL de Railway): el servidor descarga el video y lo ofrece en una
// dirección imposible de adivinar mientras Meta lo descarga; después se borra.
const videoDir = path.join(dataDir, 'tmp-videos');
const publicVideos = new Map(); // nombre → ruta
const MAX_VIDEO_BYTES = 300 * 1024 * 1024;

export const publicVideoPath = (name) => (/^[a-f0-9]{32}\.mp4$/.test(name) ? publicVideos.get(name) || null : null);

async function hostVideo(url) {
  const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  if (!base) return null;
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`No se pudo descargar el video original (HTTP ${res.status})`);
  if (Number(res.headers.get('content-length')) > MAX_VIDEO_BYTES) throw new Error('El video pesa más de 300 MB');
  await fs.mkdir(videoDir, { recursive: true });
  const name = `${randomBytes(16).toString('hex')}.mp4`;
  const target = path.join(videoDir, name);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(target));
  publicVideos.set(name, target);
  return { name, url: `${base}/repost-video/${name}` };
}

async function dropVideo(hosted) {
  if (!hosted) return;
  publicVideos.delete(hosted.name);
  await fs.rm(path.join(videoDir, hosted.name), { force: true });
}

// ---------- Publicación ----------
let current = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const getCurrent = () => current;

function explain(e) {
  if (e.code === 10 || e.code === 200 || /permission/i.test(e.message || '')) {
    return `${e.message}. Falta el permiso de publicar contenido (instagram_business_content_publish o instagram_content_publish): vuelve a generar el token con ese permiso.`;
  }
  return e.message;
}

// Espera a que Meta termine de procesar el video. Devuelve '' si quedó listo o el motivo del fallo.
async function waitForContainer(containerId, step) {
  const pause = isMock() ? 500 : 5000;
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    const s = await getContainerStatus(containerId);
    if (s.status_code === 'FINISHED') return '';
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') return s.status || s.status_code;
    current.step = step;
    await sleep(pause);
  }
  return 'Meta tardó más de 10 minutos en procesar el video';
}

// Valida y, si no es Modo prueba, empieza a publicar en segundo plano.
export async function startRepost({ igUserId, originalId, caption, graduation = 'MANUAL', thumbOffsetSec, dryRun = true }) {
  if (current?.status === 'running') throw Object.assign(new Error('Ya hay una resubida en curso'), { status: 409 });
  if (!GRADUATIONS.includes(graduation)) throw Object.assign(new Error('Opción de reel de prueba no válida'), { status: 400 });
  const thumbOffsetMs = thumbOffsetSec === '' || thumbOffsetSec == null ? undefined : Math.round(Number(thumbOffsetSec) * 1000);
  if (thumbOffsetMs !== undefined && !(thumbOffsetMs >= 0 && thumbOffsetMs <= 15 * 60 * 1000)) {
    throw Object.assign(new Error('El segundo de la portada no es válido'), { status: 400 });
  }
  const original = await getMedia(String(originalId));
  const entries = await load();
  const reason = checkRules(original, caption, entries);
  if (reason) throw Object.assign(new Error(reason), { status: 400 });
  if (!original.media_url) {
    throw Object.assign(new Error('Meta no entrega el video de este reel (pasa cuando tiene música con derechos o fue marcado). Resúbelo desde la app de Instagram.'), { status: 400 });
  }
  const limit = await getPublishingLimit(igUserId).catch(() => null);
  if (limit?.total && limit.used >= limit.total) {
    throw Object.assign(new Error(`Meta ya no permite más publicaciones por API hoy (${limit.used}/${limit.total} en 24 h)`), { status: 429 });
  }
  const preview = { originalId: original.id, originalPermalink: original.permalink, caption, graduation, thumbOffsetSec: thumbOffsetMs === undefined ? null : thumbOffsetMs / 1000 };
  if (dryRun) return { dryRun: true, ok: true, preview, limit };

  const entry = {
    key: randomUUID(),
    originalId: original.id,
    originalPermalink: original.permalink || '',
    originalCaption: String(original.caption || '').slice(0, 300),
    caption,
    graduation,
    thumbOffsetMs,
    status: 'publishing',
    at: new Date().toISOString(),
  };
  entries.push(entry); // se reserva antes de publicar: cuenta para los límites
  await persist();
  current = { status: 'running', step: 'Enviando el video a Meta', originalId: original.id, startedAt: entry.at, key: entry.key };
  run(igUserId, entry, original).catch(() => {});
  return { ...current };
}

async function run(igUserId, entry, original) {
  let hosted = null;
  try {
    let container = await createReelContainer(igUserId, { videoUrl: original.media_url, caption: entry.caption, thumbOffsetMs: entry.thumbOffsetMs, graduation: entry.graduation });
    let failure = await waitForContainer(container.id, 'Meta está procesando el video');
    if (failure) {
      // Meta no pudo descargar el enlace original: se vuelve a intentar con una copia servida por este servidor.
      hosted = await hostVideo(original.media_url);
      if (!hosted) throw new Error(`Meta no pudo procesar el video (${failure}). Define PUBLIC_URL para que el servidor lo ofrezca él mismo.`);
      current.step = 'Reintentando con una copia del video';
      container = await createReelContainer(igUserId, { videoUrl: hosted.url, caption: entry.caption, thumbOffsetMs: entry.thumbOffsetMs, graduation: entry.graduation });
      failure = await waitForContainer(container.id, 'Meta está procesando la copia del video');
      if (failure) throw new Error(`Meta no pudo procesar el video: ${failure}`);
    }
    current.step = 'Publicando';
    const { id } = await publishContainer(igUserId, container.id);
    const published = await getMedia(id).catch(() => ({}));
    clearMediaCache();
    const done = { status: 'published', id, permalink: published.permalink || '', publishedAt: new Date().toISOString() };
    await update(entry.key, done);
    current = { ...current, ...done, status: 'finished', step: 'Publicado como reel de prueba' };
  } catch (e) {
    const error = explain(e);
    await update(entry.key, { status: 'failed', error });
    current = { ...current, status: 'error', step: 'Falló', error };
  } finally {
    await dropVideo(hosted).catch(() => {});
  }
}

// ---------- Métricas: cuánto suman las resubidas ----------
const insightsCache = new Map();
const pendingInsights = new Map();
const INSIGHTS_TTL = 10 * 60 * 1000;

export function insightsOf(mediaId, fresh = false) {
  if (!pendingInsights.has(mediaId)) {
    pendingInsights.set(mediaId, readInsights(mediaId, fresh).finally(() => pendingInsights.delete(mediaId)));
  }
  return pendingInsights.get(mediaId);
}

async function readInsights(mediaId, fresh) {
  const hit = insightsCache.get(mediaId);
  if (!fresh && hit && Date.now() - hit.at < INSIGHTS_TTL) return hit.value;
  let value;
  try {
    value = { metrics: await getInsights(mediaId) };
  } catch (e) {
    value = { error: e.message };
  }
  if (insightsCache.size >= 500) insightsCache.delete(insightsCache.keys().next().value);
  insightsCache.set(mediaId, { at: Date.now(), value });
  return value;
}

const sum = (list) => Object.fromEntries(METRICS.map((m) => [m, list.reduce((t, x) => t + (Number(x?.[m]) || 0), 0)]));

// Por cada reel resubido: sus métricas, las de cada resubida y lo que sumaron las resubidas en total.
export async function getRepostMetrics() {
  const groups = new Map();
  for (const e of await load()) {
    if (e.status !== 'published' || !e.id) continue;
    if (!groups.has(e.originalId)) groups.set(e.originalId, { originalId: e.originalId, permalink: e.originalPermalink, caption: e.originalCaption, reposts: [] });
    groups.get(e.originalId).reposts.push(e);
  }
  const out = [];
  for (const g of groups.values()) {
    const original = await insightsOf(g.originalId);
    const reposts = [];
    for (const r of g.reposts) {
      reposts.push({ id: r.id, permalink: r.permalink, at: r.publishedAt || r.at, caption: r.caption, graduation: r.graduation, ...(await insightsOf(r.id)) });
    }
    out.push({ ...g, original, reposts, gained: sum(reposts.map((r) => r.metrics)) });
  }
  return { metrics: METRICS, groups: out, total: sum(out.map((g) => g.gained)) };
}

// ---------- Métricas de cada publicación (pantalla «Publicaciones») ----------
// Las últimas 50 publicaciones con sus métricas; `repost` marca las que salieron de una resubida.
export async function getPostMetrics({ fresh = false } = {}) {
  const [media, entries] = await Promise.all([listMedia(2), load()]);
  const reposts = new Set(entries.filter((e) => e.id).map((e) => e.id));
  const posts = new Array(media.length);
  let next = 0;
  const worker = async () => {
    while (next < media.length) {
      const i = next++;
      const m = media[i];
      posts[i] = {
        id: m.id,
        caption: m.caption || '',
        type: m.media_product_type === 'REELS' || m.media_type === 'VIDEO' ? 'reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'carousel' : 'photo',
        permalink: m.permalink,
        timestamp: m.timestamp,
        thumbnail: m.thumbnail_url || m.media_url || null,
        repost: reposts.has(m.id),
        ...(await insightsOf(m.id, fresh)),
      };
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return { metrics: METRICS, posts };
}
