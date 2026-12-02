import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.MOCK_META = '1'; // nada llega a Meta; el registro de resubidas queda en memoria
const { checkRules, getRules, normCaption, startRepost, getCurrent, getRepostMetrics, getReposts } = await import('../src/reposts.js');

const NOW = Date.parse('2026-12-01T12:00:00Z');
const H = 3600 * 1000;
const D = 24 * H;
const ago = (ms) => new Date(NOW - ms).toISOString();
const rules = { maxPerDay: 3, minGapHours: 4, cooldownDays: 14, maxPerOriginal: 3, minAgeDays: 7 };
const reel = { id: 'r1', media_type: 'VIDEO', timestamp: ago(30 * D), caption: 'Mi reel #tips' };
const pub = (over) => ({ originalId: 'otro', status: 'published', at: ago(2 * D), caption: 'x', ...over });

test('reglas: un reel viejo con descripción nueva se puede resubir', () => {
  assert.equal(checkRules(reel, 'Gancho nuevo #tips', [], rules, NOW), '');
});

test('reglas: solo reels, no resubidas, con antigüedad mínima', () => {
  assert.match(checkRules({ ...reel, media_type: 'IMAGE' }, 'a', [], rules, NOW), /Solo se pueden resubir reels/);
  assert.match(checkRules(reel, 'a', [pub({ id: 'r1' })], rules, NOW), /ya es una resubida/);
  assert.match(checkRules({ ...reel, timestamp: ago(2 * D) }, 'a', [], rules, NOW), /menos de 7 días/);
});

test('reglas: máximo por día y espacio entre resubidas', () => {
  const three = [pub({ at: ago(5 * H) }), pub({ at: ago(10 * H) }), pub({ at: ago(20 * H) })];
  assert.match(checkRules(reel, 'a', three, rules, NOW), /últimas 24 h \(máximo 3\)/);
  assert.match(checkRules(reel, 'a', [pub({ at: ago(1 * H) })], rules, NOW), /al menos 4 h/);
  // Las fallidas no cuentan; las que se están publicando sí.
  assert.equal(checkRules(reel, 'a', [pub({ at: ago(1 * H), status: 'failed' })], rules, NOW), '');
  assert.match(checkRules(reel, 'a', [pub({ at: ago(1 * H), status: 'publishing' })], rules, NOW), /al menos 4 h/);
});

test('reglas: el mismo reel, con espera y un máximo de veces', () => {
  assert.match(checkRules(reel, 'a', [pub({ originalId: 'r1', at: ago(3 * D) })], rules, NOW), /Espera 14 días/);
  const many = [20, 40, 60].map((d) => pub({ originalId: 'r1', at: ago(d * D), caption: `c${d}` }));
  assert.match(checkRules(reel, 'a', many, rules, NOW), /3 veces/);
});

test('reglas: la descripción tiene que cambiar', () => {
  assert.match(checkRules(reel, '  MI REEL   #tips ', [], rules, NOW), /Cambia la descripción/);
  assert.match(checkRules(reel, 'Otra versión', [pub({ originalId: 'r1', at: ago(20 * D), caption: 'otra versión' })], rules, NOW), /ya se usó/);
  assert.match(checkRules(reel, '#a '.repeat(31), [], rules, NOW), /30 hashtags/);
  assert.equal(normCaption(' Canción  ÉPICA '), 'cancion epica');
});

test('reglas: se configuran por variables de entorno', () => {
  assert.deepEqual(getRules({ REPOST_MAX_PER_DAY: '1', REPOST_MIN_GAP_HOURS: '0', REPOST_COOLDOWN_DAYS: 'x' }), { ...rules, maxPerDay: 1, minGapHours: 0 });
});

test('resubir (simulado): modo prueba no publica; el real publica como reel de prueba y suma métricas', async () => {
  const dry = await startRepost({ igUserId: 'me', originalId: 'mock_m2', caption: 'Nuevo gancho', dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.preview.graduation, 'MANUAL');
  assert.equal((await getReposts()).length, 0);

  await assert.rejects(startRepost({ igUserId: 'me', originalId: 'mock_m2', caption: 'Reel viejo que funcionó bien', dryRun: false }), /Cambia la descripción/);
  await assert.rejects(startRepost({ igUserId: 'me', originalId: 'mock_m2', caption: 'x', graduation: 'OTRA', dryRun: false }), /no válida/);

  const started = await startRepost({ igUserId: 'me', originalId: 'mock_m2', caption: 'Nuevo gancho', thumbOffsetSec: 2, dryRun: false });
  assert.equal(started.status, 'running');
  await assert.rejects(startRepost({ igUserId: 'me', originalId: 'mock_m2', caption: 'Otro', dryRun: false }), /en curso/);
  for (let i = 0; i < 40 && getCurrent().status === 'running'; i++) await new Promise((r) => setTimeout(r, 250));
  assert.equal(getCurrent().status, 'finished');

  const [entry] = await getReposts();
  assert.equal(entry.status, 'published');
  assert.equal(entry.thumbOffsetMs, 2000);
  assert.match(entry.id, /^mock_reel_/);

  // Ya hay una resubida reciente: la siguiente tiene que esperar.
  await assert.rejects(startRepost({ igUserId: 'me', originalId: 'mock_m2', caption: 'Tercer gancho', dryRun: true }), /al menos 4 h/);
  // La resubida no se puede volver a resubir.
  await assert.rejects(startRepost({ igUserId: 'me', originalId: entry.id, caption: 'z', dryRun: true }), /ya es una resubida/);

  const m = await getRepostMetrics();
  assert.equal(m.groups.length, 1);
  assert.equal(m.groups[0].reposts.length, 1);
  assert.equal(m.total.views, m.groups[0].reposts[0].metrics.views);
  assert.ok(m.groups[0].original.metrics.views > 0);
});
