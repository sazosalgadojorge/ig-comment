// Envío en segundo plano, de a un mensaje, con pausa entre cada uno.
import { randomUUID } from 'node:crypto';
import { sendPrivateReply, replyToComment, isMock } from './meta.js';
import { getLog, record, sentUsernames, isDone } from './store.js';
import { isExpired, isReplied } from './comments.js';
import { fillTemplate, pickVariant } from './messages.js';

const jobs = new Map();
// Comentarios y usuarios que algún envío está procesando ahora (manual o automático), para no duplicar.
const inFlight = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Si Meta nos limita o rechaza el token, no seguimos insistiendo.
const keys = (item, mode) => [item.id, ...(item.username && mode !== 'reply' ? [`@${item.username.toLowerCase()}`] : [])];

export const alreadyReplied = (e) => /already has a reply/i.test(e.message || '');

// Límite de llamadas de Meta (de la app, del usuario o de Instagram): pasa solo, hay que esperar y reintentar.
export const isRateLimit = (e) => e.status === 429 || [4, 17, 32, 613].includes(e.code) || (e.code >= 80001 && e.code <= 80009);
export const isFatal = (e) => e.status === 401 || e.code === 190 || isRateLimit(e);

export function getJob(id) {
  return jobs.get(id);
}

// mode 'reply': solo la respuesta pública, sin DM (y sin el límite de 7 días, que es de los DMs).
export function createJob({ igUserId, mediaId, items, mode = 'dm', templates, publicReplies = [], button = null, dryRun, source = 'manual' }) {
  const job = {
    id: randomUUID(),
    status: 'running',
    source,
    mode,
    dryRun,
    publicReplies: publicReplies.length > 0,
    button,
    total: items.length,
    done: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    publicSent: 0,
    publicFailed: 0,
    results: [],
    cancel: false,
  };
  jobs.set(job.id, job);
  job.promise = run(job, { igUserId, mediaId, items, mode, templates, publicReplies, button }).catch((e) => {
    job.status = 'error';
    job.error = e.message;
    job.rateLimited = isRateLimit(e);
  });
  return job;
}

export function cancelJob(id) {
  const job = jobs.get(id);
  if (job) job.cancel = true;
  return job;
}

// Motivo para no enviar justo antes de hacerlo; el registro puede haber cambiado desde que se armó el lote.
async function skipReason(item, mode, mediaId) {
  const log = await getLog();
  if (mode === 'reply') return isReplied(log[item.id]) ? 'Ya respondido' : '';
  if (isExpired(item.timestamp)) return 'Pasaron más de 7 días';
  if (isDone(log[item.id])) return 'Ya enviado';
  if (item.username && sentUsernames(log, mediaId).has(item.username.toLowerCase())) return 'Usuario ya recibió';
  return '';
}

async function run(job, { igUserId, mediaId, items, mode, templates, publicReplies, button }) {
  const reply = mode === 'reply';
  const delay = Math.max(Number(process.env.SEND_DELAY_MS) || 3000, isMock() ? 0 : 2000);
  for (const item of items) {
    if (job.cancel) {
      job.status = 'cancelled';
      return;
    }
    const base = { commentId: item.id, username: item.username };
    const message = reply ? '' : fillTemplate(pickVariant(templates), item.username);
    const text = publicReplies.length ? fillTemplate(pickVariant(publicReplies), item.username) : '';
    const k = keys(item, mode);
    if (job.dryRun) {
      const reason = !reply && isExpired(item.timestamp) ? 'Pasaron más de 7 días' : '';
      if (reason) skip(job, base, reason);
      else {
        job.sent++;
        job.results.push({ ...base, status: 'dry-run', message, reply: text, ...(!reply && { format: button ? 'button' : 'text' }) });
      }
    } else if (k.some((x) => inFlight.has(x))) {
      skip(job, base, 'Ya se está enviando en otro proceso');
    } else {
      k.forEach((x) => inFlight.add(x)); // se reserva antes de cualquier await
      let fatal;
      try {
        const reason = await skipReason(item, mode, mediaId);
        if (reason) skip(job, base, reason);
        else if (reply) fatal = await deliverReply(job, { mediaId, item, reply: text });
        else fatal = await deliver(job, { igUserId, mediaId, item, message, reply: text, button });
      } finally {
        k.forEach((x) => inFlight.delete(x));
      }
      if (fatal) {
        job.done++;
        return stop(job, fatal);
      }
      if (job.results.at(-1)?.status !== 'skipped' && !isMock()) await sleep(delay + Math.random() * 1000);
    }
    job.done++;
  }
  job.status = 'finished';
}

