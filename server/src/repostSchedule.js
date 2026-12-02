// Resubida automática diaria: una vez al día, a la hora elegida, toma el primer reel de la cola que
// las reglas permitan y lo resube como reel de prueba con «gancho + descripción original», usando un
// gancho que ese reel todavía no haya usado. El reel publicado pasa al final de la cola.
// Configuración y último resultado en data/repost-schedule.json; sigue activo después de reiniciar.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { getMe, getMedia, isMock } from './meta.js';
import { getRules, getReposts, getCurrent, startRepost, checkRules, globalBlock, GRADUATIONS } from './reposts.js';

const file = path.join(dataDir, 'repost-schedule.json');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RETRY_MS = HOUR;
const MAX_ATTEMPTS = 3; // errores de Meta o de red en el mismo día antes de dejarlo para mañana
const MAX_QUEUE = 100;
const MAX_HOOKS = 50;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MEDIA_ID = /^[\w-]{1,64}$/;

export const DEFAULTS = { enabled: false, time: '10:00', dryRun: true, graduation: 'MANUAL', queue: [], hooks: [] };

export function timeZone(env = process.env) {
  const tz = (env.REPOST_TZ || 'America/Santiago').trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

// Fecha (AAAA-MM-DD) y minutos desde medianoche en la zona horaria elegida.
export function localNow(now = Date.now(), tz = timeZone()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export function sanitizeSchedule(input) {
  const v = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const strings = (list, max, n) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, max)).filter(Boolean).slice(0, n) : []);
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : DEFAULTS.enabled,
    time: typeof v.time === 'string' && TIME.test(v.time) ? v.time : DEFAULTS.time,
    dryRun: typeof v.dryRun === 'boolean' ? v.dryRun : DEFAULTS.dryRun,
    graduation: GRADUATIONS.includes(v.graduation) ? v.graduation : DEFAULTS.graduation,
    queue: [...new Set(strings(v.queue, 64, MAX_QUEUE).filter((id) => MEDIA_ID.test(id)))],
    hooks: [...new Set(strings(v.hooks, 300, MAX_HOOKS))],
  };
}

export const compose = (hook, caption) => {
  const rest = String(caption || '').trim();
  return (rest ? `${hook}\n\n${rest}` : hook).slice(0, 2200);
};

// Descripción para resubir `original`: prueba los ganchos empezando por el siguiente al último usado
// con este reel. Devuelve { caption } o { reason } con el motivo por el que no se puede.
export function captionFor(original, hooks, entries, rules = getRules(), now = Date.now()) {
  if (!hooks.length) return { reason: 'No hay ganchos: agrega al menos uno.' };
  const used = entries.filter((e) => e.originalId === original.id).length;
  let reason = '';
  for (let i = 0; i < hooks.length; i++) {
    const caption = compose(hooks[(used + i) % hooks.length], original.caption);
    reason = checkRules(original, caption, entries, rules, now);
    if (!reason) return { caption };
    if (!/descripci[oó]n/i.test(reason)) return { reason }; // la regla no depende del gancho: no sirve probar otro
  }
  return { reason: `Ya usó todos los ganchos (${reason}). Agrega ganchos nuevos.` };
}

// ---------- Estado ----------
let state = null; // configuración + { lastDate, retryAt, attempts, last }
let busy = false;

async function load() {
  if (state) return state;
  try {
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    state = { ...sanitizeSchedule(saved), lastDate: saved.lastDate || '', retryAt: saved.retryAt || 0, attempts: saved.attempts || 0, last: saved.last || null };
  } catch {
    state = { ...DEFAULTS, lastDate: '', retryAt: 0, attempts: 0, last: null };
  }
  return state;
}

