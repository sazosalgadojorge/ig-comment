import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withReelAudience, matchesReelAudience } from '../src/reelAudience.js';

const reel = {
  kind: 'reel', caption: 'Adelanto', items: [{ file: 'video.mp4' }], coverFile: 'portada.jpg',
  when: 'later', scheduledLocal: '2027-01-10T12:30', campaignId: 'single',
};

test('cambiar en la revisión conserva video, portada y horario sin enviar feed ni respuestas para una prueba', () => {
  const normal = { ...reel, shareToFeed: true, automation: { dryRun: false } };
  const manual = withReelAudience(normal, 'MANUAL', true);
  assert.deepEqual(manual, { ...reel, graduation: 'MANUAL' });
  assert.equal(normal.shareToFeed, true);
  assert.equal(normal.automation.dryRun, false);
  assert.equal(matchesReelAudience(manual, normal), false);
  assert.equal(matchesReelAudience(manual, manual), true);
  assert.equal(matchesReelAudience(manual, { ...manual, shareToFeed: true }), false);
  assert.equal(matchesReelAudience(manual, { ...manual, automation: {} }), false);
  assert.equal(matchesReelAudience(manual, null), false);
});

test('la estrategia automática requiere confirmación explícita y volver a normal no reactiva respuestas', () => {
  const manual = withReelAudience(reel, 'MANUAL', true);
  const byPerformance = withReelAudience(manual, 'SS_PERFORMANCE', false);
  assert.equal(matchesReelAudience(byPerformance, manual), false);
  assert.equal(matchesReelAudience(byPerformance, byPerformance), true);
  const reelsOnly = withReelAudience(byPerformance, '', false);
  assert.deepEqual(reelsOnly, { ...reel, shareToFeed: false });
  assert.equal(matchesReelAudience(reelsOnly, byPerformance), false);
  assert.equal(matchesReelAudience(reelsOnly, { ...reelsOnly, shareToFeed: true }), false);
  assert.equal(matchesReelAudience(reelsOnly, reelsOnly), true);
});
