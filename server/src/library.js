// Biblioteca de la cuenta. Los originales nunca se sirven desde /publish-media.
import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { dataDir } from './store.js';
import { isMock } from './meta.js';
import { recordStore } from './recordStore.js';
import { insightsOf } from './reposts.js';
import { sourceCounts } from './fans.js';
import { sniffAudio } from './gateFiles.js';
import { MAX_VIDEO_BYTES, saveUpload, sniff, releasePosts } from './publish.js';

export const PART = 4 * 1024 * 1024;
const dir = path.resolve(dataDir, isMock() ? 'library.mock' : 'library');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hex = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const catalog = recordStore('library', (v) => v, { cacheReads: true });
const filePath = (asset) => path.join(dir, asset.hash);
const ref = (rows, id, type) => rows.find((r) => r.id === id && r.type === type) || fail('Este elemento ya no existe en la biblioteca.', 404);
const clean = (v, max) => {
  if (v == null) return '';
  if (typeof v !== 'string' || v.length > max) fail('Revisa los campos y su longitud.');
  return v.trim();
};
const validLink = (v) => {
  const url = clean(v, 2000);
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') fail('Usa enlaces https válidos.');
  return url;
};

// Serializa la comprobación de referencias con cada cambio, incluidas las escrituras en disco.
let queue = Promise.resolve();
function write(fn) {
  const pending = queue.then(fn);
  queue = pending.catch(() => {});
  return pending;
}

