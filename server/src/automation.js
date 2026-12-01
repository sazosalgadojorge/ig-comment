// Envío automático estilo ManyChat: revisa una publicación cada X minutos y responde
// a los comentarios nuevos que cumplen las reglas. Vive en memoria: al reiniciar el servidor se detiene.
import { randomUUID } from 'node:crypto';
import { listComments, isMock } from './meta.js';
import { getLog } from './store.js';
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

export function startAutomation({ igUserId, mediaId, keywords, includeMedia, templates, publicReplies, button, dryRun, intervalMin }) {
  stopAutomation();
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
    since: now,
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
  };
  tick(current);
  return getAutomation();
}

export function stopAutomation() {
  if (!current) return false;
  clearTimeout(current.timer);
  if (current.jobId) cancelJob(current.jobId); // corta también el lote en curso
  if (current.status === 'running') current.status = 'stopped';
  current.nextCheck = null;
  return true;
}

async function tick(a) {
  if (a !== current || a.status !== 'running') return;
  try {
    const [comments, log] = await Promise.all([listComments(a.mediaId), getLog()]);
    const items = pickNew(comments, log, a);
    a.checks++;
    a.lastCheck = new Date().toISOString();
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
  if (a !== current || a.status !== 'running') return;
  a.nextCheck = new Date(Date.now() + a.intervalMs).toISOString();
  a.timer = setTimeout(() => tick(a), a.intervalMs);
}
