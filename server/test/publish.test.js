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
  await assert.rejects(v({ kind: 'carousel', items: Array(21).fill({ file: img.file }) }), /máximo 20/);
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

const { getAutomations, startAutomation, stopAutomation, stopAllAutomations, MAX_AUTOMATIONS } = await import('../src/automation.js');
const { getSettings } = await import('../src/settings.js');
const prefs = {
  mode: 'dm', keywords: 'Remix, Música', includeMedia: false, intervalMin: 5, templates: ['Hola {username}'],
  buttonOn: true, buttonTitle: 'Descargar', buttonUrl: 'https://example.test/d/remix?ig={username}',
  publicOn: true, publicReplies: ['¡Enviado!'],
};
const withRule = { kind: 'image', items: [{ type: 'image', url: 'https://x.com/a.jpg' }], caption: 'Mi remix', automation: { prefs } };
const running = () => getAutomations().filter((a) => a.status === 'running');

test('revisar no guarda ni activa y no se permite una automatización inválida', async () => {
  const before = await readStore();
  const { post } = await pub.createPost(withRule);
  assert.equal(post.automation.dryRun, true);
  assert.equal(post.automation.status, 'pending');
  for (const change of [{ templates: [''] }, { buttonUrl: 'http://inseguro.test' }, { intervalMin: 0 }, { keywords: ',,,' }]) {
    await assert.rejects(pub.createPost({ ...withRule, automation: { prefs: { ...prefs, ...change } } }, { dryRun: false }), { status: 400 });
  }
  for (const change of [{ kind: 'story' }, { network: 'tiktok' }]) {
    await assert.rejects(pub.createPost({ ...withRule, ...change }), /solo está disponible/);
  }
  assert.deepEqual(await readStore(), before);
  assert.equal(running().length, 0);
});

test('una programada conserva el envío tras reiniciar y solo lo activa con el ID de Instagram', async (t) => {
  t.after(stopAllAutomations);
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }).format(Date.now() + DAY).replace(' ', 'T');
  const input = { ...withRule, kind: 'reel', items: [{ type: 'video', url: 'https://x.com/reel.mp4' }], when: 'later', scheduledLocal: local, automation: { prefs, dryRun: false } };
  const { post } = await pub.createPost(input, { dryRun: false });
  const other = await pub.createPost(input, { dryRun: false });
  await pub.cancelPost(other.post.id);
  pub._reload();
  await pub.tick();
  assert.equal(running().length, 0);
  await pub.tick(Date.parse(post.scheduledAt) + 1000);
  const p = await statusOf(post.id);
  assert.equal(p.status, 'published');
  assert.equal(p.automation.status, 'started');
  assert.equal(running().length, 1);
  const [a] = running();
  assert.equal(a.mediaId, p.mediaId);
  assert.equal(a.since, Date.parse(p.doneAt));
  assert.equal(a.dryRun, false);
  assert.equal(a.button.url, prefs.buttonUrl);
  assert.deepEqual(a.publicReplies, prefs.publicReplies);
  assert.deepEqual(a.keywords, ['remix', 'musica']);
  assert.equal(a.intervalMs, 5 * MIN);
  const saved = (await getSettings()).reels[p.mediaId];
  assert.equal(saved.media.caption, input.caption);
  assert.equal(saved.media.media_type, 'VIDEO');
  assert.deepEqual(saved.templates, prefs.templates);
});

