import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesKeywords, parseKeywords } from '../src/comments.js';
import { fillTemplate, parseMessages, pickVariant } from '../src/messages.js';
import { pickNew, adaptiveInterval } from '../src/automation.js';

process.env.MOCK_META = '1'; // los envíos de abajo usan la simulación; nada llega a Meta
const { createJob } = await import('../src/jobs.js');

const NOW = Date.parse('2026-12-01T12:00:00Z');
const at = (ms) => new Date(NOW + ms).toISOString();

test('palabra clave: contiene alguna, sin mayúsculas ni tildes', () => {
  assert.deepEqual(parseKeywords(' Link, INFORMACIÓN ,, '), ['link', 'informacion']);
  assert.equal(matchesKeywords({ text: 'Pásame el LINK porfa' }, 'link'), true);
  assert.equal(matchesKeywords({ text: 'quiero informacion' }, ['Información']), true);
  assert.equal(matchesKeywords({ text: 'qué temazo' }, 'link, info'), false);
  assert.equal(matchesKeywords({ text: 'lo que sea' }, ''), true);
});

test('palabra clave: GIF/sticker dependen solo de includeMedia', () => {
  assert.equal(matchesKeywords({}, 'link', true), true);
  assert.equal(matchesKeywords({}, 'link', false), false);
  assert.equal(matchesKeywords({ text: ' ' }, '', false), false);
});

test('variantes: se reemplaza {username} y se elige una de la lista', () => {
  assert.equal(fillTemplate('Hola {username}! {username}', 'ana'), 'Hola ana! ana');
  assert.equal(fillTemplate('Hola {username}', undefined), 'Hola ');
  assert.equal(pickVariant(['a', 'b', 'c'], () => 0), 'a');
  assert.equal(pickVariant(['a', 'b', 'c'], () => 0.99), 'c');
});

test('validación de mensajes', () => {
  assert.deepEqual(parseMessages({ template: ' hola ' }), { mode: 'dm', templates: ['hola'], publicReplies: [], button: null });
  assert.deepEqual(parseMessages({ templates: ['a', '', '  ', 'b'], publicReplies: ['¡Te escribí! 📩', ''] }), {
    mode: 'dm',
    templates: ['a', 'b'],
    publicReplies: ['¡Te escribí! 📩'],
    button: null,
  });
  assert.ok(parseMessages({ templates: ['', ' '] }).error);
  assert.ok(parseMessages({ templates: ['x'.repeat(1001)] }).error);
  assert.ok(parseMessages({ templates: ['ok'], publicReplies: ['x'.repeat(301)] }).error);
  assert.ok(parseMessages({ templates: Array(11).fill('x') }).error);
});

test('solo responder: basta la respuesta pública; el DM y el botón se ignoran', () => {
  assert.deepEqual(parseMessages({ mode: 'reply', templates: [''], publicReplies: [' ¡Gracias! ', ''], button: { title: 'x', url: 'mal' } }), {
    mode: 'reply', templates: [], publicReplies: ['¡Gracias!'], button: null,
  });
  assert.ok(parseMessages({ mode: 'reply', templates: ['hola'], publicReplies: [] }).error);
});

test('automático solo responder: sin límite de 7 días ni de usuario; no repite lo ya respondido', () => {
  const comments = [
    { id: 'ya-dm', username: 'fran', text: 'link', timestamp: at(1000) },
    { id: 'respondido', username: 'ana', text: 'link', timestamp: at(2000) },
    { id: 'otro-de-ana', username: 'ana', text: 'link', timestamp: at(3000) },
  ];
  const log = { 'ya-dm': { username: 'fran', status: 'sent' }, respondido: { username: 'ana', status: 'replied', publicReply: 'sent' } };
  const cfg = { since: NOW, seen: new Set(), keywords: [], includeMedia: true, mode: 'reply' };
  assert.deepEqual(pickNew(comments, log, cfg, NOW + 10 * 24 * 3600 * 1000).map((c) => c.id), ['ya-dm', 'otro-de-ana']);
});