// Con botón: si Meta rechaza la plantilla (400), se manda como texto con el enlace al final.
// Un intento rechazado no cuenta como el único mensaje permitido, porque no llegó.
// Los enlaces nuevos identifican la pieza, los antiguos conservan su plantilla.
export function buttonFor(button, username, mediaId) {
  if (!button) return button;
  const url = button.url.replaceAll('{username}', encodeURIComponent(username || ''))
    .replaceAll('{mediaId}', encodeURIComponent(mediaId || ''));
  return url === button.url ? button : { ...button, url };
}

async function sendDm(igUserId, commentId, text, button) {
  if (!button) {
    await sendPrivateReply(igUserId, commentId, text);
    return 'text';
  }
  try {
    await sendPrivateReply(igUserId, commentId, text, button);
    return 'button';
  } catch (e) {
    if (e.status !== 400 || isFatal(e)) throw e;
    await sendPrivateReply(igUserId, commentId, `${text}\n\n${button.url}`);
    return 'text-fallback';
  }
}

const save = (id, entry) => (isMock() ? null : record(id, entry));

// Envía el DM y, si salió, la respuesta pública. Devuelve el error si hay que detener todo.
async function deliver(job, { igUserId, mediaId, item, message, reply, button }) {
  const base = { commentId: item.id, username: item.username };
  const entry = { username: item.username, mediaId, source: job.source, status: 'sent', at: new Date().toISOString() };
  try {
    entry.format = await sendDm(igUserId, item.id, message, buttonFor(button, item.username, mediaId));
  } catch (e) {
    // Meta dice que el comentario ya tiene respuesta privada (p. ej. se la diste desde Instagram): cuenta como hecho.
    if (alreadyReplied(e)) {
      job.skipped++;
      job.results.push({ ...base, status: 'skipped', error: 'Ya tenía respuesta privada (desde Instagram)' });
      await save(item.id, { ...entry, status: 'manual', source: 'meta' });
      return null;
    }
    job.failed++;
    job.results.push({ ...base, status: 'failed', error: e.message });
    await save(item.id, { ...entry, status: 'failed', error: e.message });
    return isFatal(e) ? e : null;
  }
  job.sent++;
  const result = { ...base, status: 'sent', message, reply, format: entry.format };
  job.results.push(result);
  await save(item.id, entry);
  // La respuesta pública va solo si el DM salió, para no decir "te lo mandé" en falso.
  if (!reply) return null;
  try {
    await replyToComment(item.id, reply);
    job.publicSent++;
    result.publicReply = 'sent';
    await save(item.id, { ...entry, publicReply: 'sent' });
  } catch (e) {
    job.publicFailed++;
    result.publicReply = 'failed';
    result.error = `Respuesta pública: ${e.message}`;
    await save(item.id, { ...entry, publicReply: 'failed', publicError: e.message });
    return isFatal(e) ? e : null;
  }
  return null;
}

// Modo «Solo responder»: la respuesta pública y nada más. Se anota en el registro sin pisar un DM anterior
// (y como `replied`, que no cuenta como DM: si después activas los DMs, a esa persona le llega igual).
async function deliverReply(job, { mediaId, item, reply }) {
  const base = { commentId: item.id, username: item.username };
  try {
    await replyToComment(item.id, reply);
  } catch (e) {
    job.failed++; // no se suma a publicFailed: en la app se muestran juntos
    job.results.push({ ...base, status: 'failed', reply, publicReply: 'failed', error: `Respuesta pública: ${e.message}` });
    return isFatal(e) ? e : null;
  }
  job.sent++;
  job.publicSent++;
  job.results.push({ ...base, status: 'replied', reply, publicReply: 'sent' });
  const prev = (await getLog())[item.id];
  const at = new Date().toISOString();
  await save(item.id, prev
    ? { ...prev, publicReply: 'sent', repliedAt: at }
    : { username: item.username, mediaId, source: job.source, status: 'replied', publicReply: 'sent', at });
  return null;
}

function skip(job, base, error) {
  job.skipped++;
  job.results.push({ ...base, status: 'skipped', error });
}

function stop(job, e) {
  job.status = 'error';
  job.error = `Se detuvo el envío: ${e.message}`;
  job.rateLimited = isRateLimit(e);
}
