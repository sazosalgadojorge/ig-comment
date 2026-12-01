import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSettings } from '../src/settings.js';

test('configuración: guarda solo campos conocidos con su tipo', () => {
  const s = sanitizeSettings({
    templates: ['hola', 3, 'chao'],
    publicOn: true,
    buttonOn: 'sí',
    buttonTitle: 'x'.repeat(30),
    keywords: 'link, info',
    intervalMin: 5,
    mediaId: '18011162466006968',
    dryRun: false,
    token: 'no debe guardarse',
  });
  assert.deepEqual(s, {
    templates: ['hola', 'chao'],
    publicOn: true,
    buttonTitle: 'x'.repeat(20),
    keywords: 'link, info',
    intervalMin: 5,
    mediaId: '18011162466006968',
  });
});

test('configuración: intervalo fuera de las opciones y entradas inválidas se descartan', () => {
  assert.deepEqual(sanitizeSettings({ intervalMin: 0.1 }), {});
  assert.deepEqual(sanitizeSettings(null), {});
  assert.deepEqual(sanitizeSettings(['a']), {});
  assert.equal(sanitizeSettings({ templates: Array(15).fill('a') }).templates.length, 10);
});
