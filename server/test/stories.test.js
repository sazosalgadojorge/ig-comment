// Historias: avisos de Meta, a quién se le escribe y métricas. Todo con datos simulados (MOCK_META=1):
// nada llega a Meta. DATA_DIR temporal, fijado antes de importar los módulos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'igc-stories-'));
process.env.MOCK_META = '1';
process.env.SEND_DELAY_MS = '0';
const sr = await import('../src/storyReplies.js');
const si = await import('../src/storyInsights.js');
const { parseNavigation, tooFewViewers } = await import('../src/meta.js');

const OWN = '1784000000000000';
const NOW = Date.parse('2026-12-20T15:00:00Z');
const HOUR = 3600 * 1000;

const mention = (mid, sender = '178400001', ts = NOW) => ({
  sender: { id: sender }, recipient: { id: OWN }, timestamp: ts,
  message: { mid, attachments: [{ type: 'story_mention', payload: { url: 'https://cdn.example/x' } }] },
});
const storyReply = (mid, text, sender = '178400002', ts = NOW) => ({
  sender: { id: sender }, recipient: { id: OWN }, timestamp: ts,
  message: { mid, text, reply_to: { story: { id: 'st1', url: 'https://cdn.example/s' } } },
});
const body = (...messaging) => ({ object: 'instagram', entry: [{ id: OWN, time: NOW, messaging }] });

test('webhook: firma válida con cualquiera de los secretos; inválida o sin secreto, rechazada', () => {
  const raw = Buffer.from(JSON.stringify(body(mention('m1'))));
  const sig = (secret) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
  assert.equal(sr.verifySignature(raw, sig('ig'), ['meta', 'ig']), true);
  assert.equal(sr.verifySignature(raw, sig('otro'), ['ig']), false);
  assert.equal(sr.verifySignature(raw, 'sha256=zz', ['ig']), false);
  assert.equal(sr.verifySignature(raw, sig('ig'), []), false);
  assert.equal(sr.verifySignature(raw, undefined, ['ig']), false);
  assert.deepEqual(sr.webhookSecrets({ IG_APP_SECRET: ' a ', META_APP_SECRET: '' }), ['a']);
});

test('webhook: solo menciones y respuestas a historias; ignora ecos, DMs normales y lo tuyo', () => {
  const events = sr.parseStoryEvents(body(
    mention('m1'),
    storyReply('m2', 'Temazo'),
    { sender: { id: '178400003' }, recipient: { id: OWN }, timestamp: NOW, message: { mid: 'm3', text: 'hola' } }, // DM normal
    { sender: { id: OWN }, recipient: { id: '178400003' }, timestamp: NOW, message: { mid: 'm4', is_echo: true, text: 'eco', reply_to: { story: { id: 'x' } } } },
    { sender: { id: OWN }, recipient: { id: OWN }, timestamp: NOW, message: { mid: 'm5', attachments: [{ type: 'story_mention' }] } },
    { sender: { id: '178400009' }, recipient: { id: OWN }, timestamp: NOW, reaction: { mid: 'm6' } },
  ));
  assert.deepEqual(events.map((e) => [e.mid, e.kind, e.senderId]), [['m1', 'mention', '178400001'], ['m2', 'reply', '178400002']]);
  assert.equal(events[1].text, 'Temazo');
  assert.equal(events[1].storyId, 'st1');
  assert.deepEqual(sr.parseStoryEvents({ object: 'page', entry: [] }), []);
  assert.deepEqual(sr.parseStoryEvents(null), []);
});

