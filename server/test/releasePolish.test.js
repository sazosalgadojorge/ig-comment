import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dueCaptures, snapshotWorker } from '../src/releaseMetrics.js';
import { privacyPage } from '../src/privacy.js';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'flashreply-polish-'));
process.env.MOCK_META = '1';
const { calendarFile, feedKey } = await import('../src/calendarFeed.js');
const { releaseRecords } = await import('../src/library.js');
const hour = 3600000;
const post = (id = '1') => ({ id, mediaId: id, campaign: { id: 'demo' }, kind: 'reel', status: 'published', doneAt: new Date(0).toISOString() });

test('las capturas se hacen a las 24 y 72 horas sin rellenar plazos vencidos', () => {
  const rows = [post(), ...[{ kind: 'story' }, { network: 'tiktok' }, { status: 'scheduled' }, { campaign: null },
    { mediaId: '' }, { doneAt: 'inválido' }].map((patch) => ({ ...post(), ...patch }))];
  const due = (time) => dueCaptures(rows, time).map((r) => r.hour);
  assert.deepEqual(due(24 * hour - 1), []);
  assert.deepEqual(due(24 * hour), [24]);
  assert.deepEqual(due(26 * hour), []);
  assert.deepEqual(due(72 * hour), [72]);
  assert.deepEqual(due(74 * hour), []);
  rows[0].snapshots = { 24: { metrics: { views: 1 } } };
  assert.deepEqual(due(24 * hour), []);
});

test('comparte lecturas simultáneas, conserva ceros y reintenta solo las fallidas', async () => {
  const posts = [post(), post('2')];
  let now = 24 * hour, reads = 0, saves = 0;
  const tick = snapshotWorker({ posts: async () => posts, now: () => now, save: async () => saves++, read: async (id) => {
    reads++;
    if (id === '2' && reads === 2) throw new Error('Meta no disponible');
    return { metrics: { views: 0, comments: null } };
  } });
  await Promise.all([tick(), tick()]);
  assert.equal(posts[0].snapshots[24].metrics.views, 0);
  assert.equal(posts[1].snapshots, undefined);
  await tick();
  assert.deepEqual([reads, saves], [2, 1]);
  now += 600000;
  await tick();
  assert.deepEqual([reads, saves], [3, 2]);
  assert.equal(posts[1].snapshots[24].at, new Date(now).toISOString());
});

test('si falla el disco se vuelve a guardar sin volver a consultar métricas', async () => {
  let saves = 0, reads = 0;
  const p = post();
  const tick = snapshotWorker({ posts: async () => [p], now: () => 72 * hour,
    read: async () => ({ metrics: { views: ++reads } }),
    save: async () => { if (!saves++) throw new Error('disco'); } });
  await assert.rejects(tick(), /disco/);
  await tick();
  assert.deepEqual([reads, saves], [1, 2]);
});

test('la lista omite notas y la sala conserva el vínculo del borrador y solo las miniaturas elegidas', () => {
  const rows = [
    { type: 'asset', id: 'foto', mime: 'image/png', thumbnail: 'portada' },
    { type: 'asset', id: 'otra', mime: 'image/png', thumbnail: 'oculta' },
    { type: 'campaign', id: 'demo', room: { assets: ['foto'], tasks: [{ done: true, label: 'dato' }], notes: 'dato' } },
    { type: 'draft', id: 'd', draft: { campaignId: 'demo', caption: 'texto' } },
    { type: 'draft', id: 'f', draft: { campaignId: 'otra' } },
  ];
  const [summary] = releaseRecords(rows);
  assert.equal(summary.thumbnail, 'portada');
  assert.deepEqual(summary.room, { tasks: [{ done: true }] });
  const room = releaseRecords(rows, 'demo');
  assert.equal(room.find((r) => r.id === 'd').draft.campaignId, 'demo');
  assert.equal(room.find((r) => r.id === 'otra').thumbnail, undefined);
  assert.equal(room.find((r) => r.id === 'f'), undefined);
  assert.throws(() => releaseRecords(rows, 'ausente'), { status: 404 });
});

test('iCalendar respeta días completos, zona horaria, repetición y límites UTF-8 sin exportar notas ni textos de redes', () => {
  const events = [
    { id: 'a', title: 'Evento, nuevo;\n' + '🎧'.repeat(40), allDay: true, start: '2026-12-30', end: '2026-12-31', location: 'privado' },
    { id: 'b', title: 'Estudio', start: '2026-12-31T18:30:00Z', end: '2026-12-31T19:30:00Z',
      timeZone: 'America/Santiago', repeat: 'weekly', until: '2027-01-31', notes: 'privado' },
  ];
  const ics = calendarFile(events, [{ id: 'c', name: 'Tema', date: '2026-12-10' }], [
    { id: 'd', scheduledAt: '2026-12-10T18:30:00Z', caption: 'privado' }], 0);
  assert.match(ics, /DTEND;VALUE=DATE:20270101/);
  assert.match(ics, /DTSTART;TZID=America\/Santiago:20261231T153000/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;UNTIL=20270201T025900Z/);
  assert.match(ics, /DTSTART:20261210T183000Z/);
  assert.match(ics, /Lanzamiento · Tema/);
  assert.ok(ics.includes('Evento\\, nuevo\\;\\n'));
  assert.doesNotMatch(ics, /privado/);
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
});

test('el enlace es opcional, persistente, revocable y no se duplica al crearlo en paralelo', async () => {
  const file = join(process.env.DATA_DIR, 'test.key');
  const key = feedKey(file);
  assert.equal(await key(), null);
  const [a, b] = await Promise.all([key('POST'), key('POST')]);
  assert.equal(a, b);
  assert.equal((await stat(file)).mode & 0o077, 0);
  assert.equal(await feedKey(file)(), a);
  await key('DELETE');
  assert.equal(await key(), null);
  assert.notEqual(await key('POST'), a);
});

test('las páginas públicas enlazan las instrucciones y solo admiten un correo válido', () => {
  assert.match(privacyPage(false), /href="\/eliminar-datos"/);
  assert.match(privacyPage(true, 'contacto@example.org'), /mailto:contacto@example.org/);
  assert.doesNotMatch(privacyPage(false, '"><script>'), /<script>/);
  assert.match(privacyPage(true, ''), /instagram.com\/doblesmusic/);
});
