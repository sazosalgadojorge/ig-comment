// Pestaña «Publicar»: validación, horas en Santiago, subida de archivos, programador y reinicios.
// Todo en simulación (MOCK_META=1) y en una carpeta temporal; además `fetch` queda bloqueado,
// así que si algo intentara llamar a Meta la prueba fallaría.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, utimes, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'igc-publish-'));
process.env.MOCK_META = '1';
process.env.MOCK_PROCESSING_MS = '0';
process.env.PUBLIC_URL = 'https://flash.example.test/';
process.env.REPOST_TZ = 'America/Santiago';
globalThis.fetch = async (url) => {
  throw new Error(`Llamada de red no permitida en las pruebas: ${url}`);
};

const pub = await import('../src/publish.js');
const { dataDir } = await import('../src/store.js');
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(200)]);
const MOV = Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from('ftypqt  '), Buffer.alloc(200)]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const upload = (buf) => pub.saveUpload(Readable.from([buf]));
const storeFile = () => join(dataDir, 'publish.mock.json');
const readStore = async () => JSON.parse(await readFile(storeFile(), 'utf8'));
const statusOf = async (id) => [...(await pub.listPosts()).scheduled, ...(await pub.listPosts()).history].find((p) => p.id === id);

before(async () => {
  await mkdir(dataDir, { recursive: true });
});

test('hora local de Santiago a UTC, en verano y en invierno', () => {
  assert.equal(new Date(pub.zonedToUtc('2026-12-21T19:00', 'America/Santiago')).toISOString(), '2026-12-21T22:00:00.000Z'); // UTC-3
  assert.equal(new Date(pub.zonedToUtc('2026-07-01T10:30', 'America/Santiago')).toISOString(), '2026-07-01T14:30:00.000Z'); // UTC-4
  assert.ok(Number.isNaN(pub.zonedToUtc('mañana', 'America/Santiago')));
});

test('tipo de archivo según sus bytes, no según el nombre', () => {
  assert.deepEqual(pub.sniff(JPG.subarray(0, 16)), { type: 'image', ext: 'jpg' });
  assert.deepEqual(pub.sniff(MP4.subarray(0, 16)), { type: 'video', ext: 'mp4' });
  assert.deepEqual(pub.sniff(MOV.subarray(0, 16)), { type: 'video', ext: 'mov' });
  assert.match(pub.sniff(PNG).error, /JPG/);
  assert.match(pub.sniff(Buffer.from('hola mundo, no soy video')).error, /Formato/);
});

test('subir: guarda con nombre aleatorio, rechaza PNG, vacíos y archivos demasiado grandes', async () => {
  const img = await upload(JPG);
  assert.match(img.file, /^[a-f0-9]{32}\.jpg$/);
  assert.equal(img.type, 'image');
  assert.ok((await readdir(join(dataDir, 'publish-media'))).includes(img.file));
  await assert.rejects(upload(PNG), { status: 415, message: /JPG/ });
  await assert.rejects(upload(Buffer.alloc(0)), /vacío/);
  await assert.rejects(pub.saveUpload(Readable.from([MP4]), { maxBytes: 100 }), { status: 413 });
  // Lo rechazado no deja restos.
  const left = await readdir(join(dataDir, 'publish-media'));
  assert.ok(left.every((n) => /^[a-f0-9]{32}\.(jpg|mp4|mov)$/.test(n)));
  assert.equal(pub.mediaFilePath('../publish.mock.json'), null);
  assert.equal(pub.mediaFilePath('x.jpg'), null);
});

