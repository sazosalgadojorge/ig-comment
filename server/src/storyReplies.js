// Respuesta automática por DM cuando alguien te menciona en su historia o responde una historia tuya.
// Meta avisa por webhook (campo `messages`): la mención llega como adjunto `story_mention` y la respuesta
// como mensaje con `reply_to.story`. La app solo puede escribirle a esa persona dentro de las 24 h
// siguientes (ventana de mensajería), y aquí además:
//   - viene apagada y, al encenderla, en Modo prueba (registra qué habría enviado, sin enviar);
//   - un aviso repetido de Meta (mismo `mid`) se procesa una sola vez;
//   - a la misma persona no se le vuelve a escribir en `cooldownDays` días, aunque te mencione otra vez;
//   - como mucho `maxPerHour` DMs por hora y una pausa entre cada uno; si Meta limita, se reintenta más tarde.
// Configuración, avisos recientes y a quién se le escribió quedan en data/story-replies.json.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { getMe, sendDirectMessage, getSenderUsername, isMock } from './meta.js';
import { fillTemplate, pickVariant } from './messages.js';
import { parseKeywords, matchesKeywords } from './comments.js';
import { isRateLimit, isFatal } from './jobs.js';

const file = path.join(dataDir, 'story-replies.json');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const WINDOW_MS = DAY - 10 * MINUTE; // margen antes de que cierre la ventana de 24 h
const MAX_EVENTS = 300;
const MAX_VARIANTS = 10;
const MAX_TEXT = 1000; // Meta: hasta 1000 bytes por mensaje
const RATE_LIMIT_WAIT_MS = 15 * MINUTE;
export const COOLDOWNS = [1, 3, 7, 14, 30];

const KIND = { mention: 'mention', reply: 'reply' };

export const DEFAULTS = {
  enabled: false,
  dryRun: true,
  cooldownDays: 7,
  mention: { on: false, templates: ['¡Gracias por mencionarme, {username}! 🙌'] },
  reply: { on: false, templates: ['¡Gracias por responder mi historia! 🙌'], keywords: '' },
};

export const maxPerHour = (env = process.env) => Math.min(Math.max(Number(env.STORY_MAX_PER_HOUR) || 30, 1), 200);

// ---------- Configuración ----------
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const templates = (list, fallback) => {
  if (!Array.isArray(list)) return fallback;
  return list.filter((t) => typeof t === 'string').map((t) => t.trim().slice(0, MAX_TEXT)).filter(Boolean).slice(0, MAX_VARIANTS);
};

export function sanitizeConfig(input) {
  const v = isObject(input) ? input : {};
  const m = isObject(v.mention) ? v.mention : {};
  const r = isObject(v.reply) ? v.reply : {};
  return {
    enabled: bool(v.enabled, DEFAULTS.enabled),
    dryRun: bool(v.dryRun, DEFAULTS.dryRun),
    cooldownDays: COOLDOWNS.includes(v.cooldownDays) ? v.cooldownDays : DEFAULTS.cooldownDays,
    mention: { on: bool(m.on, DEFAULTS.mention.on), templates: templates(m.templates, DEFAULTS.mention.templates) },
    reply: {
      on: bool(r.on, DEFAULTS.reply.on),
      templates: templates(r.templates, DEFAULTS.reply.templates),
      keywords: typeof r.keywords === 'string' ? r.keywords.slice(0, 500) : DEFAULTS.reply.keywords,
    },
  };
}

// Encender un tipo sin ningún mensaje no tiene sentido: se rechaza con un error claro.
export function validateConfig(c) {
  if (c.mention.on && !c.mention.templates.length) return 'Escribe al menos un mensaje para las menciones';
  if (c.reply.on && !c.reply.templates.length) return 'Escribe al menos un mensaje para las respuestas a tus historias';
  return '';
}

// ---------- Webhook ----------
// Firma X-Hub-Signature-256 (HMAC-SHA256 del cuerpo tal cual llegó). Se acepta cualquiera de los secretos
// configurados: con Instagram Login suele ser el «secreto de la app de Instagram», si no, el de la app de Meta.
export function webhookSecrets(env = process.env) {
  return [env.IG_APP_SECRET, env.META_APP_SECRET].map((s) => (s || '').trim()).filter(Boolean);
}

