// Envío automático estilo ManyChat: revisa una publicación cada X minutos y responde
// a los comentarios nuevos que cumplen las reglas. Su configuración queda en data/automation.json;
// al reiniciar el servidor solo se reactiva si RESUME_AUTOMATION=1 (pensado para Railway).
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { listComments, getMe, isMock } from './meta.js';
import { getLog, dataDir } from './store.js';
import { annotateComments, matchesKeywords } from './comments.js';
import { createJob, cancelJob, isFatal } from './jobs.js';

const MAX_RECENT = 50;
let current = null;

// Solo comentarios creados desde que se activó, que no se hayan visto y que pasen el filtro.
// Los duplicados se calculan solo entre los nuevos: el registro ya cubre a quien recibió antes.
export function pickNew(comments, log, { since, seen, keywords, includeMedia }, now = Date.now()) {
  const fresh = comments.filter((c) => new Date(c.timestamp).getTime() >= since && !seen.has(c.id));
  return annotateComments(fresh, log, now).filter((c) => c.eligible && matchesKeywords(c, keywords, includeMedia));
}

export function getAutomation() {
  if (!current) return null;
  const { timer, seen, ...rest } = current;
  return rest;
}

const stateFile = path.join(dataDir, 'automation.json');
const CONFIG_KEYS = ['mediaId', 'keywords', 'includeMedia', 'templates', 'publicReplies', 'button', 'dryRun', 'intervalMs', 'since', 'status'];

// Solo la configuración (no contadores ni resultados), escrita de forma atómica.
async function persist(a) {
  try {
    const state = Object.fromEntries(CONFIG_KEYS.map((k) => [k, a[k]]));
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${stateFile}.tmp`, JSON.stringify(state, null, 2));
    await fs.rename(`${stateFile}.tmp`, stateFile);
  } catch (e) {
    console.error(`No se pudo guardar el estado del envío automático: ${e.message}`);
  }
}

// Reactiva el automático que estaba corriendo antes del reinicio. Conserva `since`, así responde
// también a los comentarios que llegaron mientras el servidor estuvo caído; el registro evita duplicados.
export async function resumeAutomation() {
  let state;
  try {
    state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
  } catch {
    return null;
  }
  if (state.status !== 'running') return null;
  const me = await getMe();
  const a = startAutomation({ ...state, intervalMin: state.intervalMs / 60000, igUserId: me.user_id, ownUsername: me.username });
  console.log(`Envío automático reactivado${state.dryRun ? ' (modo prueba)' : ''} para ${state.mediaId}`);
  return a;
}

export function startAutomation({ igUserId, ownUsername, mediaId, keywords, includeMedia, templates, publicReplies, button, dryRun, intervalMin, since }) {
  stopAutomation({ save: false });
  const now = Date.now();
  current = {
    id: randomUUID(),
    status: 'running',
    mediaId,
    keywords,
    includeMedia,
    templates,
    publicReplies,
    button,
    dryRun,
    intervalMs: Math.max(Number(intervalMin) * 60000 || 0, isMock() ? 10000 : 60000),
    since: Number.isFinite(since) ? since : now,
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
  persist(current);
  tick(current);
  return getAutomation();
}

export function stopAutomation({ save = true } = {}) {
  if (!current) return false;
  clearTimeout(current.timer);
  if (current.jobId) cancelJob(current.jobId); // corta también el lote en curso
  if (current.status === 'running') current.status = 'stopped';
  current.nextCheck = null;
  if (save) persist(current);
  return true;
}

async function tick(a) {
  if (a !== current || a.status !== 'running') return;
  try {
    const [comments, log] = await Promise.all([listComments(a.mediaId), getLog()]);
    a.checks++;
    a.lastCheck = new Date().toISOString();
    const items = pickNew(comments, log, a);
    a.lastError = null;
    items.forEach((c) => a.seen.add(c.id)); // no se reintenta: Meta permite un solo mensaje por comentario
    if (items.length) {
      const job = createJob({
        igUserId: a.igUserId,
        mediaId: a.mediaId,
        items: items.map(({ id, username, timestamp }) => ({ id, username, timestamp })),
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
      if (job.status === 'error') {
        a.status = 'error';
        a.error = job.error;
      }
    }
  } catch (e) {
    a.lastError = e.message;
    if (isFatal(e)) {
      a.status = 'error';
      a.error = `Se detuvo: ${e.message}`;
    }
  }
  if (a === current && a.status === 'error') persist(a); // detenido por error: no se reactiva al reiniciar
  if (a !== current || a.status !== 'running') return;
  a.nextCheck = new Date(Date.now() + a.intervalMs).toISOString();
  a.timer = setTimeout(() => tick(a), a.intervalMs);
}