function format(head) {
  if (/^ftyp(heic|heix|mif1|avif)/.test(head.toString('ascii', 4, 12))) fail('Convierte la foto a JPG o PNG antes de guardarla.', 415);
  const type = sniff(head);
  if (type.ext === 'jpg') return 'image/jpeg';
  if (type.ext === 'mp4') return 'video/mp4';
  if (type.ext === 'mov') return 'video/quicktime';
  if (head.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png';
  if (head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (/^GIF8[79]a/.test(head.toString('ascii', 0, 6))) return 'image/gif';
  const audio = { wav: 'wav', flac: 'flac', mp3: 'mpeg', aiff: 'aiff', ogg: 'ogg' }[sniffAudio(head)];
  if (audio) return 'audio/' + audio;
  fail('Formato no compatible. Usa JPG, PNG, WebP, GIF, MP4, MOV, WAV, MP3, FLAC, AIFF u OGG.', 415);
}

async function cleanPartials() {
  const now = Date.now();
  for (const name of await fs.readdir(dir)) {
    if (!/^[0-9a-f]{64}\.(json|part)$/.test(name)) continue;
    const file = path.join(dir, name);
    if ((await fs.stat(file)).mtimeMs < now - 7 * 86400000) await fs.rm(file, { force: true });
  }
}

// La identidad depende del contenido, incluso si el músico renombra el archivo.
export function beginUpload(input) {
  return write(async () => {
    const { size, hashes } = input || {};
    const name = clean(input?.name, 255);
    if (!name || !Number.isSafeInteger(size) || size < 1 || size > MAX_VIDEO_BYTES) fail('El archivo debe pesar entre 1 byte y 300 MB.');
    if (!Array.isArray(hashes) || hashes.length !== Math.ceil(size / PART) || !hashes.every(hex)) fail('No se pudo identificar el archivo.');
    const hash = digest(JSON.stringify([size, hashes]));
    const asset = (await catalog.list()).find((r) => r.type === 'asset' && r.hash === hash);
    if (asset) return { asset, reused: true };
    const thumbnail = clean(input.thumbnail, 24000);
    if (thumbnail && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(thumbnail)) fail('Miniatura no válida.');
    await fs.mkdir(dir, { recursive: true });
    await cleanPartials();
    const base = path.join(dir, hash);
    const file = await fs.open(base + '.part', 'a+');
    let offset;
    try {
      const stat = await file.stat();
      offset = stat.size === size ? size : Math.floor(stat.size / PART) * PART;
      if (offset !== stat.size) await file.truncate(offset);
      await file.utimes(new Date(), new Date());
    } finally { await file.close(); }
    const duration = Number.isFinite(input.duration) && input.duration > 0 ? input.duration : undefined;
    await fs.writeFile(base + '.json', JSON.stringify({ name, size, hashes, thumbnail, duration }));
    return { hash, offset };
  });
}

export function uploadPart(hash, offset, bytes) {
  return write(async () => {
    if (!hex(hash)) fail('Identificador no válido.');
    const base = path.join(dir, hash);
    let manifest;
    try { manifest = await fs.readFile(base + '.json', 'utf8'); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;
      // Si se perdió la respuesta al último fragmento, devolver el mismo original.
      const existing = (await catalog.list()).find((r) => r.type === 'asset' && r.hash === hash);
      if (existing) return { asset: existing, reused: true };
      fail('Vuelve a seleccionar el archivo para iniciar la carga.', 409);
    }
    const { name, size, hashes, thumbnail, duration } = JSON.parse(manifest);
    const partial = base + '.part';
    if (offset !== (await fs.stat(partial)).size) fail('La carga cambió. Reanúdala desde la biblioteca.', 409);
    if (offset < size) {
      if (!Buffer.isBuffer(bytes) || bytes.length !== Math.min(PART, size - offset) || digest(bytes) !== hashes[offset / PART]) fail('El fragmento está incompleto. Reanuda la carga.');
      if (!offset) format(bytes);
      await fs.appendFile(partial, bytes);
      offset += bytes.length;
    }
    if (offset < size) return { offset };
    const handle = await fs.open(partial, 'r');
    const head = Buffer.alloc(16);
    try { await handle.read(head, 0, 16, 0); } finally { await handle.close(); }
    const mime = format(head);
    await fs.rename(partial, base);
    let asset;
    try { asset = await catalog.save({ type: 'asset', name, hash, size, mime, thumbnail, duration }); }
    catch (e) { await fs.rename(base, partial); throw e; }
    await fs.rm(base + '.json', { force: true });
    return { asset };
  });
}

export async function releaseDates() {
  return (await catalog.list()).filter((r) => r.type === 'campaign')
    .map(({ id, name, date }) => ({ id, name, date }));
}

function releaseRoom(room, rows) {
  if (!room || typeof room !== 'object' || Array.isArray(room)) fail('Revisa la sala de lanzamiento.');
  const list = (values, max) => {
    if (!Array.isArray(values) || values.length > max) fail('Se permiten hasta ' + max + ' elementos.');
    return values;
  };
  const key = (value) => {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) fail('Referencia no válida.');
    return value;
  };
  const unique = (values) => {
    if (new Set(values).size !== values.length) fail('Hay elementos repetidos.');
    return values;
  };
  const tasks = list(room.tasks, 100).map((task) => {
    const title = clean(task?.title, 160);
    if (!title || typeof task.done !== 'boolean') fail('Revisa la tarea.');
    return { title, done: task.done };
  });
  const assets = unique(list(room.assets ?? [], 150).map(key));
  for (const id of assets) ref(rows, id, 'asset');
  const contacts = list(room.contacts ?? [], 300).map((person) => ({
    id: key(person?.id), sent: person.sent === true,
  }));
  unique(contacts.map((p) => p.id));
  const budget = room.budget ?? null;
  const currency = room.currency ?? 'USD';
  if (budget !== null && (!Number.isFinite(budget) || budget < 0 || budget > 1e10)) fail('Revisa el presupuesto.');
  if (!['CLP', 'USD', 'EUR'].includes(currency)) fail('Revisa la moneda.');
  return { tasks, assets, contacts, budget, currency, gateId: room.gateId ? key(room.gateId) : '', notes: clean(room.notes, 5000) };
}

function campaign(v, rows) {
  const name = clean(v.name, 120), date = clean(v.date, 10);
  if (!name) fail('Escribe el nombre del lanzamiento.');
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) fail('Revisa la fecha del lanzamiento.');
  const links = v.links ?? [];
  if (!Array.isArray(links) || links.length > 10) fail('Usa hasta diez enlaces.');
  if (!links.length && [v.caption, v.message, v.reply].some((text) => typeof text === 'string' && text.includes('{enlace}'))) fail('Agrega un enlace para usar {enlace} en la plantilla.');
  return { type: 'campaign', name, date, ...(v.room !== undefined && { room: releaseRoom(v.room, rows) }), links: links.map(validLink), caption: clean(v.caption, 2200),
    keywords: clean(v.keywords, 500), message: clean(v.message, 1000), reply: clean(v.reply, 300) };
}