test('validación: cada tipo con lo suyo', async () => {
  const now = Date.parse('2026-12-20T20:00:00Z');
  const img = await upload(JPG);
  const vid = await upload(MP4);
  const v = (input) => pub.validatePost(input, { now });
  await assert.rejects(v({ kind: 'nada', items: [{ file: img.file }] }), /Elige qué/);
  await assert.rejects(v({ kind: 'reel', items: [] }), /Agrega/);
  await assert.rejects(v({ kind: 'reel', items: [{ file: img.file }] }), /un solo video/);
  await assert.rejects(v({ kind: 'image', items: [{ file: vid.file }] }), /imagen JPG/);
  await assert.rejects(v({ kind: 'carousel', items: [{ file: img.file }] }), /al menos 2/);
  await assert.rejects(v({ kind: 'carousel', items: Array(11).fill({ file: img.file }) }), /máximo 10/);
  await assert.rejects(v({ kind: 'story', items: [{ file: img.file }], caption: 'hola' }), /no llevan texto/);
  await assert.rejects(v({ kind: 'image', items: [{ url: 'http://x.com/a.jpg', type: 'image' }] }), /https/);
  await assert.rejects(v({ kind: 'image', items: [{ url: 'https://x.com/a.jpg' }] }), /foto o video/);
  await assert.rejects(v({ kind: 'image', items: [{ file: 'ffffffffffffffffffffffffffffffff.jpg' }] }), /ya no está/);
  await assert.rejects(v({ kind: 'image', items: [{ file: img.file }], caption: 'x'.repeat(2201) }), /2201 caracteres/);
  await assert.rejects(v({ kind: 'image', items: [{ file: img.file }], caption: Array(31).fill('#tag').join(' ') }), /30 hashtags/);
  await assert.rejects(v({ kind: 'image', items: [{ file: img.file }], when: 'later', scheduledLocal: '2026-12-20T16:00' }), /ya pasó/);
  await assert.rejects(v({ kind: 'image', items: [{ file: img.file }], when: 'later', scheduledLocal: '' }), /día y la hora/);
  await assert.rejects(v({ kind: 'image', items: [{ file: img.file }], when: 'later', scheduledLocal: '2027-06-01T10:00' }), /60 días/);

  const ok = await v({ kind: 'reel', items: [{ file: vid.file }], caption: 'Nuevo remix 🎧 #edm', when: 'later', scheduledLocal: '2026-12-21T19:00', thumbOffsetSec: '2.5' });
  assert.equal(ok.post.scheduledAt, '2026-12-21T22:00:00.000Z');
  assert.equal(ok.post.shareToFeed, true);
  assert.equal(ok.post.thumbOffsetMs, 2500);
  const mixed = await v({ kind: 'carousel', items: [{ file: img.file }, { file: vid.file }, { url: 'https://x.com/b.jpg', type: 'image' }] });
  assert.deepEqual(mixed.post.items.map((i) => i.type), ['image', 'video', 'image']);
  assert.equal(mixed.post.now, true);
});

test('sin PUBLIC_URL no se aceptan archivos subidos (Meta no podría descargarlos), pero sí enlaces', async () => {
  const img = await upload(JPG);
  const saved = process.env.PUBLIC_URL;
  process.env.PUBLIC_URL = '';
  try {
    await assert.rejects(pub.validatePost({ kind: 'image', items: [{ file: img.file }] }), /PUBLIC_URL/);
    await pub.validatePost({ kind: 'image', items: [{ url: 'https://x.com/a.jpg', type: 'image' }] });
  } finally {
    process.env.PUBLIC_URL = saved;
  }
});

test('parámetros para Meta según el tipo', () => {
  const base = 'https://flash.example.test/publish-media/';
  const f = 'a'.repeat(32);
  assert.deepEqual(pub.containerParams({ kind: 'reel', items: [{ type: 'video', file: `${f}.mp4` }], caption: 'Hola', shareToFeed: false, thumbOffsetMs: 1000 }), [
    { media_type: 'REELS', video_url: `${base}${f}.mp4`, caption: 'Hola', share_to_feed: false, thumb_offset: 1000 },
  ]);
  assert.deepEqual(pub.containerParams({ kind: 'image', items: [{ type: 'image', url: 'https://x.com/a.jpg' }], caption: 'Hola' }), [{ image_url: 'https://x.com/a.jpg', caption: 'Hola' }]);
  assert.deepEqual(pub.containerParams({ kind: 'story', items: [{ type: 'video', url: 'https://x.com/a.mp4' }], caption: '' }), [{ media_type: 'STORIES', video_url: 'https://x.com/a.mp4' }]);
  assert.deepEqual(pub.containerParams({ kind: 'carousel', items: [{ type: 'image', url: 'https://x.com/a.jpg' }, { type: 'video', url: 'https://x.com/b.mp4' }] }), [
    { image_url: 'https://x.com/a.jpg', is_carousel_item: true },
    { media_type: 'VIDEO', video_url: 'https://x.com/b.mp4', is_carousel_item: true },
  ]);
});

