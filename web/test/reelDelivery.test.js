import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftMessages, testedRule, audience } from '../src/reelDelivery.js';

test('el DM descarta variantes vacías y opciones desactivadas', () => {
  const prefs = { templates: [' ', ' Hola '], publicReplies: ['Listo'], buttonUrl: 'https://' };
  assert.deepEqual(draftMessages(prefs), { mode: 'dm', templates: ['Hola'], publicReplies: [], button: null });
  assert.ok(draftMessages({ ...prefs, buttonOn: true, buttonTitle: 'Ver' }).error);
  assert.ok(draftMessages({ ...prefs, publicOn: true, publicReplies: [' '] }).error);
});

test('responder en público ignora el DM y la respuesta que lo acompaña', () => {
  const msg = draftMessages({ mode: 'reply', commentReplies: ['Gracias'], publicReplies: ['Revisa tu DM'], templates: ['DM'] });
  assert.deepEqual(msg, { mode: 'reply', publicReplies: ['Gracias'], templates: [], button: null });
});

test('pasar a real toma la regla probada sin reutilizar la fecha ni los resultados', () => {
  const rule = { mediaId: 'a', mode: 'dm', templates: ['Hola'], publicReplies: [], button: null, keywords: ['info'], includeMedia: false };
  const auto = { ...rule, intervalMs: 300000, dryRun: true, since: 123, sent: 9, recent: [] };
  assert.deepEqual(testedRule(auto), { ...rule, intervalMin: 5 });
});

test('el resumen aclara qué pasa con los GIF aunque haya un filtro', () => {
  assert.equal(audience({ keywords: ' INFO, link ', includeMedia: true }), 'Comentarios con «info», «link» y cualquier GIF o sticker');
  assert.equal(audience({ keywords: [], includeMedia: false }), 'Todos los comentarios con texto');
});