test('configuración: viene apagada y en prueba; descarta lo desconocido; no deja encender sin mensaje', () => {
  const d = sr.sanitizeConfig(null);
  assert.equal(d.enabled, false);
  assert.equal(d.dryRun, true);
  assert.equal(d.mention.on, false);
  assert.equal(d.reply.on, false);
  const c = sr.sanitizeConfig({ enabled: true, cooldownDays: 99, token: 'x', mention: { on: true, templates: ['  hola ', '', 5] } });
  assert.equal(c.cooldownDays, 7);
  assert.equal(c.token, undefined);
  assert.deepEqual(c.mention.templates, ['hola']);
  assert.match(sr.validateConfig({ ...c, mention: { on: true, templates: [] } }), /menciones/);
  assert.equal(sr.validateConfig({ ...c, reply: { ...c.reply, on: false, templates: [] } }), '');
});

test('decisión: apagado, ventana de 24 h, palabra clave, días sin repetir y límite por hora', () => {
  const config = sr.sanitizeConfig({ enabled: true, dryRun: false, cooldownDays: 7, mention: { on: true }, reply: { on: true, keywords: 'link' } });
  const ev = { mid: 'a', kind: 'mention', senderId: 'u1', timestamp: NOW, text: '' };
  assert.equal(sr.decide(ev, { config }, NOW).status, 'send');
  assert.equal(sr.decide(ev, { config: { ...config, enabled: false } }, NOW).status, 'ignored');
  assert.equal(sr.decide(ev, { config: { ...config, mention: { ...config.mention, on: false } } }, NOW).status, 'ignored');
  assert.match(sr.decide(ev, { config }, NOW + 24 * HOUR).reason, /24 h/);
  const reply = { ...ev, kind: 'reply', text: 'Pasa el LÍNK porfa' };
  assert.equal(sr.decide(reply, { config }, NOW).status, 'send'); // sin importar mayúsculas ni tildes
  assert.match(sr.decide({ ...reply, text: '🔥' }, { config }, NOW).reason, /palabra clave/);
  const users = { u1: new Date(NOW - 3 * 24 * HOUR).toISOString() };
  assert.match(sr.decide(ev, { config, users }, NOW).reason, /menos de 7 días/);
  assert.equal(sr.decide(ev, { config: { ...config, cooldownDays: 1 }, users }, NOW).status, 'send');
  assert.equal(sr.decide(ev, { config, sentLastHour: 30, limit: 30 }, NOW).status, 'wait');
  assert.equal(sr.decide(ev, { config: { ...config, dryRun: true }, sentLastHour: 30, limit: 30 }, NOW).status, 'send'); // la prueba no gasta cupo
});

test('envío: Meta repite el aviso y la persona te menciona dos veces, pero recibe un solo DM', async () => {
  sr._reset();
  await sr.saveConfig({ enabled: true, dryRun: false, mention: { on: true, templates: ['Gracias {username}!'] }, reply: { on: true, templates: ['¡Gracias!'] } });
  const now = Date.now();
  assert.equal(await sr.handleWebhook(body(mention('d1', '178400100', now))), 1);
  assert.equal(await sr.handleWebhook(body(mention('d1', '178400100', now))), 0); // mismo mid: reintento de Meta
  await sr.handleWebhook(body(mention('d2', '178400100', now))); // otra mención de la misma persona
  await sr.processQueue();
  const v = await sr.getStoryReplies();
  const byMid = Object.fromEntries(v.events.map((e) => [e.mid, e]));
  assert.equal(byMid.d1.status, 'sent');
  assert.equal(byMid.d1.message, 'Gracias @fan_0100!');
  assert.equal(byMid.d2.status, 'skipped');
  assert.match(byMid.d2.reason, /Ya le escribiste/);
  assert.equal(v.totals.sent, 1);
});

