// Envío en segundo plano, de a un mensaje, con pausa entre cada uno.
import { randomUUID } from 'node:crypto';
import { sendPrivateReply, isMock } from './meta.js';
import { record } from './store.js';

const WINDOW_MS = 7 * 24 * 3600 * 1000 - 30 * 60 * 1000; // 7 días menos 30 min de margen
export const isExpired = (timestamp) => Date.now() - new Date(timestamp).getTime() > WINDOW_MS;

const jobs = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function getJob(id) {
  return jobs.get(id);
}

export function createJob({ igUserId, items, template, dryRun }) {
  const job = {
    id: randomUUID(),
    status: 'running',
    dryRun,
    total: items.length,
    done: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    results: [],
    cancel: false,
  };
  jobs.set(job.id, job);
  run(job, { igUserId, items, template }).catch((e) => {
    job.status = 'error';
    job.error = e.message;
  });
  return job;
}

export function cancelJob(id) {
  const job = jobs.get(id);
  if (job) job.cancel = true;
  return job;
}

async function run(job, { igUserId, items, template }) {
  const delay = Math.max(Number(process.env.SEND_DELAY_MS) || 3000, isMock() ? 0 : 2000);
  for (const item of items) {
    if (job.cancel) {
      job.status = 'cancelled';
      return;
    }
    const base = { commentId: item.id, username: item.username };
    if (isExpired(item.timestamp)) {
      job.skipped++;
      job.results.push({ ...base, status: 'skipped', error: 'Pasaron más de 7 días' });
    } else if (job.dryRun) {
      job.sent++;
      job.results.push({ ...base, status: 'dry-run' });
    } else {
      const text = template.replaceAll('{username}', item.username || '');
      try {
        await sendPrivateReply(igUserId, item.id, text);
        job.sent++;
        job.results.push({ ...base, status: 'sent' });
        if (!isMock()) await record(item.id, { username: item.username, status: 'sent', at: new Date().toISOString() });
      } catch (e) {
        job.failed++;
        job.results.push({ ...base, status: 'failed', error: e.message });
        if (!isMock()) await record(item.id, { username: item.username, status: 'failed', error: e.message, at: new Date().toISOString() });
        // Si Meta nos limita o rechaza el token, no seguimos insistiendo.
        if (e.status === 401 || e.status === 429 || e.code === 4 || e.code === 190) {
          job.status = 'error';
          job.error = `Se detuvo el envío: ${e.message}`;
          job.done++;
          return;
        }
      }
      if (!isMock()) await sleep(delay + Math.random() * 1000);
    }
    job.done++;
  }
  job.status = 'finished';
}