test('automático: solo nuevos, no vistos, elegibles y que pasen el filtro', () => {
  const comments = [
    { id: 'viejo', username: 'ana', text: 'link', timestamp: at(-60000) },
    { id: 'visto', username: 'luis', text: 'link', timestamp: at(1000) },
    { id: 'nuevo', username: 'sofia', text: 'el link!', timestamp: at(2000) },
    { id: 'otra-palabra', username: 'pedro', text: 'temazo', timestamp: at(3000) },
    { id: 'gif', username: 'nico', timestamp: at(4000) },
    { id: 'ya-recibio', username: 'Fran', text: 'link', timestamp: at(5000) },
    { id: 'repetido', username: 'sofia', text: 'link otra vez', timestamp: at(6000) },
  ];
  const log = { antes: { username: 'fran', status: 'sent' } };
  const cfg = { since: NOW, seen: new Set(['visto']), keywords: ['link'], includeMedia: true };
  assert.deepEqual(pickNew(comments, log, cfg, NOW + 10000).map((c) => c.id), ['nuevo', 'gif']);
  assert.deepEqual(pickNew(comments, log, { ...cfg, includeMedia: false }, NOW + 10000).map((c) => c.id), ['nuevo']);
});

test('automático: un usuario cuyo comentario viejo nunca recibió mensaje sí recibe por el nuevo', () => {
  const comments = [
    { id: 'antes', username: 'ana', text: 'link', timestamp: at(-60000) },
    { id: 'despues', username: 'ana', text: 'link', timestamp: at(1000) },
  ];
  const cfg = { since: NOW, seen: new Set(), keywords: [], includeMedia: true };
  assert.deepEqual(pickNew(comments, {}, cfg, NOW + 2000).map((c) => c.id), ['despues']);
});

const item = (id, username) => ({ id, username, timestamp: new Date().toISOString() });

test('envío (simulado): DM con variante y luego respuesta pública', async () => {
  const job = createJob({
    igUserId: '1', items: [item('a1', 'ana')], templates: ['Hola {username}'], publicReplies: ['¡Listo {username}!'], dryRun: false,
  });
  await job.promise;
  assert.equal(job.status, 'finished');
  assert.deepEqual([job.sent, job.publicSent, job.failed], [1, 1, 0]);
  assert.equal(job.results[0].message, 'Hola ana');
  assert.equal(job.results[0].reply, '¡Listo ana!');
  assert.equal(job.results[0].publicReply, 'sent');
});

test('envío (simulado): si el DM falla no se publica la respuesta pública', async () => {
  const job = createJob({ igUserId: '1', items: [item('mock_c_13', 'x')], templates: ['hola'], publicReplies: ['listo'], dryRun: false });
  await job.promise;
  assert.deepEqual([job.sent, job.failed, job.publicSent], [0, 1, 0]);
  assert.equal(job.results[0].publicReply, undefined);
});

test('envío (simulado): si falla la respuesta pública, el DM cuenta como enviado', async () => {
  const job = createJob({ igUserId: '1', items: [item('mock_c_21', 'x')], templates: ['hola'], publicReplies: ['listo'], dryRun: false });
  await job.promise;
  assert.deepEqual([job.sent, job.publicFailed], [1, 1]);
  assert.equal(job.results[0].status, 'sent');
  assert.match(job.results[0].error, /Respuesta pública/);
});

test('envío (simulado): dos lotes a la vez no le escriben dos veces al mismo comentario ni usuario', async () => {
  const a = createJob({ igUserId: '1', items: [item('c1', 'ana')], templates: ['hola'], dryRun: false });
  const b = createJob({ igUserId: '1', items: [item('c1', 'ana'), item('c2', 'ANA')], templates: ['hola'], dryRun: false });
  await Promise.all([a.promise, b.promise]);
  assert.equal(a.sent + b.sent, 1);
  assert.equal(b.skipped, 2);
});

test('modo prueba: no envía y muestra el mensaje que saldría', async () => {
  const job = createJob({ igUserId: '1', items: [item('d1', 'luis')], templates: ['Hola {username}'], publicReplies: ['📩'], dryRun: true });
  await job.promise;
  assert.equal(job.results[0].status, 'dry-run');
  assert.equal(job.results[0].message, 'Hola luis');
  assert.equal(job.results[0].reply, '📩');
  assert.equal(job.publicSent, 0);
});