let queue = Promise.resolve();
function persist() {
  if (isMock()) return Promise.resolve();
  const write = async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(state, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  queue = queue.then(write, write);
  return queue;
}

export function isDue(s, now = Date.now(), tz = timeZone()) {
  if (!s.enabled) return false;
  const { date, minutes } = localNow(now, tz);
  return s.lastDate !== date && minutes >= toMinutes(s.time) && now >= (s.retryAt || 0);
}

function nextRun(s, now = Date.now()) {
  if (!s.enabled) return null;
  const { date, minutes } = localNow(now);
  if (s.lastDate === date) return `mañana a las ${s.time}`;
  if (s.retryAt > now) return `reintento a las ${new Date(s.retryAt).toLocaleTimeString('es-CL', { timeZone: timeZone(), hour: '2-digit', minute: '2-digit' })}`;
  return minutes >= toMinutes(s.time) ? 'en el próximo minuto' : `hoy a las ${s.time}`;
}

export async function getSchedule() {
  const s = await load();
  const { lastDate, retryAt, attempts, ...config } = s;
  // Estado actual de la resubida que inició el programador (puede haber terminado o fallado después).
  const entry = s.last?.key ? (await getReposts()).find((e) => e.key === s.last.key) : null;
  const last = s.last && { ...s.last, ...(entry && { status: entry.status, permalink: entry.permalink, error: entry.error }) };
  return { ...config, last, next: nextRun(s), timeZone: timeZone(), lastDate };
}

export async function saveSchedule(input) {
  const s = await load();
  const wasDry = s.dryRun;
  Object.assign(s, sanitizeSchedule({ ...s, ...input }));
  if (wasDry && !s.dryRun && s.last?.status === 'dry-run') s.lastDate = ''; // lo de hoy fue solo prueba: hoy todavía puede publicar
  await persist();
  return getSchedule();
}

// ---------- Ejecución ----------
const finishRun = (s, today, last, manual) => Object.assign(s, {
  lastDate: manual && s.dryRun ? s.lastDate : today, // «Probar ahora» en Modo prueba no cuenta como la de hoy
  retryAt: 0, attempts: 0, last: { ...last, at: new Date().toISOString() },
});
const retry = (s, at, last) => Object.assign(s, { retryAt: at, last: { ...last, at: new Date().toISOString() } });

async function run({ manual = false } = {}, now = Date.now()) {
  const s = await load();
  const today = localNow(now).date;
  const finish = (st, day, last) => finishRun(st, day, last, manual);
  try {
    if (getCurrent()?.status === 'running') return retry(s, now + 30 * MINUTE, { status: 'waiting', message: 'Había otra resubida en curso; se reintenta en 30 min.' });
    const entries = await getReposts();
    const rules = getRules();
    const block = globalBlock(entries, rules, now);
    if (block) return retry(s, block.freeAt + MINUTE, { status: 'waiting', message: block.reason });
    if (!s.queue.length) return finish(s, today, { status: 'skipped', message: 'La cola está vacía.' });

    const skipped = [];
    for (const id of s.queue) {
      let original;
      try {
        original = await getMedia(id);
      } catch (e) {
        skipped.push({ id, reason: e.status === 404 || e.status === 400 ? 'Ya no existe o no se puede leer.' : e.message });
        continue;
      }
      const pick = captionFor(original, s.hooks, entries, rules, now);
      if (pick.reason) {
        skipped.push({ id, caption: (original.caption || '').slice(0, 60), reason: pick.reason });
        continue;
      }
      const me = await getMe();
      let r;
      try {
        r = await startRepost({ igUserId: me.user_id, originalId: id, caption: pick.caption, graduation: s.graduation, dryRun: s.dryRun });
      } catch (e) {
        if (e.status !== 400) throw e;
        skipped.push({ id, caption: (original.caption || '').slice(0, 60), reason: e.message }); // p. ej. Meta no entrega el video
        continue;
      }
      if (!s.dryRun) s.queue = [...s.queue.filter((x) => x !== id), id]; // al final de la cola
      return finish(s, today, {
        status: s.dryRun ? 'dry-run' : 'started', key: r.key, originalId: id, permalink: original.permalink || '',
        caption: pick.caption, skipped,
      });
    }
    return finish(s, today, { status: 'skipped', message: 'Ningún reel de la cola se puede resubir hoy.', skipped });
  } catch (e) {
    s.attempts = (s.attempts || 0) + 1;
    const last = { status: 'error', message: e.message };
    return s.attempts >= MAX_ATTEMPTS ? finish(s, today, last) : retry(s, now + RETRY_MS, last);
  }
}

async function guarded(fn) {
  if (busy) throw Object.assign(new Error('El programador ya está revisando'), { status: 409 });
  busy = true;
  try {
    await fn();
    await persist();
  } finally {
    busy = false;
  }
  return getSchedule();
}

// «Probar ahora»: corre igual que a la hora programada (con las mismas reglas y el mismo Modo prueba).
export const runScheduleNow = () => guarded(() => run({ manual: true }));

export function startScheduler() {
  const tick = async () => {
    try {
      if (!busy && isDue(await load())) await guarded(() => run());
    } catch (e) {
      console.error(`Resubida automática: ${e.message}`);
    }
  };
  tick();
  return setInterval(tick, MINUTE);
}
