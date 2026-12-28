import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

Object.assign(process.env, { MOCK_META: '0', DATA_DIR: mkdtempSync(path.join(tmpdir(), 'fr-adset-')),
  ADS_ACCESS_TOKEN: 'EAA_fake', META_AD_ACCOUNT_ID: '123', META_PAGE_ID: '34', IG_USER_ID: '56' });
const { createPromotion, listPromotions, setPromotionStatus } = await import('../src/ads.js');
const input = { mediaId: '1789', audience: 'new', goal: 'reach', daily: 5, days: 4, countries: ['CL'], activate: true };
let failure;
let calls;
globalThis.fetch = async (url, opts) => {
  const name = url.pathname.split('/').pop();
  calls.push({ name, method: opts.method, body: opts.body && JSON.parse(opts.body) });
  if (name === 'adcreatives' && failure) return Response.json({ error: { error_subcode: failure } }, { status: 400 });
  if (name === 'act_123') return Response.json({ currency: 'USD', account_status: 1 });
  if (name === 'insights') return Response.json({ data: [] });
  return Response.json({ id: name + '-1', effective_status: 'PAUSED' });
};

test('1885183 conserva ambos niveles en pausa incluso con activación solicitada', async () => {
  calls = [];
  failure = 1885183;
  const saved = await createPromotion(input);
  assert.equal(saved.needsAd, true);
  assert.equal(saved.status, 'PAUSED');
  assert.equal(saved.activate, false);
  assert.equal(calls.find((c) => c.name === 'campaigns').body.status, 'PAUSED');
  assert.equal(calls.find((c) => c.name === 'adsets').body.status, 'PAUSED');
  assert.ok(!calls.some((c) => c.method === 'DELETE' || c.body?.status === 'ACTIVE'));
  const [row] = (await listPromotions()).promotions;
  assert.equal(row.adsetId, saved.adsetId);
  assert.equal(row.accountId, 'act_123');
  assert.equal(row.needsAd, true);
  await assert.rejects(setPromotionStatus(saved.id, true), { status: 409 });
});

test('un error distinto elimina la campaña incompleta', async () => {
  calls = [];
  failure = 123;
  await assert.rejects(createPromotion(input), { status: 400 });
  assert.equal(calls.at(-1).method, 'DELETE');
});

test('solo activa después de crear el anuncio y si se solicitó', async () => {
  failure = null;
  for (const activate of [false, true]) {
    calls = [];
    const saved = await createPromotion({ ...input, activate });
    assert.equal(saved.status, activate ? 'ACTIVE' : 'PAUSED');
    const changes = calls.slice(calls.findIndex((c) => c.name === 'ads') + 1).filter((c) => c.body?.status === 'ACTIVE');
    assert.deepEqual(changes.map((c) => c.name), activate ? ['adsets-1', 'campaigns-1'] : ['adsets-1']);
  }
});
