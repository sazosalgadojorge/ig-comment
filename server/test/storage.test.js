// Pruebas que escriben archivos. DATA_DIR se fija ANTES de importar los módulos (store.js lo lee
// una sola vez al cargarse); así nunca tocan la carpeta data/ real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'igc-storage-'));
process.env.MOCK_META = '1'; // el automático revisa comentarios simulados; nada llega a Meta
const { dataDir } = await import('../src/store.js');
const { saveReel, removeReel, setLastMedia, getSettings, saveSnapshots } = await import('../src/settings.js');
const auto = await import('../src/automation.js');

test('las pruebas usan una carpeta temporal', () => {
  assert.equal(dataDir, process.env.DATA_DIR);
});

test('fichas de reels: se guardan sin cambiar updatedAt y solo en reels configurados', async () => {
  await saveReel('333', { keywords: 'link' });
  const before = (await getSettings()).reels['333'].updatedAt;
  await saveSnapshots({ 333: { caption: 'Mi reel' }, 999: { caption: 'no configurado' } });
  const s = await getSettings();
  assert.deepEqual(s.reels['333'].media, { caption: 'Mi reel' });
  assert.equal(s.reels['333'].updatedAt, before);
  assert.equal(s.reels['999'], undefined);
  await removeReel('333');
});

test('configuración por reel: guardar uno no pisa los demás y se puede olvidar', async () => {
  await Promise.all([saveReel('111', { keywords: 'link' }), saveReel('222', { keywords: 'info' })]);
  let s = await getSettings();
  assert.deepEqual(Object.keys(s.reels).sort(), ['111', '222']);
  assert.equal(s.reels['111'].keywords, 'link');
  assert.ok(s.reels['222'].updatedAt);
  await setLastMedia('111');
  await removeReel('222');
  s = await getSettings();
  assert.equal(s.mediaId, '111');
  assert.deepEqual(Object.keys(s.reels), ['111']);
  assert.ok(JSON.parse(await readFile(join(process.env.DATA_DIR, 'settings.json'), 'utf8')).reels['111']);
});

test('automático: uno por reel, se detienen por separado o todos juntos', async () => {
  const base = { igUserId: 'me', ownUsername: 'yo', keywords: [], includeMedia: true, templates: ['hola'], publicReplies: [], button: null, dryRun: true, intervalMin: 10 };
  try {
    auto.startAutomation({ ...base, mediaId: 'reel_a' });
    auto.startAutomation({ ...base, mediaId: 'reel_b' });
    auto.startAutomation({ ...base, mediaId: 'reel_a', keywords: ['link'] }); // reemplaza al de reel_a, no suma otro
    let list = auto.getAutomations();
    assert.deepEqual(list.map((a) => a.mediaId).sort(), ['reel_a', 'reel_b']);
    assert.deepEqual(list.find((a) => a.mediaId === 'reel_a').keywords, ['link']);
    assert.equal(auto.stopAutomation('reel_a'), true);
    list = auto.getAutomations();
    assert.equal(list.find((a) => a.mediaId === 'reel_a').status, 'stopped');
    assert.equal(list.find((a) => a.mediaId === 'reel_b').status, 'running');
    assert.equal(auto.stopAutomation('no_existe'), false);
    for (let i = 0; i < auto.MAX_AUTOMATIONS - 1; i++) auto.startAutomation({ ...base, mediaId: `extra_${i}` });
    assert.throws(() => auto.startAutomation({ ...base, mediaId: 'uno_mas' }), /automáticos activos/);
  } finally {
    auto.stopAllAutomations();
  }
  assert.ok(auto.getAutomations().every((a) => a.status !== 'running'));
});
