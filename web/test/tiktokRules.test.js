import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tiktokProblems } from '../src/tiktokRules.js';

const base = { video: { status: 'ready', duration: 30 }, privacy: 'SELF_ONLY', disclose: false, yourBrand: false, branded: false, title: '', maxDuration: 600 };

test('TikTok: sin problemas con un video corto y privacidad elegida', () => {
  assert.deepEqual(tiktokProblems(base), []);
});

test('TikTok: video más largo de lo que permite la cuenta y descripción muy larga', () => {
  const p = tiktokProblems({ ...base, video: { status: 'ready', duration: 700 }, title: 'x'.repeat(2201) });
  assert.equal(p.length, 2);
  assert.match(p[0], /700 s.*600 s/);
  assert.match(p[1], /2201/);
});

test('TikTok: divulgación sin marcar nada, y contenido de marca en «Solo yo»', () => {
  assert.match(tiktokProblems({ ...base, disclose: true })[0], /promociona/);
  assert.match(tiktokProblems({ ...base, disclose: true, branded: true })[0], /no puede ser privado/);
  assert.deepEqual(tiktokProblems({ ...base, disclose: true, branded: true, privacy: 'PUBLIC_TO_EVERYONE' }), []);
  assert.deepEqual(tiktokProblems({ ...base, disclose: true, yourBrand: true }), []);
});