test('envío: en Modo prueba no envía ni bloquea a la persona para cuando lo actives', async () => {
  sr._reset();
  await sr.saveConfig({ dryRun: true });
  const now = Date.now();
  await sr.handleWebhook(body(storyReply('p1', 'hola', '178400200', now)));
  await sr.processQueue();
  await sr.handleWebhook(body(storyReply('p1b', 'otra', '178400200', now))); // en prueba también se ve que no repite
  await sr.processQueue();
  let v = await sr.getStoryReplies();
  assert.equal(v.events.find((e) => e.mid === 'p1').status, 'dry-run');
  assert.equal(v.events.find((e) => e.mid === 'p1b').status, 'skipped');
  await sr.saveConfig({ dryRun: false });
  await sr.handleWebhook(body(storyReply('p2', 'hola', '178400200', now)));
  await sr.processQueue();
  v = await sr.getStoryReplies();
  assert.equal(v.events.find((e) => e.mid === 'p2').status, 'sent');
});

test('envío: si Meta falla queda como fallido con el motivo y no frena a los demás', async () => {
  sr._reset();
  const now = Date.now();
  await sr.handleWebhook(body(mention('f1', '178400313', now), mention('f2', '178400314', now))); // ...13: error simulado
  await sr.processQueue();
  const v = await sr.getStoryReplies();
  const byMid = Object.fromEntries(v.events.map((e) => [e.mid, e]));
  assert.equal(byMid.f1.status, 'failed');
  assert.match(byMid.f1.reason, /simulado/);
  assert.equal(byMid.f2.status, 'sent');
});

test('envío: apagado solo registra el aviso, sin escribirle a nadie', async () => {
  sr._reset();
  await sr.saveConfig({ enabled: false });
  await sr.handleWebhook(body(mention('o1', '178400400', Date.now())));
  await sr.processQueue();
  const e = (await sr.getStoryReplies()).events.find((x) => x.mid === 'o1');
  assert.equal(e.status, 'ignored');
  assert.equal(e.message, undefined);
});

test('mensaje: usuario con @ y sin hueco cuando Meta no lo da', () => {
  assert.equal(sr.fillMessage('Gracias {username}!', 'dj'), 'Gracias @dj!');
  assert.equal(sr.fillMessage('Gracias {username}!', ''), 'Gracias!');
  assert.equal(sr.fillMessage('Hola {username}, te escribo', ''), 'Hola, te escribo');
});

test('configuración inválida no se guarda', async () => {
  sr._reset();
  await assert.rejects(sr.saveConfig({ reply: { on: true, templates: ['  '] } }), /respuestas/);
});

test('métricas: desglose de navegación y error de pocas vistas', () => {
  const nav = parseNavigation({ data: [{ name: 'navigation', total_value: { value: 90, breakdowns: [{ results: [
    { dimension_values: ['tap_forward'], value: 50 }, { dimension_values: ['TAP_EXIT'], value: 30 }, { dimension_values: ['tap_back'], value: 10 }, { dimension_values: ['otro'], value: 1 },
  ] }] } }] });
  assert.deepEqual(nav, { tapForward: 50, tapExit: 30, tapBack: 10, total: 90 });
  assert.equal(tooFewViewers({ code: 10 }), true);
  assert.equal(tooFewViewers({ message: '(#10) Not enough viewers for the media to show insights' }), true);
  assert.equal(tooFewViewers({ code: 100 }), false);
  assert.deepEqual(si.summarize({ metrics: { reach: 200 }, navigation: { tapExit: 30, tapForward: 50 } }).exitRate, 15);
  assert.equal(si.summarize({ metrics: {}, navigation: {} }).exitRate, null);
});

test('métricas: la captura guarda cada historia activa y viene apagada', async () => {
  si._reset();
  let v = await si.getStoryInsightsView();
  assert.equal(v.enabled, false);
  v = await si.setCapture(true);
  assert.equal(v.enabled, true);
  assert.equal(v.stories.length, 3);
  assert.ok(v.stories.every((s) => s.metrics.reach > 0 && s.navigation.tapExit >= 0 && s.active));
  assert.ok(Date.parse(v.stories[0].timestamp) > Date.parse(v.stories[2].timestamp)); // la más nueva primero
  await si.setCapture(false);
  si._reset();
});
