// Envío automático estilo ManyChat: revisa cada publicación activada cada X minutos y responde
// a los comentarios nuevos que cumplen las reglas. Puede haber uno por publicación a la vez.
// Los activos quedan en data/automation.json; al reiniciar el servidor solo se reactivan si
// RESUME_AUTOMATION=1 (pensado para Railway).
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { listComments, getMe, isMock } from './meta.js';
import { getLog, dataDir } from './store.js';
import { annotateComments, matchesKeywords, eligibleFor } from './comments.js';
import { createJob, cancelJob, isFatal, isRateLimit } from './jobs.js';

const MAX_RECENT = 50;
export const MAX_AUTOMATIONS = 30; // cada uno consulta a Meta en cada revisión: con muchos activos conviene un intervalo de 5–10 min
const RATE_LIMIT_WAIT_MS = 15 * 60 * 1000; // si Meta limita las llamadas, se espera esto antes de volver a revisar
const RESUME_RETRY_MS = 2 * 60 * 1000;
const RESUME_ATTEMPTS = 15; // cada uno consulta a Meta en cada revisión: más sube el riesgo del límite de llamadas
const automations = new Map(); // mediaId → automático

// Solo comentarios creados desde que se activó, que no se hayan visto y que pasen el filtro.
// Los duplicados se calculan solo entre los nuevos: el registro ya cubre a quien recibió antes.
export function pickNew(comments, log, { mediaId, since, seen, keywords, includeMedia, mode }, now = Date.now()) {
  const fresh = comments.filter((c) => new Date(c.timestamp).getTime() >= since && !seen.has(c.id));
  return annotateComments(fresh, log, now, mediaId).filter((c) => eligibleFor(c, mode) && matchesKeywords(c, keywords, includeMedia));
}

// Intervalo según la última actividad (comentario más nuevo o activación): las publicaciones con
// movimiento se revisan al ritmo elegido y las quietas más espaciado, para gastar menos llamadas a Meta.
// Nunca baja del intervalo elegido; un comentario nuevo lo vuelve a acelerar en la revisión siguiente.
const HOUR = 3600 * 1000;
const ACTIVITY_STEPS = [[6 * HOUR, 0], [48 * HOUR, 5 * 60000], [7 * 24 * HOUR, 15 * 60000], [Infinity, 30 * 60000]];
export function adaptiveInterval(baseMs, lastActivity, now = Date.now()) {
  const idle = Math.max(0, now - lastActivity);
  const [, floor] = ACTIVITY_STEPS.find(([limit]) => idle < limit);
  return Math.max(baseMs, floor);
}

const newest = (comments, fallback) =>
  comments.reduce((max, c) => Math.max(max, Date.parse(c.timestamp) || 0), fallback);

const view = ({ timer, seen, ...rest }) => rest;

export const getAutomations = () => [...automations.values()].map(view);

const stateFile = path.join(dataDir, 'automation.json');
const CONFIG_KEYS = ['mediaId', 'mode', 'keywords', 'includeMedia', 'templates', 'publicReplies', 'button', 'dryRun', 'intervalMs', 'since', 'status'];

// Solo la configuración de los activos (no contadores ni resultados), en fila y de forma atómica.
let queue = Promise.resolve();
function persist() {
  const write = async () => {
    try {
      const running = [...automations.values()].filter((a) => a.status === 'running');
      const state = { automations: running.map((a) => Object.fromEntries(CONFIG_KEYS.map((k) => [k, a[k]]))) };
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(`${stateFile}.tmp`, JSON.stringify(state, null, 2));
      await fs.rename(`${stateFile}.tmp`, stateFile);
    } catch (e) {
      console.error(`No se pudo guardar el estado del envío automático: ${e.message}`);
    }
  };
  queue = queue.then(write);
  return queue;
}

// Reactiva los automáticos que estaban corriendo antes del reinicio. Conservan `since`, así responden
// también a los comentarios que llegaron mientras el servidor estuvo caído; el registro evita duplicados.
export async function resumeAutomation(attempt = 1) {
  let state;
  try {
    state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
  } catch {
    return [];
  }
  const list = (Array.isArray(state.automations) ? state.automations : [state]) // formato anterior: uno solo
    .filter((a) => a?.status === 'running' && a.mediaId && !automations.has(a.mediaId)) // los que activaste a mano mientras tanto no se tocan
    .slice(0, MAX_AUTOMATIONS);
  if (!list.length) return [];
  let me;
  try {
    me = await getMe();
  } catch (e) {
    // Meta caído o limitando justo al arrancar: el archivo queda intacto y se reintenta.
    if (attempt >= RESUME_ATTEMPTS) throw e;
    console.error(`No se pudo reactivar el envío automático (intento ${attempt} de ${RESUME_ATTEMPTS}): ${e.message}. Reintento en 2 min. El servidor sigue funcionando.`);
    setTimeout(() => resumeAutomation(attempt + 1).catch((err) => console.error(`No se pudo reactivar el envío automático: ${err.message}`)), RESUME_RETRY_MS);
    return [];
  }
  for (const a of list) {
    startAutomation({ ...a, intervalMin: a.intervalMs / 60000, igUserId: me.user_id, ownUsername: me.username });
    console.log(`Envío automático reactivado${a.dryRun ? ' (modo prueba)' : ''} para ${a.mediaId}`);
  }
  return getAutomations();
}