function draftRecord(v, rows) {
  const { draft, files, network } = v;
  const ig = network === 'instagram';
  if (!draft || !(ig ? ['image', 'story', 'carousel', 'reel'].includes(draft.kind) : network === 'tiktok' && draft.kind === 'TikTok')) fail('Destino del borrador no válido.');
  if (!Array.isArray(files) || files.length > (ig ? 20 : 1) || typeof draft.caption !== 'string' || JSON.stringify(draft).length > 160000) fail('Revisa los datos del borrador.');
  if (draft.graduation && !['MANUAL', 'SS_PERFORMANCE'].includes(draft.graduation)) fail('Audiencia no válida.');
  if (draft.batchId) {
    if (draft.kind !== 'reel' || typeof draft.batchId !== 'string' || draft.batchId.length > 64 || files.length !== 1 || !files[0]?.assetId ||
        !draft.rule?.prefs || !Array.isArray(draft.rule.prefs.templates) || !Array.isArray(draft.rule.prefs.commentReplies) ||
        !Array.isArray(draft.rule.prefs.publicReplies)) fail('Configuración del lote no válida.');
  }
  if (draft.frame && !['4:5', '1:1', '1,91:1'].includes(draft.frame)) fail('Marco no válido.');
  if (draft.campaignId) ref(rows, draft.campaignId, 'campaign');
  const refs = files.map((it) => {
    if (ig && it?.url && ['image', 'video'].includes(it.type)) return { url: validLink(it.url), name: clean(it.name, 2000), type: it.type };
    const asset = ref(rows, it?.assetId, 'asset');
    if (asset.mime.startsWith('audio/')) fail('Los audios se guardan en la sala. Usa una foto o un video para publicar.');
    if (!ig && !asset.mime.startsWith('video/')) fail('TikTok requiere un video.');
    return { assetId: asset.id };
  });
  if (draft.cover && !ref(rows, draft.cover.assetId, 'asset').mime.startsWith('image/')) fail('La portada debe ser una foto.');
  const safe = draft.rule ? { ...draft, rule: { ...draft.rule, dryRun: true } } : draft;
  return { type: 'draft', network, files: refs, draft: safe };
}

export function saveRecord(v, id) {
  return write(async () => {
    const rows = await catalog.list();
    if (!['campaign', 'draft'].includes(v?.type)) fail('Tipo no válido.');
    if (id) ref(rows, id, v.type);
    const fields = v.type === 'campaign' ? campaign(v, rows) : draftRecord(v, rows);
    return catalog.save({ ...fields, version: v.version }, id);
  });
}

export function removeRecord(id, version) {
  return write(async () => {
    const rows = await catalog.list();
    const record = rows.find((r) => r.id === id);
    if (!record) fail('Ya se eliminó.', 404);
    if (rows.some((r) => r.room?.assets.includes(id))) fail('Desvincula el archivo de la sala de lanzamiento antes de eliminarlo.', 409);
    const used = rows.filter((r) => r.type === 'draft' && (r.draft.campaignId === id || r.draft.cover?.assetId === id || r.files.some((it) => it.assetId === id)));
    if (used.length) fail('Se usa en ' + used.length + ' borrador(es). Cambia esos borradores antes de eliminarlo.', 409);
    await catalog.remove(id, version);
    if (record.type === 'asset') await fs.rm(filePath(record), { force: true });
    return { ok: true };
  });
}

export async function campaignSnapshot(id) {
  if (!id) return undefined;
  const { name, date } = ref(await catalog.list(), id, 'campaign');
  return { id, name, date };
}

export async function batchDraft(id, version) {
  const rows = await catalog.list();
  const entry = ref(rows, id, 'draft');
  if (entry.version !== version) fail('El borrador cambió. Vuelve a abrir el lote.', 409);
  const { draft, files } = entry;
  if (draft.kind !== 'reel' || !draft.batchId || files.length !== 1 || files[0].url) fail('Revisa el tipo de borrador del lote.');
  const asset = ref(rows, files[0].assetId, 'asset');
  if (!asset.mime.startsWith('video/') || (await fs.stat(filePath(asset))).size !== asset.size) fail('Revisa el archivo original del reel.');
  return { draft, asset };
}