export function verifySignature(rawBody, header, secrets) {
  if (!rawBody || typeof header !== 'string' || !header.startsWith('sha256=') || !secrets.length) return false;
  const given = Buffer.from(header.slice(7), 'hex');
  return secrets.some((secret) => {
    const expected = createHmac('sha256', secret).update(rawBody).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

// Solo menciones en historias y respuestas a historias; los demás mensajes (DMs normales, ecos de lo
// que tú enviaste, reacciones, vistos) se ignoran.
export function parseStoryEvents(body) {
  if (!isObject(body) || body.object !== 'instagram' || !Array.isArray(body.entry)) return [];
  const out = [];
  for (const entry of body.entry) {
    for (const ev of Array.isArray(entry?.messaging) ? entry.messaging : []) {
      const msg = ev?.message;
      const senderId = String(ev?.sender?.id || '');
      if (!isObject(msg) || msg.is_echo || msg.is_deleted || !msg.mid || !senderId) continue;
      if (senderId === String(entry?.id)) continue; // tú mismo
      const mention = Array.isArray(msg.attachments) && msg.attachments.some((a) => a?.type === 'story_mention');
      const story = msg.reply_to?.story;
      if (!mention && !story) continue;
      out.push({
        mid: String(msg.mid).slice(0, 200),
        kind: mention ? KIND.mention : KIND.reply,
        senderId: senderId.slice(0, 64),
        storyId: story?.id ? String(story.id).slice(0, 64) : undefined,
        text: typeof msg.text === 'string' ? msg.text.slice(0, 300) : '',
        timestamp: Number(ev.timestamp) || Date.now(),
      });
    }
  }
  return out;
}

// ---------- Decisión ----------
// Qué hacer con un aviso, sin efectos: { status: 'send' | 'ignored' | 'skipped' | 'wait', reason }.
export function decide(event, { config, users = {}, events = [], sentLastHour = 0, limit = maxPerHour() }, now = Date.now()) {
  const kindCfg = config[event.kind];
  if (events.some((e) => e.mid === event.mid && e !== event)) return { status: 'duplicate', reason: 'Aviso repetido de Meta' };
  if (!config.enabled) return { status: 'ignored', reason: 'Respuestas automáticas apagadas' };
  if (!kindCfg?.on) return { status: 'ignored', reason: event.kind === KIND.mention ? 'Menciones apagadas' : 'Respuestas a historias apagadas' };
  if (now - event.timestamp > WINDOW_MS) return { status: 'skipped', reason: 'Pasaron más de 24 h: Meta ya no deja escribirle' };
  if (event.kind === KIND.reply) {
    const keywords = parseKeywords(kindCfg.keywords);
    if (keywords.length && !matchesKeywords({ text: event.text }, keywords, false)) return { status: 'skipped', reason: 'No tiene la palabra clave' };
  }
  const last = users[event.senderId];
  if (last && now - Date.parse(last) < config.cooldownDays * DAY) {
    return { status: 'skipped', reason: `Ya le escribiste hace menos de ${config.cooldownDays} ${config.cooldownDays === 1 ? 'día' : 'días'}` };
  }
  if (!config.dryRun && sentLastHour >= limit) return { status: 'wait', reason: `Límite de ${limit} DMs por hora: se envía más tarde` };
  return { status: 'send', reason: '' };
}

// ---------- Estado ----------
let state = null; // { config, events: [], users: { igsid: ISO del último DM real } }

async function load() {
  if (state) return state;
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    state = {
      config: sanitizeConfig(raw.config),
      events: Array.isArray(raw.events) ? raw.events.filter(isObject).slice(-MAX_EVENTS) : [],
      users: isObject(raw.users) ? raw.users : {},
    };
  } catch {
    state = { config: sanitizeConfig({}), events: [], users: {} };
  }
  return state;
}

let writing = Promise.resolve();
function persist() {
  const write = async () => {
    const cutoff = Date.now() - 60 * DAY;
    for (const [id, at] of Object.entries(state.users)) if (Date.parse(at) < cutoff) delete state.users[id];
    state.events = state.events.slice(-MAX_EVENTS);
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(state, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  writing = writing.then(write, write);
  return writing;
}

const dryRunUsers = (s) => Object.fromEntries(s.events.filter((e) => e.status === 'dry-run').map((e) => [e.senderId, e.at]));
const sentInLastHour = (s, now = Date.now()) => s.events.filter((e) => e.status === 'sent' && now - Date.parse(e.at) < HOUR).length;

let lastWebhookAt = null;
export function view(s = state) {
  const config = s?.config || sanitizeConfig({});
  const events = (s?.events || []).slice(-50).reverse();
  const count = (st) => (s?.events || []).filter((e) => e.status === st).length;
  return {
    config,
    events,
    totals: { sent: count('sent'), dryRun: count('dry-run'), skipped: count('skipped'), failed: count('failed'), pending: count('pending') },
    limit: maxPerHour(),
    lastWebhookAt,
  };
}

export async function getStoryReplies() {
  return view(await load());
}

export async function saveConfig(input) {
  const s = await load();
  const config = sanitizeConfig({ ...s.config, ...(isObject(input) ? input : {}) });
  const error = validateConfig(config);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  s.config = config;
  await persist();
  return view(s);
}

// ---------- Envío ----------
// Sin el usuario (Meta no lo dio) el mensaje queda sin el hueco: «Gracias {username}!» → «Gracias!».
export const fillMessage = (template, username) => (username
  ? fillTemplate(template, `@${username}`)
  : fillTemplate(template, '').replace(/[ \t]+([!?,.;:])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim());
const inFlight = new Set(); // personas con un DM saliendo ahora, para no escribirles dos veces
let timer = null;

const delayMs = () => Math.max(Number(process.env.SEND_DELAY_MS) || 3000, isMock() ? 0 : 2000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => processQueue().catch((e) => console.error(`Historias: ${e.message}`)), ms);
  timer.unref?.();
}

// Recibe los avisos ya verificados. Responde rápido: el envío sigue en segundo plano.
export async function handleWebhook(body) {
  const s = await load();
  const found = parseStoryEvents(body);
  if (!found.length) return 0;
  lastWebhookAt = new Date().toISOString();
  let added = 0;
  for (const ev of found) {
    if (s.events.some((e) => e.mid === ev.mid)) continue; // Meta reintenta si tardamos: mismo mid, una sola vez
    s.events.push({ ...ev, at: new Date(ev.timestamp).toISOString(), status: 'pending' });
    added++;
  }
  if (added) {
    await persist();
    schedule(0);
  }
  return added;
}

// Una sola pasada a la vez. Si llegan avisos mientras corre, se hace otra pasada al terminar,
// y quien llama espera hasta que la cola quede revisada.
let current = null;
let again = false;
export function processQueue(now = () => Date.now()) {
  if (current) {
    again = true;
    return current;
  }
  current = (async () => {
    do {
      again = false;
      await processOnce(now);
    } while (again);
  })().finally(() => {
    current = null;
  });
  return current;
}

async function processOnce(now) {
  let retryIn = 0;
  try {
    const s = await load();
    for (const ev of s.events.filter((e) => e.status === 'pending')) {
      if (inFlight.has(ev.senderId)) continue;
      // En Modo prueba se cuentan también los «habría enviado», para que el registro muestre lo mismo que
      // pasaría de verdad; pero no se guardan en `users`, así no bloquean los envíos reales después.
      const users = s.config.dryRun ? { ...dryRunUsers(s), ...s.users } : s.users;
      const d = decide(ev, { config: s.config, users, events: s.events, sentLastHour: sentInLastHour(s, now()) }, now());
      if (d.status === 'wait') {
        retryIn = Math.max(retryIn, 10 * MINUTE);
        continue;
      }
      if (d.status !== 'send') {
        Object.assign(ev, { status: d.status === 'duplicate' ? 'skipped' : d.status, reason: d.reason });
        await persist();
        continue;
      }
      const template = pickVariant(s.config[ev.kind].templates);
      if (template.includes('{username}') && !ev.username) {
        ev.username = await getSenderUsername(ev.senderId).catch(() => '');
      }
      const message = fillMessage(template, ev.username);
      if (s.config.dryRun) {
        Object.assign(ev, { status: 'dry-run', message, reason: 'Modo prueba: no se envió' });
        await persist();
        continue;
      }
      inFlight.add(ev.senderId);
      try {
        const me = await getMe();
        await sendDirectMessage(me.user_id, ev.senderId, message);
        const at = new Date(now()).toISOString();
        Object.assign(ev, { status: 'sent', message, sentAt: at, reason: '' });
        s.users[ev.senderId] = at;
      } catch (e) {
        if (isRateLimit(e)) {
          Object.assign(ev, { reason: `Meta limitó las llamadas: se reintenta en ${RATE_LIMIT_WAIT_MS / MINUTE} min` });
          retryIn = Math.max(retryIn, RATE_LIMIT_WAIT_MS);
          await persist();
          break;
        }
        Object.assign(ev, { status: 'failed', reason: e.message });
        if (isFatal(e)) {
          await persist();
          break;
        }
      } finally {
        inFlight.delete(ev.senderId);
      }
      await persist();
      await sleep(delayMs() + (isMock() ? 0 : Math.random() * 1000));
    }
  } catch (e) {
    console.error(`Historias: ${e.message}`);
  }
  if (retryIn) schedule(retryIn);
}

// Al arrancar retoma los avisos que quedaron sin procesar (siguen valiendo si no pasaron 24 h).
export async function startStoryReplies() {
  const s = await load();
  if (s.events.some((e) => e.status === 'pending')) schedule(5000);
}

// Solo para pruebas.
export function _reset() {
  state = null;
  lastWebhookAt = null;
  clearTimeout(timer);
}
