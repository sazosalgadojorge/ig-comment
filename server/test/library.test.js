import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'flashreply-library-'));
process.env.MOCK_META = '1';
process.env.PUBLIC_URL = 'https://example.org';
globalThis.fetch = () => { throw new Error('No se admite tráfico externo.'); };
const { PART, beginUpload, uploadPart, saveRecord, removeRecord, prepareVideo, campaignSnapshot } = await import('../src/library.js');
const pub = await import('../src/publish.js');
const image = Buffer.from('89504e470d0a1a0a1111111111111111', 'hex');
const video = Buffer.concat([Buffer.from('000000146674797069736f6d', 'hex'), Buffer.alloc(PART)]);
const dir = join(process.env.DATA_DIR, 'library.mock');
const catalog = async () => JSON.parse(await readFile(join(process.env.DATA_DIR, 'library.mock.json'), 'utf8'));

function manifest(file) {
  const hashes = [];
  for (let i = 0; i < file.length; i += PART) hashes.push(createHash('sha256').update(file.subarray(i, i + PART)).digest('hex'));
  return { name: 'archivo', size: file.length, hashes };
}

async function upload(file) {
  let result = await beginUpload(manifest(file));
  const { hash } = result;
  while (!result.asset) result = await uploadPart(hash, result.offset, file.subarray(result.offset, result.offset + PART));
  return result.asset;
}

test('reanuda por contenido y descarta un fragmento incorrecto o repetido', async () => {
  const meta = manifest(video);
  const { hash } = await beginUpload(meta);
  await assert.rejects(uploadPart('../escape', 0, image), { status: 400 });
  await assert.rejects(uploadPart(hash, 0, Buffer.alloc(PART)), { status: 400 });
  const first = video.subarray(0, PART);
  assert.deepEqual(await uploadPart(hash, 0, first), { offset: PART });
  await assert.rejects(uploadPart(hash, 0, first), { status: 409 });
  assert.equal((await beginUpload({ ...meta, name: 'renombrado.mp4' })).offset, PART);
  const [a, b] = await Promise.all([uploadPart(hash, PART, video.subarray(PART)), uploadPart(hash, PART, video.subarray(PART))]);
  assert.equal(a.asset.id, b.asset.id);
  assert.equal((await beginUpload(meta)).reused, true);
  assert.equal((await catalog()).length, 1);
  assert.deepEqual(await readFile(join(dir, hash)), video);
  assert.deepEqual(await readdir(dir), [hash]);
});

test('solo acepta medios compatibles y referencias internas de archivos privados', async () => {
  await assert.rejects(upload(Buffer.from('texto plano')), { status: 415 });
  await assert.rejects(beginUpload({ ...manifest(image), size: 400 * 1024 * 1024 }), { status: 400 });
  await assert.rejects(beginUpload({ ...manifest(image), thumbnail: 'https://example.org' }), { status: 400 });
  const photo = await upload(image);
  assert.equal(photo.mime, 'image/png');
  await assert.rejects(prepareVideo(photo.id), { status: 400 });
  const draft = { type: 'draft', network: 'instagram', files: [{ assetId: '../escape' }], draft: { kind: 'image', caption: 'test' } };
  await assert.rejects(saveRecord(draft), { status: 404 });
  await assert.rejects(saveRecord({ ...draft, files: [{ type: 'image', url: 'file:///x' }] }), { status: 400 });
  await assert.rejects(saveRecord({ type: 'asset', name: 'falso' }), { status: 400 });
  await assert.rejects(saveRecord({ type: 'campaign', name: 'Prueba', links: ['javascript:alert()'] }), { status: 400 });
});

test('un original sirve a dos destinos y las referencias protegen el clip, la portada y la campaña', async () => {
  const clip = await upload(video);
  const cover = await upload(image);
  const release = await saveRecord({ type: 'campaign', name: 'Tema', date: '2027-04-03', links: ['https://example.org/d'], keywords: 'demo', message: 'Hola' });
  const data = { type: 'draft', network: 'instagram', files: [{ assetId: clip.id }], draft: { kind: 'reel', caption: 'Remix',
    cover: { assetId: cover.id }, campaignId: release.id, rule: { dryRun: false }, graduation: 'MANUAL' } };
  const ig = await saveRecord(data);
  const tt = await saveRecord({ type: 'draft', network: 'tiktok', files: data.files, draft: { kind: 'TikTok', caption: 'Otro texto' } });
  assert.equal(ig.draft.rule.dryRun, true);
  for (const r of [clip, cover, release]) await assert.rejects(removeRecord(r.id, r.version), { status: 409 });
  const update = { ...data, version: ig.version };
  const latest = await saveRecord(update, ig.id);
  await assert.rejects(saveRecord(update, ig.id), { status: 409 });
  await assert.rejects(removeRecord(ig.id, ig.version), { status: 409 });
  await removeRecord(latest.id, latest.version);
  await assert.rejects(removeRecord(clip.id, clip.version), { status: 409 });
  await removeRecord(tt.id, tt.version);
  await removeRecord(cover.id, cover.version);
  await assert.rejects(stat(join(dir, cover.hash)), { code: 'ENOENT' });
  await removeRecord(release.id, release.version);
});