test('Modo «Revisar» no guarda nada', async () => {
  const img = await upload(JPG);
  const before = (await pub.listPosts()).scheduled.length;
  const r = await pub.createPost({ kind: 'image', items: [{ file: img.file }], caption: 'hola' }, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.deepEqual(r.limit, { used: 0, total: 100 });
  assert.equal((await pub.listPosts()).scheduled.length, before);
});

test('programar, cancelar (borra el archivo) y que no se pueda cancelar dos veces', async () => {
  const img = await upload(JPG);
  const later = new Date(Date.now() + 2 * DAY);
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }).format(later).replace(' ', 'T');
  const { post } = await pub.createPost({ kind: 'image', items: [{ file: img.file }], caption: 'Mañana', when: 'later', scheduledLocal: local }, { dryRun: false });
  assert.equal(post.status, 'scheduled');
  assert.ok((await readStore()).some((p) => p.id === post.id), 'queda guardado en disco');
  await pub.tick();
  assert.equal((await statusOf(post.id)).status, 'scheduled', 'todavía no es la hora');
  await assert.rejects(pub.deleteUpload(img.file), { status: 409 });
  const canceled = await pub.cancelPost(post.id);
  assert.equal(canceled.status, 'canceled');
  assert.ok(!(await readdir(join(dataDir, 'publish-media'))).includes(img.file));
  await assert.rejects(pub.cancelPost(post.id), { status: 409 });
  await assert.rejects(pub.cancelPost('no-existe'), { status: 404 });
});

test('publicar ahora: foto, reel, historia y carrusel salen publicados (simulado) y se borran sus archivos', async () => {
  const img = await upload(JPG);
  const img2 = await upload(JPG);
  const vid = await upload(MP4);
  const ids = [];
  for (const input of [
    { kind: 'image', items: [{ file: img.file }], caption: 'Foto' },
    { kind: 'reel', items: [{ file: vid.file }], caption: 'Reel' },
    { kind: 'story', items: [{ url: 'https://x.com/historia.jpg', type: 'image' }] },
    { kind: 'carousel', items: [{ file: img2.file }, { url: 'https://x.com/b.mp4', type: 'video' }], caption: 'Carrusel' },
  ]) ids.push((await pub.createPost(input, { dryRun: false })).post.id);
  await pub.tick(Date.now() + 1000);
  for (const id of ids) {
    const p = await statusOf(id);
    assert.equal(p.status, 'published', `${p.kind}: ${p.error}`);
    assert.match(p.mediaId, /^mock_/);
    assert.ok(p.permalink);
  }
  const files = await readdir(join(dataDir, 'publish-media'));
  for (const f of [img.file, img2.file, vid.file]) assert.ok(!files.includes(f));
});

test('si Meta no puede procesar el archivo, queda como fallida con el motivo y se puede reintentar', async () => {
  const { post } = await pub.createPost({ kind: 'image', items: [{ url: 'https://x.com/mock-error.jpg', type: 'image' }] }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  const failed = await statusOf(post.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /no pudo/);
  const again = await pub.retryPost(post.id);
  assert.equal(again.status, 'scheduled');
  await assert.rejects(pub.retryPost(post.id), { status: 409 });
  await pub.cancelPost(post.id);
});

test('reinicio: lo que iba antes de pedir la publicación se retoma; lo que ya se pidió no se repite', async () => {
  const at = new Date(Date.now() - MIN).toISOString();
  const posts = await readStore();
  posts.push(
    { id: 'r1', kind: 'image', items: [{ type: 'image', url: 'https://x.com/a.jpg' }], caption: '', status: 'publishing', phase: 'containers', scheduledAt: at, attempts: 1 },
    { id: 'r2', kind: 'image', items: [{ type: 'image', url: 'https://x.com/b.jpg' }], caption: '', status: 'publishing', phase: 'publish', scheduledAt: at, attempts: 1 },
  );
  await writeFile(storeFile(), JSON.stringify(posts));
  pub._reload();
  assert.equal((await statusOf('r1')).status, 'scheduled');
  const r2 = await statusOf('r2');
  assert.equal(r2.status, 'failed');
  assert.match(r2.error, /Revisa en Instagram/);
  await pub.tick(Date.now() + 1000);
  assert.equal((await statusOf('r1')).status, 'published');
  // El cambio también quedó en disco.
  assert.equal((await readStore()).find((p) => p.id === 'r2').status, 'failed');
});

test('si el servidor estuvo apagado más de 12 h después de la hora, no se publica sola', async () => {
  const posts = await readStore();
  posts.push({ id: 'late', kind: 'image', items: [{ type: 'image', url: 'https://x.com/a.jpg' }], caption: '', status: 'scheduled', scheduledAt: new Date(Date.now() - 13 * 3600 * 1000).toISOString(), attempts: 0 });
  await writeFile(storeFile(), JSON.stringify(posts));
  pub._reload();
  await pub.tick();
  const late = await statusOf('late');
  assert.equal(late.status, 'missed');
  assert.match(late.error, /apagado/);
});

test('archivos subidos que nadie usó se borran después de 24 h', async () => {
  const img = await upload(JPG);
  const old = (Date.now() - 2 * DAY) / 1000;
  await utimes(join(dataDir, 'publish-media', img.file), old, old);
  await pub.tick();
  assert.ok(!(await readdir(join(dataDir, 'publish-media'))).includes(img.file));
});