test('botón: validación de título y URL', () => {
  const ok = parseMessages({ templates: ['hola'], button: { title: ' Ver link ', url: 'https://doblesmusic.com/x' } });
  assert.deepEqual(ok.button, { title: 'Ver link', url: 'https://doblesmusic.com/x' });
  assert.ok(parseMessages({ templates: ['hola'], button: { title: '', url: 'https://a.com' } }).error);
  assert.ok(parseMessages({ templates: ['hola'], button: { title: 'x'.repeat(21), url: 'https://a.com' } }).error);
  assert.ok(parseMessages({ templates: ['hola'], button: { title: 'Ver', url: 'http://a.com' } }).error);
  assert.ok(parseMessages({ templates: ['hola'], button: { title: 'Ver', url: 'no es url' } }).error);
  assert.ok(parseMessages({ templates: ['x'.repeat(641)], button: { title: 'Ver', url: 'https://a.com' } }).error);
});

test('botón: forma de la plantilla que se manda a Meta', async () => {
  const { buildMessage } = await import('../src/meta.js');
  assert.deepEqual(buildMessage('hola'), { text: 'hola' });
  assert.deepEqual(buildMessage('hola', { title: 'Ver link', url: 'https://a.com/' }), {
    attachment: {
      type: 'template',
      payload: { template_type: 'button', text: 'hola', buttons: [{ type: 'web_url', url: 'https://a.com/', title: 'Ver link' }] },
    },
  });
});

test('envío (simulado): con botón sale como botón; si Meta lo rechaza, como texto', async () => {
  const button = { title: 'Ver link', url: 'https://a.com/' };
  const job = createJob({ igUserId: '1', items: [item('b1', 'ana'), item('mock_c_5', 'luis')], templates: ['hola'], button, dryRun: false });
  await job.promise;
  assert.equal(job.sent, 2);
  assert.deepEqual(job.results.map((r) => r.format), ['button', 'text-fallback']);
});

test('envío: si Meta dice que el comentario ya tiene respuesta, cuenta como hecho y no como fallo', async () => {
  const { alreadyReplied } = await import('../src/jobs.js');
  assert.equal(alreadyReplied(new Error('(#-1) The comment you are trying to reply to, already has a reply.')), true);
  assert.equal(alreadyReplied(new Error('(#4) Application request limit reached')), false);
});

test('límite de Meta: se reconoce para pausar el automático en vez de apagarlo', async () => {
  const { isRateLimit, isFatal } = await import('../src/jobs.js');
  for (const e of [{ code: 4 }, { code: 17 }, { code: 32 }, { code: 613 }, { code: 80002 }, { status: 429 }]) {
    assert.equal(isRateLimit(e), true, JSON.stringify(e));
    assert.equal(isFatal(e), true); // un envío manual igual se corta
  }
  assert.equal(isRateLimit({ code: 190 }), false); // token vencido: eso sí detiene el automático
  assert.equal(isFatal({ code: 190 }), true);
  assert.equal(isRateLimit({ code: 100, status: 400 }), false);
});

test('envío solo responder (simulado): publica la respuesta y no manda DM', async () => {
  const job = createJob({ igUserId: '1', items: [item('r1', 'ana'), item('mock_c_21', 'luis')], mode: 'reply', templates: [], publicReplies: ['¡Gracias {username}!'], dryRun: false });
  await job.promise;
  assert.equal(job.status, 'finished');
  assert.deepEqual([job.sent, job.failed, job.publicFailed], [1, 1, 0]);
  assert.deepEqual(job.results.map((r) => [r.status, r.message]), [['replied', undefined], ['failed', undefined]]);
  assert.equal(job.results[0].reply, '¡Gracias ana!');
});

test('adaptiveInterval: revisa más espaciado mientras más tiempo pasa sin comentarios', () => {
  const H = 3600 * 1000, MIN = 60000, now = 1e12;
  assert.equal(adaptiveInterval(MIN, now - 1 * H, now), MIN);
  assert.equal(adaptiveInterval(MIN, now - 12 * H, now), 5 * MIN);
  assert.equal(adaptiveInterval(MIN, now - 3 * 24 * H, now), 15 * MIN);
  assert.equal(adaptiveInterval(MIN, now - 30 * 24 * H, now), 30 * MIN);
  assert.equal(adaptiveInterval(10 * MIN, now - 12 * H, now), 10 * MIN); // nunca baja del elegido
  assert.equal(adaptiveInterval(MIN, now + H, now), MIN); // reloj adelantado: cuenta como activo
});
