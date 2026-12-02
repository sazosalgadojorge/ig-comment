import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeConfig, sanitizeSettings, sanitizeMedia } from '../src/settings.js';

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

test('ficha del reel: solo campos conocidos; el mp4 de un video no se guarda como miniatura', () => {
  const s = sanitizeConfig({
    keywords: 'link',
    media: { caption: 'x'.repeat(400), media_type: 'VIDEO', media_url: 'https://cdn/v.mp4', thumbnail_url: 'https://cdn/t.jpg', comments_count: 12.7, token: 'no' },
  });
  assert.deepEqual(s, { keywords: 'link', media: { caption: 'x'.repeat(300), media_type: 'VIDEO', thumbnail_url: 'https://cdn/t.jpg', comments_count: 12 } });
  assert.equal(sanitizeMedia({ media_type: 'IMAGE', media_url: 'https://cdn/i.jpg' }).media_url, 'https://cdn/i.jpg');
  assert.equal(sanitizeMedia({ comments_count: -1 }), undefined);
  assert.equal(sanitizeMedia('no'), undefined);
});