test('cancelar una publicación y editar la campaña conserva la otra versión y su original', async () => {
  const clip = await upload(video);
  const release = await saveRecord({ type: 'campaign', name: 'Lanzamiento', caption: 'Primer texto' });
  const now = Date.parse('2026-12-22T13:00Z');
  const ids = [];
  for (const day of [24, 25]) {
    const copy = await prepareVideo(clip.id);
    const { post } = await pub.createPost({ kind: 'reel', items: [copy], caption: release.caption, when: 'later', scheduledLocal: '2026-12-' + day + 'T19:00' },
      { dryRun: false, now, campaign: await campaignSnapshot(release.id) });
    ids.push(post.id);
  }
  await saveRecord({ ...release, name: 'Cambio', caption: 'Segundo texto' }, release.id);
  await pub.cancelPost(ids[0]);
  const [remaining] = (await pub.listPosts()).scheduled;
  assert.deepEqual((await pub.releasePosts(release.id)).map((p) => p.id).sort(), [...ids].sort());
  assert.deepEqual(await pub.releasePosts('otra'), []);
  assert.equal(remaining.caption, 'Primer texto');
  assert.equal(remaining.campaign.name, 'Lanzamiento');
  assert.deepEqual(await readFile(pub.mediaFilePath(remaining.items[0].file)), video);
  await pub.cancelPost(ids[1]);
  assert.deepEqual(await readFile(join(dir, clip.hash)), video);
});

test('el lote programa solo revisados y una misma confirmación no duplica la publicación al reiniciar', async () => {
  const { reviewReel, scheduleReel } = await import('../src/reelBatch.js');
  const media = Buffer.concat([video, Buffer.from('lote')]);
  const init = await beginUpload({ ...manifest(media), duration: 8 });
  await uploadPart(init.hash, 0, media.subarray(0, PART));
  const { asset } = await uploadPart(init.hash, PART, media.subarray(PART));
  const at = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }).format(Date.now() + 86400000).replace(' ', 'T');
  const model = { type: 'draft', network: 'instagram', files: [{ assetId: asset.id }], draft: {
    kind: 'reel', batchId: 'group', rule: { enabled: false, prefs: { templates: [''], commentReplies: [], publicReplies: [] } }, caption: 'Escucha', at, thumbSec: '1.5', graduation: 'MANUAL',
  } };
  const { id, version } = await saveRecord(model);
  const wrong = await saveRecord({ ...model, draft: { ...model.draft, thumbSec: '9' } });
  await assert.rejects(reviewReel(wrong), /portada/);
  await assert.rejects(scheduleReel({ id }), { status: 409 });
  const { token } = await reviewReel({ id, version });
  const [one, two] = await Promise.all([scheduleReel({ id, token }), scheduleReel({ id, token })]);
  assert.equal(one.id, two.id);
  pub._reload();
  const after = await scheduleReel({ id, token });
  assert.equal(after.repeated, true);
  const rows = (await pub.listPosts()).scheduled.filter((p) => p.batchDraftId === id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].graduation, 'MANUAL');
  assert.equal(rows[0].thumbOffsetMs, 1500);
  const live = await saveRecord({ ...model, draft: { ...model.draft, graduation: '', rule: { enabled: true, prefs: {
    mode: 'dm', templates: ['Escucha el remix'], commentReplies: [], publicReplies: [], keywords: 'remix', includeMedia: false, intervalMin: 2,
  } } } });
  await assert.rejects(reviewReel(live), /esta hora/);
  await pub.cancelPost(one.id);
  const confirm = await reviewReel({ ...live, live: true });
  assert.equal(confirm.live, true);
  await assert.rejects(scheduleReel({ id: live.id, token: confirm.token }), /Confirma/);
  await saveRecord(live, live.id);
  await assert.rejects(scheduleReel({ id: live.id, token: confirm.token, confirmLive: true }), { status: 409 });
});

test('sala: guarda el plan, conserva la plantilla y protege los audios privados', async () => {
  const { releaseDates } = await import('../src/library.js');
  const audio = await upload(Buffer.from('RIFF1234WAVE0000'));
  assert.equal(audio.mime, 'audio/wav');
  const initial = await saveRecord({ type: 'campaign', name: 'Onda', date: '2027-02-01', caption: 'Hola' });
  const room = { tasks: [{ title: '  Máster  ', done: true }], assets: [audio.id], currency: 'CLP', budget: 25000,
    gateId: 'gate-1', contacts: [{ id: 'dj1', sent: true }], notes: 'Presentación' };
  const saved = await saveRecord({ ...initial, room }, initial.id);
  assert.equal(saved.room.tasks[0].title, 'Máster');
  assert.equal(saved.caption, 'Hola');
  assert.deepEqual((await releaseDates()).find((r) => r.id === saved.id), { id: saved.id, name: saved.name, date: saved.date });
  await assert.rejects(saveRecord(initial, initial.id), { status: 409 });
  await assert.rejects(removeRecord(audio.id, audio.version), { status: 409 });
  await assert.rejects(saveRecord({ type: 'draft', network: 'instagram', draft: { kind: 'reel', caption: '' }, files: [{ assetId: audio.id }] }), /audios/);
  for (const invalid of [{ budget: -1 }, { assets: ['../x'] }, { assets: [audio.id, audio.id] }, { tasks: [{ title: ' ', done: false }] }, { tasks: Array(101).fill(room.tasks[0]) }]) {
    await assert.rejects(saveRecord({ ...saved, room: { ...room, ...invalid } }, saved.id), { status: 400 });
  }
  const edited = await saveRecord({ type: 'campaign', name: 'Onda II', version: saved.version }, saved.id);
  assert.deepEqual(edited.room, saved.room);
  await removeRecord(edited.id, edited.version);
  await removeRecord(audio.id, audio.version);
});
