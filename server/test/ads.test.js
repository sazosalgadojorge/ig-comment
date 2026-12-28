import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.MOCK_META = '1'; // nada llega a Meta
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ads-test-'));
const {
  validatePromotion, buildTargeting, buildAdSet, buildCreative, resultOf, minorUnits, defaultMaxDaily,
  createPromotion, listPromotions, setPromotionStatus, getAdsStatus,
} = await import('../src/ads.js');

const ok = { mediaId: '1789', caption: 'Esa combinación es top', audience: 'new', goal: 'reach', daily: 10, days: 7, countries: ['CL', 'XX'], ageMin: 18, ageMax: 34 };

test('validación: limpia países y edades, y exige lo básico', () => {
  const p = validatePromotion(ok);
  assert.deepEqual(p.countries, ['CL']);
  assert.equal(p.activate, false); // en pausa salvo que se pida
  assert.throws(() => validatePromotion({ ...ok, mediaId: '' }), /publicación/);
  assert.throws(() => validatePromotion({ ...ok, countries: [] }), /país/);
  assert.throws(() => validatePromotion({ ...ok, days: 45 }), /1 a 30/);
  assert.throws(() => validatePromotion({ ...ok, goal: 'download' }), /página de descarga/);
  assert.equal(validatePromotion({ ...ok, goal: 'download', link: 'https://x.com/abc' }).link, 'https://x.com/abc');
});

test('validación: respeta el tope diario según la moneda', () => {
  assert.throws(() => validatePromotion({ ...ok, daily: 31 }), /máximo por día es 30/);
  assert.equal(validatePromotion({ ...ok, daily: 20000 }, { currency: 'CLP' }).daily, 20000);
  assert.throws(() => validatePromotion({ ...ok, daily: 50 }, { maxDaily: 40 }), /40/);
  assert.equal(defaultMaxDaily('CLP'), 30000);
  assert.equal(minorUnits(10, 'USD'), 1000);
  assert.equal(minorUnits(10000, 'CLP'), 10000);
});

test('público: gente nueva excluye a quien ya te conoce y deja a Meta ampliar', () => {
  const t = buildTargeting(validatePromotion({ ...ok, interests: [{ id: '600', name: 'DJ' }] }), 'aud1');
  assert.deepEqual(t.excluded_custom_audiences, [{ id: 'aud1' }]);
  assert.equal(t.targeting_automation.advantage_audience, 1);
  assert.deepEqual(t.publisher_platforms, ['instagram']);
  assert.deepEqual(t.age_range, [18, 34]);
  assert.deepEqual(t.flexible_spec, [{ interests: [{ id: '600', name: 'DJ' }] }]);
  const fans = buildTargeting(validatePromotion({ ...ok, audience: 'fans' }), 'aud1');
  assert.deepEqual(fans.custom_audiences, [{ id: 'aud1' }]);
  assert.equal(fans.targeting_automation.advantage_audience, 0);
});

test('conjunto y anuncio según el objetivo', () => {
  const now = Date.parse('2026-12-24T00:00:00Z');
  const reach = buildAdSet(validatePromotion(ok), { campaignId: 'c1', currency: 'USD', knownAudienceId: 'a', now });
  assert.equal(reach.optimization_goal, 'REACH');
  assert.equal(reach.daily_budget, 1000);
  assert.equal(reach.end_time, '2026-12-31T00:00:00.000Z');
  assert.equal(reach.frequency_control_specs[0].max_frequency, 2);
  const follow = buildAdSet(validatePromotion({ ...ok, goal: 'follow' }), { campaignId: 'c1', currency: 'USD', knownAudienceId: 'a', now });
  assert.equal(follow.destination_type, 'INSTAGRAM_PROFILE');
  const dl = validatePromotion({ ...ok, goal: 'download', link: 'https://x.com/abc' });
  const creative = buildCreative(dl, { pageId: 'p1', igUserId: 'ig1' });
  assert.equal(creative.source_instagram_media_id, '1789');
  assert.equal(creative.call_to_action.value.link, 'https://x.com/abc');
});

test('resultado según el objetivo', () => {
  const ins = { reach: '500', actions: [{ action_type: 'link_click', value: '12' }, { action_type: 'onsite_conversion.ig_profile_visit', value: '7' }] };
  assert.equal(resultOf('reach', ins).value, 500);
  assert.equal(resultOf('follow', ins).value, 7);
  assert.equal(resultOf('download', ins).value, 12);
});

test('simulado: crear en pausa, listar y activar', async () => {
  assert.equal((await getAdsStatus()).configured, true);
  const created = await createPromotion(ok);
  assert.equal(created.status, 'PAUSED');
  const { promotions } = await listPromotions();
  assert.equal(promotions.length, 1);
  assert.equal(promotions[0].spend, 0);
  const active = await setPromotionStatus(created.id, true);
  assert.equal(active.status, 'ACTIVE');
});

test('intereses retirados: usa el reemplazo que propone Meta', async () => {
  const { replaceDeprecatedInterests } = await import('../src/ads.js');
  const err = { subcode: 1870247, message: 'Please update the targeting spec... Relevant alternative options: [{"deprecated_interest_id":"600315","deprecated_interest_name":"El Reggaeton","alternative_interest_id":"600343","alternative_interest_name":"Reggaeton"},{"deprecated_interest_id":"700","deprecated_interest_name":"Viejo"}]' };
  assert.deepEqual(replaceDeprecatedInterests([{ id: '600315', name: 'El Reggaeton' }, { id: '700', name: 'Viejo' }, { id: '1', name: 'DJ' }], err),
    [{ id: '600343', name: 'Reggaeton' }, { id: '1', name: 'DJ' }]);
  assert.equal(replaceDeprecatedInterests([], { subcode: 1 }), null);
});