test('si falla la publicación no se activa el envío', async () => {
  const { post } = await pub.createPost({ ...withRule, items: [{ type: 'image', url: 'https://x.com/mock-error.jpg' }] }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  assert.equal((await statusOf(post.id)).status, 'failed');
  assert.equal(running().length, 0);
  await assert.rejects(pub.retryPostAutomation(post.id), { status: 409 });
});

test('si faltan cupos se puede reintentar solo la activación, una vez y sin duplicar la publicación', async (t) => {
  t.after(stopAllAutomations);
  for (let i = 0; i < MAX_AUTOMATIONS; i++) {
    startAutomation({ mediaId: `ocupado_${i}`, templates: ['demo'], dryRun: true, keywords: [], intervalMin: 1 });
  }
  const review = await pub.createPost(withRule);
  assert.match(review.automationWarning, /activos/);
  const { post } = await pub.createPost({ ...withRule, automation: { prefs: { ...prefs, mode: 'reply', commentReplies: ['Gracias'] } } }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  const p = await statusOf(post.id);
  assert.equal(p.status, 'published');
  assert.equal(p.automation.status, 'failed');
  assert.match(p.automation.error, /activos/);
  await assert.rejects(pub.retryPost(post.id), { status: 409 });
  stopAutomation('ocupado_0');
  const results = await Promise.allSettled([pub.retryPostAutomation(post.id), pub.retryPostAutomation(post.id)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const retried = await statusOf(post.id);
  assert.equal(retried.mediaId, p.mediaId);
  assert.equal(retried.attempts, 1);
  assert.equal(retried.automation.status, 'started');
  const a = running().find((x) => x.mediaId === p.mediaId);
  assert.equal(a.dryRun, true);
  assert.equal(a.mode, 'reply');
  assert.deepEqual(a.publicReplies, ['Gracias']);
  assert.equal(a.button, null);
  await assert.rejects(pub.retryPostAutomation(post.id), { status: 409 });
});

test('una activación interrumpida no reemplaza un envío iniciado manualmente', async (t) => {
  t.after(stopAllAutomations);
  const { post } = await pub.createPost(withRule, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  const entries = await readStore();
  const entry = entries.find((p) => p.id === post.id);
  assert.equal(entry.automation.status, 'started');
  assert.equal(running()[0].dryRun, true);
  entry.automation.status = 'starting';
  await writeFile(storeFile(), JSON.stringify(entries));
  pub._reload();
  const p = await statusOf(post.id);
  assert.equal(p.status, 'published');
  assert.equal(p.automation.status, 'failed');
  const manual = startAutomation({ mediaId: p.mediaId, templates: ['Manual'], dryRun: true, keywords: [], intervalMin: 2 });
  const retried = await pub.retryPostAutomation(post.id);
  assert.equal(retried.automation.status, 'failed');
  assert.match(retried.automation.error, /envío activo/);
  assert.equal(running()[0].id, manual.id);
  assert.equal(running().length, 1);
});

test('duplicar y reprogramar protege archivos compartidos y rechaza versiones desactualizadas', async () => {
  const { file } = await upload(JPG);
  const now = Date.parse('2026-12-22T13:00Z');
  const { post } = await pub.createPost({ kind: 'image', items: [{ file }], when: 'later', scheduledLocal: '2026-12-24T08:00' }, { dryRun: false, now });
  const input = { previous: post.scheduledAt, action: 'duplicate', scheduledLocal: '2026-12-24T09:00' };
  const copy = await pub.planPost(post.id, input, now);
  assert.notEqual(copy.id, post.id);
  await pub.cancelPost(post.id);
  assert.deepEqual(await readFile(pub.mediaFilePath(file)), JPG);
  const move = { previous: copy.scheduledAt, action: 'reschedule', scheduledLocal: '2026-12-25T09:00' };
  const updated = await pub.planPost(copy.id, move, now);
  assert.equal(updated.scheduledAt, '2026-12-25T12:00:00.000Z');
  await assert.rejects(pub.planPost(copy.id, move, now), { status: 409 });
  await pub.cancelPost(copy.id);
  await assert.rejects(readFile(pub.mediaFilePath(file)), { code: 'ENOENT' });
});

test('reel de prueba con portada, audiencia y opciones conservadas hasta publicar la copia', async () => {
  const { file: coverFile } = await upload(JPG);
  const now = Date.parse('2026-12-22T13:00Z');
  const input = {
    kind: 'reel', graduation: 'MANUAL', coverFile, collaborators: ['duo'], audioName: 'Mix 1', locationId: '1234',
    items: [{ type: 'video', url: 'https://example.org/reel.mp4', tags: [{ username: 'dj' }] }],
    when: 'later', scheduledLocal: '2026-12-24T08:00',
  };
  const { post } = await pub.createPost(input, { dryRun: false, now });
  const copy = await pub.planPost(post.id, { previous: post.scheduledAt, action: 'duplicate', scheduledLocal: '2026-12-24T09:00' }, now);
  await pub.cancelPost(post.id);
  await assert.rejects(pub.deleteUpload(coverFile), { status: 409 });
  assert.deepEqual(pub.containerParams(copy), [{
    media_type: 'REELS', video_url: input.items[0].url, caption: '', trial_params: '{"graduation_strategy":"MANUAL"}',
    cover_url: 'https://flash.example.test/publish-media/' + coverFile, collaborators: '["duo"]',
    location_id: '1234', audio_name: 'Mix 1', user_tags: '[{"username":"dj"}]',
  }]);
  await pub.tick(Date.parse(copy.scheduledAt) + 1000);
  assert.equal((await statusOf(copy.id)).status, 'published');
  await assert.rejects(readFile(pub.mediaFilePath(coverFile)), { code: 'ENOENT' });
});

test('nunca degrada una prueba a normal ni acepta combinaciones contradictorias', async () => {
  const reel = { kind: 'reel', items: [{ type: 'video', url: 'https://example.org/demo.mp4' }], graduation: 'SS_PERFORMANCE' };
  const { post } = await pub.createPost(reel);
  assert.equal(JSON.parse(pub.containerParams(post)[0].trial_params).graduation_strategy, 'SS_PERFORMANCE');
  for (const change of [
    { graduation: 'AUTO' }, { automation: {} }, { kind: 'story' }, { thumbOffsetSec: 5, duration: 5 },
    { coverFile: (await upload(MP4)).file }, { coverFile: (await upload(JPG)).file, thumbOffsetSec: 0 },
    { collaborators: ['a', 'b', 'c', 'd'] }, { locationId: 'lugar' },
  ]) await assert.rejects(pub.createPost({ ...reel, ...change }), { status: 400 });
});

test('carruseles mixtos de 2, 10, 11 y 20 conservan orden, etiquetas y texto por foto', async () => {
  const image = { type: 'image', url: 'https://example.org/a.jpg', altText: 'Portada', tags: [{ username: 'dj', x: 0, y: 1 }] };
  const video = { type: 'video', url: 'https://example.org/b.mp4' };
  for (const change of [{ altText: 'a'.repeat(1001) }, { tags: [{ username: 'dj', x: 1.1, y: 0 }] }]) {
    await assert.rejects(pub.createPost({ kind: 'image', items: [{ ...image, ...change }] }), /Lámina 1/);
  }
  const now = Date.parse('2026-12-22T13:00Z');
  for (const n of [2, 10, 11, 20]) {
    const items = Array.from({ length: n }, (_, i) => i % 2 ? video : image);
    const { post } = await pub.createPost({ kind: 'carousel', items, collaborators: ['dj'], when: 'later', scheduledLocal: '2026-12-24T08:00' }, { dryRun: false, now });
    const parts = pub.containerParams(post);
    assert.equal(parts.length, n);
    assert.deepEqual(parts[0], { image_url: image.url, alt_text: image.altText, user_tags: JSON.stringify(image.tags), is_carousel_item: true });
    assert.deepEqual(parts[1], { video_url: video.url, media_type: 'VIDEO', is_carousel_item: true });
    assert.deepEqual(pub.carouselParams(post, ['a', 'b']), { media_type: 'CAROUSEL', children: 'a,b', caption: '', collaborators: '["dj"]' });
    await pub.tick(Date.parse(post.scheduledAt) + 1000);
    assert.equal((await statusOf(post.id)).status, 'published');
  }
});

test('reintentar un reel de prueba fallido mantiene la portada y la audiencia', async () => {
  const { file: coverFile } = await upload(JPG);
  const { post } = await pub.createPost({
    kind: 'reel', graduation: 'SS_PERFORMANCE', coverFile,
    items: [{ url: 'https://example.org/mock-error.mp4', type: 'video' }],
  }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  assert.equal((await statusOf(post.id)).status, 'failed');
  const retry = await pub.retryPost(post.id);
  const [params] = pub.containerParams(retry);
  assert.equal(params.trial_params, '{"graduation_strategy":"SS_PERFORMANCE"}');
  assert.ok(params.cover_url.endsWith(coverFile));
  assert.equal(params.share_to_feed, undefined);
  await pub.tick(Date.now() + 1000);
  assert.equal((await statusOf(post.id)).status, 'failed');
  await pub.cancelPost(post.id);
});