export async function prepareVideo(id) {
  const asset = ref(await catalog.list(), id, 'asset');
  if (!asset.mime.startsWith('video/')) fail('Elige un video de la biblioteca.');
  return saveUpload(createReadStream(filePath(asset)));
}

// La lista solo necesita nombre, fecha, portada y avance. Los originales se cargan a demanda.
export function releaseRecords(rows, id) {
  const assets = new Map(rows.filter((r) => r.type === 'asset').map((a) => [a.id, a]));
  if (!id) {
    return rows.filter((r) => r.type === 'campaign').map(({ id, name, date, room }) => {
      const cover = room?.assets.map((key) => assets.get(key)).find((a) => a?.mime.startsWith('image/'));
      return { type: 'campaign', id, name, date, thumbnail: cover?.thumbnail,
        room: room && { tasks: room.tasks.map(({ done }) => ({ done })) } };
    }).reverse();
  }
  const campaign = ref(rows, id, 'campaign');
  const linked = new Set(campaign.room?.assets);
  const drafts = rows.filter((r) => r.type === 'draft' && r.draft.campaignId === id)
    .map(({ id, type, network, draft: { campaignId, caption, kind, graduation } }) => ({ id, type, network, draft: { campaignId, caption, kind, graduation } }));
  return [campaign, ...drafts.reverse(), ...Array.from(assets.values(), ({ id, type, name, size, mime, thumbnail }) =>
    ({ id, type, name, size, mime, thumbnail: linked.has(id) ? thumbnail : undefined }))];
}

export function mountLibrary(app, wrap) {
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.get('/', wrap(async (req, res) => res.json({ records: (await catalog.list()).reverse() })));
  router.get('/releases', wrap(async (req, res) => res.json({ records: releaseRecords(await catalog.list()) })));
  router.get('/:id/room', wrap(async (req, res) => res.json({ records: releaseRecords(await catalog.list(), req.params.id) })));
  router.get('/campaigns', wrap(async (req, res) => {
    const rows = await catalog.list();
    res.json({ records: rows.filter((r) => r.type === 'campaign').map(({ room, ...template }) => template).reverse(),
      hasAudio: rows.some((r) => r.mime?.startsWith('audio/')) });
  }));
  router.post('/uploads', wrap(async (req, res) => res.json(await beginUpload(req.body))));
  router.post('/uploads/:hash/:offset', express.raw({ type: 'application/octet-stream', limit: PART }),
    wrap(async (req, res) => res.json(await uploadPart(req.params.hash, Number(req.params.offset), req.body))));
  router.get('/:id/posts', wrap(async (req, res) => {
    const release = ref(await catalog.list(), req.params.id, 'campaign');
    const posts = await releasePosts(release.id);
    const ig = posts.filter((p) => p.status === 'published' && p.network === 'instagram' && p.mediaId);
    const counts = await sourceCounts(release.room?.gateId, new Set(ig.map((p) => p.mediaId)));
    for (const post of ig) post.attribution = counts.get(post.mediaId);
    // Pedir solo las métricas del lanzamiento, con la misma caché que Publicaciones.
    if (req.query.metrics === '1') {
      const pending = ig.filter((p) => p.kind !== 'story');
      const worker = async () => {
        while (pending.length) {
          const p = pending.shift();
          const result = await insightsOf(p.mediaId);
          p.metrics = result.metrics;
          p.metricsError = result.error;
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
    }
    res.json({ posts });
  }));
  router.get('/:id/file', wrap(async (req, res) => {
    const asset = ref(await catalog.list(), req.params.id, 'asset');
    res.set({ 'Content-Type': asset.mime, 'Content-Disposition': 'attachment' });
    res.sendFile(filePath(asset), (e) => { if (e && !res.headersSent) res.sendStatus(404); });
  }));
  router.post('/:id/prepare', wrap(async (req, res) => res.json(await prepareVideo(req.params.id))));
  router.post('/', wrap(async (req, res) => res.json(await saveRecord(req.body))));
  router.put('/:id', wrap(async (req, res) => res.json(await saveRecord(req.body, req.params.id))));
  router.delete('/:id', wrap(async (req, res) => res.json(await removeRecord(req.params.id, req.body?.version))));
  app.use('/api/library', router);
}