export function automationLimitWarning(mediaId) {
  const active = [...automations.values()].filter((x) => x.status === 'running' && x.mediaId !== mediaId).length;
  return active >= MAX_AUTOMATIONS ? `Ya hay ${MAX_AUTOMATIONS} automáticos activos. Detén alguno antes de activar otro.` : '';
}

export function startAutomation({ igUserId, ownUsername, mediaId, mode = 'dm', keywords, includeMedia, templates, publicReplies, button, dryRun, intervalMin, since }) {
  const warning = automationLimitWarning(mediaId);
  if (warning) throw Object.assign(new Error(warning), { status: 409 });
  stopAutomation(mediaId, { save: false });
  const now = Date.now();
  const a = {
    id: randomUUID(),
    status: 'running',
    mediaId,
    mode: mode === 'reply' ? 'reply' : 'dm',
    keywords,
    includeMedia,
    templates,
    publicReplies,
    button,
    dryRun,
    intervalMs: Math.max(Number(intervalMin) * 60000 || 0, isMock() ? 10000 : 60000),
    since: Number.isFinite(since) ? since : now,
    currentIntervalMs: null,
    lastActivity: null,
    startedAt: new Date(now).toISOString(),
    checks: 0,
    lastCheck: null,
    nextCheck: null,
    sent: 0,
    failed: 0,
    skipped: 0,
    publicSent: 0,
    publicFailed: 0,
    recent: [],
    seen: new Set(),
    igUserId,
    ownUsername,
  };
  automations.set(mediaId, a);
  persist();
  tick(a);
  return view(a);
}

export function stopAutomation(mediaId, { save = true } = {}) {
  const a = automations.get(mediaId);
  if (!a) return false;
  clearTimeout(a.timer);
  if (a.jobId) cancelJob(a.jobId); // corta también el lote en curso
  if (a.status === 'running') a.status = 'stopped';
  a.nextCheck = null;
  if (save) persist();
  return true;
}

export function stopAllAutomations() {
  const ids = [...automations.keys()];
  ids.forEach((id) => stopAutomation(id, { save: false }));
  persist();
  return ids.length;
}

const isCurrent = (a) => automations.get(a.mediaId) === a;

async function tick(a) {
  if (!isCurrent(a) || a.status !== 'running') return;
  let wait = a.intervalMs;
  const pause = (message) => {
    wait = Math.max(wait, RATE_LIMIT_WAIT_MS);
    a.lastError = `Meta limitó las llamadas (${message}). Sigue activo: vuelve a revisar en ${Math.round(wait / 60000)} min.`;
  };
  try {
    const [comments, log] = await Promise.all([listComments(a.mediaId), getLog()]);
    a.checks++;
    a.lastCheck = new Date().toISOString();
    a.lastActivity = newest(comments, Math.max(a.since, Date.parse(a.lastActivity) || 0));
    wait = adaptiveInterval(a.intervalMs, a.lastActivity);
    a.lastActivity = new Date(a.lastActivity).toISOString();
    const items = pickNew(comments, log, a);
    a.lastError = null;
    items.forEach((c) => a.seen.add(c.id)); // no se reintenta: Meta permite un solo mensaje por comentario
    if (items.length) {
      const job = createJob({
        igUserId: a.igUserId,
        mediaId: a.mediaId,
        items: items.map(({ id, username, timestamp }) => ({ id, username, timestamp })),
        mode: a.mode,
        templates: a.templates,
        publicReplies: a.publicReplies,
        button: a.button,
        dryRun: a.dryRun,
        source: 'auto',
      });
      a.jobId = job.id;
      await job.promise;
      for (const k of ['sent', 'failed', 'skipped', 'publicSent', 'publicFailed']) a[k] += job[k];
      a.recent = [...job.results.map((r) => ({ ...r, at: a.lastCheck })), ...a.recent].slice(0, MAX_RECENT);
      if (job.status === 'error' && job.rateLimited) {
        // Los que no alcanzaron a salir (y el que chocó con el límite) se reintentan en la próxima revisión.
        const reached = new Set(job.results.map((r) => r.commentId));
        const last = job.results.at(-1);
        items.forEach((c) => { if (!reached.has(c.id)) a.seen.delete(c.id); });
        if (last?.status === 'failed') a.seen.delete(last.commentId);
        pause(job.error);
      } else if (job.status === 'error') {
        a.status = 'error';
        a.error = job.error;
      }
    }
  } catch (e) {
    a.lastError = e.message;
    // Red caída o Meta sin responder: no detiene nada, se vuelve a revisar en la próxima vuelta.
    if (e.network) a.lastError = `Falló una revisión: ${e.message}. Sigue activo: vuelve a revisar en ${Math.round(wait / 60000)} min.`;
    if (isRateLimit(e)) pause(e.message);
    else if (isFatal(e)) {
      a.status = 'error';
      a.error = `Se detuvo: ${e.message}`;
    }
  }
  if (isCurrent(a) && a.status === 'error') persist(); // detenido por error: no se reactiva al reiniciar
  if (!isCurrent(a) || a.status !== 'running') return;
  a.currentIntervalMs = wait;
  a.nextCheck = new Date(Date.now() + wait).toISOString();
  a.timer = setTimeout(() => tick(a), wait);
}
