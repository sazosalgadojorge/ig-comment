import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeConfig, sanitizeSettings } from '../src/settings.js';

test('configuración: guarda solo campos conocidos con su tipo', () => {
  const s = sanitizeConfig({
    templates: ['hola', 3, 'chao'],
    publicOn: true,
    buttonOn: 'sí',
    buttonTitle: 'x'.repeat(30),
    keywords: 'link, info',
    intervalMin: 5,
    dryRun: false,
    token: 'no debe guardarse',
  });
  assert.deepEqual(s, {
    templates: ['hola', 'chao'],
    publicOn: true,
    buttonTitle: 'x'.repeat(20),
    keywords: 'link, info',
    intervalMin: 5,
  });
});

test('configuración: intervalo fuera de las opciones y entradas inválidas se descartan', () => {
  assert.deepEqual(sanitizeConfig({ intervalMin: 0.1 }), {});
  assert.deepEqual(sanitizeSettings(null), { reels: {} });
  assert.deepEqual(sanitizeSettings(['a']), { reels: {} });
  assert.equal(sanitizeConfig({ templates: Array(15).fill('a') }).templates.length, 10);
});

test('configuración por reel: ids inválidos se descartan y el formato viejo queda como punto de partida', () => {
  const s = sanitizeSettings({ mediaId: '123', reels: { 123: { keywords: 'link' }, '../x': { keywords: 'no' }, 456: 'no' } });
  assert.deepEqual(s, { mediaId: '123', reels: { 123: { keywords: 'link' } } });
  assert.deepEqual(sanitizeSettings({ mediaId: '123', keywords: 'info', templates: ['hola'] }), {
    mediaId: '123',
    reels: {},
    defaults: { keywords: 'info', templates: ['hola'] },
  });
});
