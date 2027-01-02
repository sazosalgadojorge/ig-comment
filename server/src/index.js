import express from 'express';
import { privacyPage } from './privacy.js';
import { mountCalendarFeed } from './calendarFeed.js';
import { releasePosts, startSnapshotScheduler } from './publish.js';
import { insightsOf } from './reposts.js';
import compression from 'compression';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { getMe, listMedia, listMediaPage, listComments, isMock, tokenSetup, missingPermissions, NEEDED_PERMISSIONS } from './meta.js';
import { readdir, stat, statfs } from 'node:fs/promises';
import { listGates, downloadMilestone } from './gates.js';
import { isConfigured as soundcloudConfigured } from './soundcloud.js';
import { dataDir, flush, getLog, record, remove, isDone, importEntries } from './store.js';
import { createJob, getJob, cancelJob } from './jobs.js';
import { annotateComments, parseKeywords, isReplied } from './comments.js';
import { parseMessages } from './messages.js';
import { getAutomations, startAutomation, stopAutomation, stopAllAutomations, resumeAutomation } from './automation.js';
import { getSettings, saveReel, removeReel, setLastMedia, saveSnapshots, sanitizeMedia, validMediaId } from './settings.js';
import { getRules, getReposts, getCurrent, startRepost, getRepostMetrics, getPostMetrics, publicVideoPath } from './reposts.js';
import { getAdsStatus, listPromotions, createPromotion, setPromotionStatus, searchInterests } from './ads.js';
import { planPost, listPosts, createPost, cancelPost, retryPost, retryPostAutomation, saveUpload, deleteUpload, mediaFilePath, startPublishScheduler } from './publish.js';
import * as tiktok from './tiktok.js';
import { getSchedule, saveSchedule, runScheduleNow, startScheduler, timeZone } from './repostSchedule.js';
import { listEvents, saveEvent, deleteEvent } from './calendar.js';
import { contacts, followUps } from './contacts.js';
import { mountBatch } from './reelBatch.js';
import { mountLibrary, campaignSnapshot, releaseDates } from './library.js';
import { mountGates } from './gateRoutes.js';
import { getCompare, addAccount, removeAccount } from './compare.js';
import { getAccountInsights, friendlyMessage } from './accountInsights.js';
import { getStoryReplies, saveConfig as saveStoryConfig, handleWebhook, verifySignature, webhookSecrets, startStoryReplies } from './storyReplies.js';
import { getStoryInsightsView, setCapture, captureNow, startStoryInsights } from './storyInsights.js';
import { subscribeMessagesWebhook, canSubscribeWebhooks } from './meta.js';
import { authRequired, isAuthenticated, checkPassword, createSessionToken, createSessionCookie, clearSessionCookie } from './auth.js';

const app = express();
app.set('trust proxy', 1); // detrás del proxy de Railway: req.secure y req.ip correctos
// Los avisos de Meta se verifican con la firma del cuerpo tal cual llegó: se guarda una copia.
// No comprimir archivos multimedia ni respuestas que entregan credenciales.
app.use(compression({ level: 4, filter: (req, res) => {
  const route = req.originalUrl.split('?')[0];
  return !['/api/login', '/api/session', '/api/calendar/feed'].includes(route) &&
    (route.startsWith('/assets/') || route.startsWith('/api/')) && compression.filter(req, res);
} }));
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { if (req.url.startsWith('/webhooks/')) req.rawBody = buf; } }));
app.use((req, res, next) => {
  res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});

// Frontends en otro dominio (p. ej. el local en http://localhost:5180) que pueden usar esta API.
// Sin ALLOWED_ORIGINS solo funciona el frontend que sirve este mismo servidor.
const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

// Páginas de descarga públicas (/:code y /d/:slug) y su administración (/api/gates, /api/fans; con sesión).
app.get('/privacidad', (req, res) => res.send(privacyPage(false)));
app.get('/eliminar-datos', (req, res) => res.send(privacyPage(true)));
mountGates(app);

// ---------- Avisos de Meta (webhook): menciones y respuestas a tus historias ----------
// Meta verifica la URL una vez con un GET y luego manda cada aviso firmado por POST.
app.get('/webhooks/instagram', (req, res) => {
  const expected = (process.env.IG_WEBHOOK_VERIFY_TOKEN || '').trim();
  if (expected && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === expected) {
    return res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
  }
  res.sendStatus(403);
});

let warnedNoSecret = false;
app.post('/webhooks/instagram', (req, res) => {
  const secrets = webhookSecrets();
  if (!secrets.length) {
    if (!warnedNoSecret) console.error('Llegó un aviso de Meta pero falta IG_APP_SECRET: se ignora (no se puede verificar la firma).');
    warnedNoSecret = true;
    return res.sendStatus(503);
  }
  if (!verifySignature(req.rawBody, req.get('x-hub-signature-256'), secrets)) return res.sendStatus(403);
  res.sendStatus(200); // Meta espera respuesta rápida; el DM sale en segundo plano
  handleWebhook(req.body).catch((e) => console.error(`Aviso de Meta: ${e.message}`));
});

// Copia temporal de un video para que Meta la descargue al resubir (solo existe mientras se publica).
app.get('/repost-video/:name', (req, res) => {
  const file = publicVideoPath(req.params.name);
  if (!file) return res.sendStatus(404);
  res.sendFile(file, { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' } });
});

// Fotos y videos subidos en la pestaña «Publicar»: Meta los descarga de aquí al publicar.
// Nombre aleatorio de 32 caracteres, imposible de adivinar; se borran al publicarse o cancelarse.
const PUBLISH_TYPES = { jpg: 'image/jpeg', mp4: 'video/mp4', mov: 'video/quicktime' };
app.get('/publish-media/:name', (req, res) => {
  const file = mediaFilePath(req.params.name);
  if (!file) return res.sendStatus(404);
  res.sendFile(file, { headers: { 'Content-Type': PUBLISH_TYPES[req.params.name.split('.').pop()], 'Cache-Control': 'no-store' } }, (e) => {
    if (e && !res.headersSent) res.sendStatus(404);
  });
});

// Regreso desde TikTok al conectar la cuenta (la dirección que va en «Redirect URI» de la app de TikTok).
// Va fuera de /api porque TikTok no trae la cookie de sesión: se acepta solo con el `state` que se creó
// con sesión iniciada en /api/tiktok/connect.
app.get('/tiktok/callback', async (req, res) => {
  res.redirect(303, await tiktok.finishConnect(req.query));
});

// ---------- Sesión ----------
app.get('/api/session', (req, res) => res.json({ authRequired: authRequired(), authenticated: isAuthenticated(req) }));

app.post('/api/login', (req, res) => {
  if (!authRequired()) return res.json({ ok: true });
  const result = checkPassword(req, req.body?.password);
  if (!result.ok) {
    return res.status(result.blocked ? 429 : 401).json({
      error: result.blocked ? 'Demasiados intentos. Espera 15 minutos.' : 'Contraseña incorrecta',
    });
  }
  const token = createSessionToken();
  res.set('Set-Cookie', createSessionCookie(req, token)).json({ ok: true, token });
});

app.post('/api/logout', (req, res) => res.set('Set-Cookie', clearSessionCookie()).json({ ok: true }));

// Todo lo demás de /api exige sesión cuando hay APP_PASSWORD.
app.use('/api', (req, res, next) => {
  if (!isAuthenticated(req)) return res.status(401).json({ error: 'Inicia sesión', auth: true });
  next();
});

const hasToken = () => isMock() || Boolean(process.env.IG_ACCESS_TOKEN);

// Al arrancar: dice en el registro qué token hay y si Meta lo acepta. Si no, el servidor sigue arriba
// (la app muestra el error) y el registro explica qué revisar, en vez de solo el error de Meta.
function checkToken() {
  const t = tokenSetup();
  console.log(`Token de ${t.kind === 'instagram' ? 'Instagram Login' : 'Facebook'}: se usa ${t.host} con ${t.path}.`);
  for (const n of t.notes) console.warn(n);
  getMe()
    .then((me) => {
      console.log(`Token OK: conectado como @${me.username}.`);
      return missingPermissions().then((missing) => {
        if (missing?.length) console.warn(`Al token le faltan permisos: ${missing.map((p) => `${p} (${NEEDED_PERMISSIONS[p]})`).join(', ')}. Agrégalos al caso de uso de Instagram en tu app de Meta y genera el token de nuevo.`);
      }, () => {}); // si Meta no deja consultar los permisos, no se avisa nada
    })
    .catch((e) => console.error(`El token no funciona (${e.message}). El servidor sigue funcionando, pero nada que hable con Instagram va a andar hasta corregirlo. Revisa IG_ACCESS_TOKEN${t.kind === 'facebook' ? ' e IG_USER_ID' : ''} en Railway.`));
}
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => res.status(e.status && e.status < 600 ? e.status : 500).json({ error: e.message }));

mountCalendarFeed(app, wrap);
mountLibrary(app, wrap);
mountBatch(app, wrap);

// Resumen de fuentes locales, sin pedir nuevas métricas a las redes.
app.get('/api/workspace', wrap(async (req, res) => {
  const [events, people, publish, gates, log, stories, releases] = await Promise.allSettled([
    listEvents(), contacts.list(), listPosts(), listGates(), getLog(), getStoryReplies(), releaseDates(),
  ]);
  const unavailable = [events, people, publish, gates, log, stories, releases].map((r, i) =>
    r.status === 'rejected' && ['Calendario', 'Networking', 'Programadas', 'Descargas', 'Envíos', 'Historias', 'Lanzamientos'][i]).filter(Boolean);
  const post = ({ id, kind, caption, status, doneAt, scheduledAt, createdAt, network, automation, campaign }) =>
    ({ id, kind, caption, status, doneAt, scheduledAt, createdAt, network, campaignId: campaign?.id, automation: { status: automation?.status } });
  res.json({
    unavailable, releases: releases.value || [], timeZone: timeZone(), events: events.value || [],
    people: (people.value || []).map(({ id, name, instagram, tags, role, stage, followUp, updatedAt, genre, arContact }) =>
      ({ id, name, instagram, tags, role, stage, followUp, updatedAt, genre, arContact })),
    scheduled: publish.value?.scheduled.map(post) || [], history: publish.value?.history.map(post) || [],
    gates: (gates.value || []).map((gate) => {
      const { id, title, artist, stats, updatedAt } = gate;
      return { id, title, artist, stats, updatedAt, milestoneAt: downloadMilestone(gate) };
    }),
    sends: Object.values(log.value || {}).filter((r) => typeof r?.at === 'string' && ['replied', 'sent', 'manual'].includes(r.status)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
      .map(({ at, mediaId, username }) => ({ at, mediaId, username })),
    stories: (stories.value?.events || []).map(({ mid, status, sentAt, at }) => ({ id: mid, status, sentAt, at })),
  });
}));

async function diskUsage(dir) {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries.filter((item) => item.isFile());
  const worker = async () => {
    while (files.length) {
      const file = path.join(dir, files.pop().name);
      try {
        const info = await stat(file);
        total += info.size;
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
  for (const item of entries) {
    if (item.isDirectory()) total += await diskUsage(path.join(dir, item.name));
  }
  return total;
}

app.get('/api/storage', wrap(async (req, res) => {
  const gates = await listGates();
  const remote = new Map(gates.filter((g) => g.fileStore === 'r2').map((g) => [g.file, g.fileSize]));
  const [disk, space] = await Promise.all([
    existsSync(dataDir) ? diskUsage(dataDir) : 0,
    statfs(dataDir).catch(() => null),
  ]);
  res.json({ disk, available: space ? space.bavail * space.bsize : null, capacity: space ? space.blocks * space.bsize : null,
    remote: [...remote.values()].reduce((sum, n) => sum + n, 0), soundcloud: soundcloudConfigured() });
}));

// La agenda requiere sesión, pero no depende de la conexión con Instagram.
app.get('/api/calendar', wrap(async (req, res) => {
  const [events, reminders, releases] = await Promise.all([listEvents(), followUps().catch(() => null), releaseDates().catch(() => null)]);
  res.json({ events, releases, followUps: reminders, timeZone: timeZone() });
}));
app.post('/api/calendar', wrap(async (req, res) => res.status(201).json(await saveEvent(req.body))));
app.put('/api/calendar/:id', wrap(async (req, res) => res.json(await saveEvent(req.body, req.params.id))));
app.delete('/api/calendar/:id', wrap(async (req, res) => res.json(await deleteEvent(req.params.id, req.body?.version))));

app.get('/api/contacts', wrap(async (req, res) => res.json({ contacts: await contacts.list(), timeZone: timeZone() })));
app.post('/api/contacts', wrap(async (req, res) => res.status(201).json(await contacts.save(req.body))));
app.put('/api/contacts/:id', wrap(async (req, res) => res.json(await contacts.save(req.body, req.params.id))));
app.delete('/api/contacts/:id', wrap(async (req, res) => res.json(await contacts.remove(req.params.id, req.body?.version))));

app.use('/api', (req, res, next) => {
  if (!hasToken()) return res.status(400).json({ error: 'Falta IG_ACCESS_TOKEN en el archivo .env' });
  next();
});

app.get('/api/status', (req, res) => res.json({ mock: isMock(), hasToken: hasToken() }));

app.get('/api/me', wrap(async (req, res) => res.json(await getMe())));

// Al pedir el listado se refrescan las fichas guardadas: las miniaturas de Instagram vencen a los pocos días.
app.get('/api/media', wrap(async (req, res) => {
  const list = await listMedia(req.query.all === '1' ? 4 : 1);
  refreshSnapshots(list).catch(() => {});
  res.json(list);
}));

// Listado por páginas para el selector: sin `after` la primera; con él, la siguiente («Ver más publicaciones»).
app.get('/api/media-page', wrap(async (req, res) => {
  const after = String(req.query.after || '');
  if (after.length > 500) return res.status(400).json({ error: 'Cursor no válido' });
  const page = await listMediaPage(after);
  refreshSnapshots(page.items).catch(() => {});
  res.json(page);
}));

async function refreshSnapshots(list) {
  const { reels } = await getSettings();
  const changed = Object.fromEntries(list
    .filter((m) => reels[m.id])
    .map((m) => [m.id, sanitizeMedia(m)])
    .filter(([id, snap]) => JSON.stringify(snap) !== JSON.stringify(reels[id].media)));
  if (Object.keys(changed).length) await saveSnapshots(changed);
}

// Comentarios marcados con el registro. Sale de la caché corta de meta.js salvo con ?fresh=1 («Recargar»).
async function annotated(mediaId, fresh = false) {
  const [comments, log] = await Promise.all([listComments(mediaId, { fresh }), getLog()]);
  return annotateComments(comments, log, Date.now(), mediaId);
}

app.get('/api/media/:id/comments', wrap(async (req, res) => {
  res.json({ comments: await annotated(req.params.id, req.query.fresh === '1') });
}));

// Lo que la app necesita al abrir: cuenta, configuración y automáticos. El listado de publicaciones
// y los comentarios se piden recién al abrir un reel. Solo si a algún reel configurado le falta su ficha
// (configuraciones de antes) se pide el listado una vez para completarlas.
let snapshotsFilled = false; // una vez por arranque: un reel viejo puede no estar entre las últimas publicaciones
async function withSnapshots(settings) {
  const missing = Object.keys(settings.reels || {}).filter((id) => !settings.reels[id].media);
  if (!missing.length || snapshotsFilled) return settings;
  snapshotsFilled = true;
  try {
    const byId = Object.fromEntries((await listMedia()).filter((m) => missing.includes(m.id)).map((m) => [m.id, sanitizeMedia(m)]));
    return Object.keys(byId).length ? await saveSnapshots(byId) : settings;
  } catch {
    return settings;
  }
}

app.get('/api/bootstrap', wrap(async (req, res) => {
  const [me, settings] = await Promise.allSettled([getMe(), getSettings().then(withSnapshots)]);
  res.json({
    status: { mock: isMock(), hasToken: hasToken() },
    me: me.status === 'fulfilled' ? me.value : null,
    settings: settings.status === 'fulfilled' ? settings.value : { reels: {} },
    automations: getAutomations(),
    error: me.status === 'rejected' ? me.reason.message : null,
  });
}));

// Marcar a mano "ya se lo mandé" (o desmarcarlo). Solo toca entradas `manual`, nunca envíos reales.
app.post('/api/manual', wrap(async (req, res) => {
  const { commentId, username, mediaId } = req.body || {};
  if (!commentId) return res.status(400).json({ error: 'Falta el comentario' });
  const log = await getLog();
  if (log[commentId]?.status === 'sent') return res.status(409).json({ error: 'Ese comentario ya recibió el mensaje desde la app' });
  await record(String(commentId), { username, mediaId, status: 'manual', source: 'user', at: new Date().toISOString() });
  res.json({ ok: true, comments: mediaId ? await annotated(String(mediaId)) : undefined });
}));

app.delete('/api/manual/:commentId', wrap(async (req, res) => {
  const log = await getLog();
  if (log[req.params.commentId]?.status !== 'manual') return res.status(409).json({ error: 'Ese comentario no está marcado a mano' });
  await remove(req.params.commentId);
  res.json({ ok: true, comments: req.query.mediaId ? await annotated(String(req.query.mediaId)) : undefined });
}));

app.get('/api/log', wrap(async (req, res) => res.json(await getLog())));

app.post('/api/log/import', wrap(async (req, res) => res.json(await importEntries(req.body))));

app.get('/api/settings', wrap(async (req, res) => res.json(await getSettings())));

// Configuración de cada reel; abrir un reel lo deja como el último, para volver a él al entrar.
const mediaParam = (req, res, next) => (validMediaId(req.params.mediaId) ? next() : res.status(400).json({ error: 'Publicación no válida' }));
app.put('/api/settings/reels/:mediaId', mediaParam, wrap(async (req, res) => res.json(await saveReel(req.params.mediaId, req.body))));
app.delete('/api/settings/reels/:mediaId', mediaParam, wrap(async (req, res) => {
  if (getAutomations().some((a) => a.mediaId === req.params.mediaId && a.status === 'running')) {
    return res.status(409).json({ error: 'Detén primero el automático de ese reel' });
  }
  res.json(await removeReel(req.params.mediaId));
}));
app.put('/api/settings/last/:mediaId', mediaParam, wrap(async (req, res) => res.json(await setLastMedia(req.params.mediaId))));

app.post('/api/jobs', wrap(async (req, res) => {
  const { items, mediaId, dryRun = true } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'No hay comentarios seleccionados' });
  if (items.length > 500) return res.status(400).json({ error: 'Máximo 500 por lote' });
  const messages = parseMessages(req.body);
  if (messages.error) return res.status(400).json({ error: messages.error });
  if (!dryRun) {
    const log = await getLog();
    const reply = messages.mode === 'reply';
    const already = items.filter((i) => (reply ? isReplied(log[i.id]) : isDone(log[i.id])));
    if (already.length) return res.status(409).json({ error: `${already.length} comentarios ya ${reply ? 'tienen respuesta' : 'recibieron mensaje'}` });
  }
  const me = await getMe();
  const job = createJob({ igUserId: me.user_id, mediaId, items, ...messages, dryRun: Boolean(dryRun) });
  res.json({ id: job.id });
}));

app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'No existe' });
  const { cancel, promise, ...rest } = job;
  res.json({ ...rest, cancelRequested: cancel });
});

app.post('/api/jobs/:id/cancel', (req, res) => {
  if (!cancelJob(req.params.id)) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
});

app.get('/api/automation', (req, res) => res.json(getAutomations()));

app.post('/api/automation', wrap(async (req, res) => {
  const { mediaId, keywords, includeMedia = true, dryRun = true, intervalMin = 2 } = req.body || {};
  if (!mediaId) return res.status(400).json({ error: 'Elige una publicación' });
  const messages = parseMessages(req.body);
  if (messages.error) return res.status(400).json({ error: messages.error });
  const me = await getMe();
  res.json(startAutomation({
    igUserId: me.user_id,
    ownUsername: me.username,
    mediaId: String(mediaId),
    keywords: parseKeywords(keywords),
    includeMedia: Boolean(includeMedia),
    ...messages,
    dryRun: Boolean(dryRun),
    intervalMin,
  }));
}));

// Con `mediaId` detiene ese; sin él, todos.
app.post('/api/automation/stop', (req, res) => {
  const { mediaId } = req.body || {};
  res.json({ ok: mediaId ? stopAutomation(String(mediaId)) : stopAllAutomations() > 0 });
});

// ---------- Resubir como reel de prueba ----------
app.get('/api/reposts', wrap(async (req, res) => {
  const entries = await getReposts();
  res.json({ rules: getRules(), entries: entries.slice(-50).reverse(), current: getCurrent(), publicUrl: Boolean(process.env.PUBLIC_URL) });
}));

app.post('/api/reposts', wrap(async (req, res) => {
  const { originalId, caption = '', graduation = 'MANUAL', thumbOffsetSec, dryRun = true } = req.body || {};
  if (!originalId) return res.status(400).json({ error: 'Elige un reel' });
  if (typeof caption !== 'string') return res.status(400).json({ error: 'La descripción no es válida' });
  const me = await getMe();
  res.json(await startRepost({ igUserId: me.user_id, originalId, caption, graduation, thumbOffsetSec, dryRun: Boolean(dryRun) }));
}));

app.get('/api/reposts/metrics', wrap(async (req, res) => res.json(await getRepostMetrics())));
// Métricas de cada publicación reciente (pantalla «Publicaciones»). ?fresh=1 salta la caché de 10 min.
app.get('/api/posts/metrics', wrap(async (req, res) => res.json(await getPostMetrics({ fresh: req.query.fresh === '1' }))));
// ---------- Anuncios (server/src/ads.js) ----------
app.get('/api/ads/status', wrap(async (req, res) => res.json(await getAdsStatus())));
app.get('/api/ads', wrap(async (req, res) => {
  const mediaIds = req.query.release && new Set((await releasePosts(req.query.release))
    .filter((p) => p.network === 'instagram' && p.status === 'published').map((p) => p.mediaId));
  res.json(await listPromotions({ fresh: req.query.fresh === '1', mediaIds }));
}));
app.post('/api/ads', wrap(async (req, res) => res.json(await createPromotion(req.body))));
app.post('/api/ads/:id/status', wrap(async (req, res) => res.json(await setPromotionStatus(req.params.id, req.body?.active === true))));
app.get('/api/ads/interests', wrap(async (req, res) => res.json({ interests: await searchInterests(req.query.q) })));

// ---------- TikTok (server/src/tiktok.js) ----------
app.get('/api/tiktok', wrap(async (req, res) => res.json(await tiktok.getStatus())));
app.post('/api/tiktok/connect', wrap(async (req, res) => res.json(tiktok.startConnect({ returnTo: req.body?.returnTo }))));
app.post('/api/tiktok/disconnect', wrap(async (req, res) => res.json(await tiktok.disconnect())));

// ---------- Publicar y programar (server/src/publish.js) ----------
app.get('/api/publish', wrap(async (req, res) => res.json(await listPosts())));
// El archivo llega tal cual en el cuerpo (sin formulario), para no cargarlo entero en memoria.
app.post('/api/publish/media', wrap(async (req, res) => res.json(await saveUpload(req))));
app.delete('/api/publish/media/:name', wrap(async (req, res) => res.json(await deleteUpload(req.params.name))));
app.post('/api/publish', wrap(async (req, res) => res.json(await createPost(req.body, { dryRun: req.body?.dryRun !== false, campaign: await campaignSnapshot(req.body?.campaignId) }))));
app.post('/api/publish/:id/plan', wrap(async (req, res) => res.json(await planPost(req.params.id, req.body))));
app.post('/api/publish/:id/cancel', wrap(async (req, res) => res.json(await cancelPost(req.params.id))));
app.post('/api/publish/:id/retry', wrap(async (req, res) => res.json(await retryPost(req.params.id))));
app.post('/api/publish/:id/automation/retry', wrap(async (req, res) => res.json(await retryPostAutomation(req.params.id))));

// Resubida automática diaria (server/src/repostSchedule.js).
app.get('/api/reposts/schedule', wrap(async (req, res) => res.json(await getSchedule())));
app.put('/api/reposts/schedule', wrap(async (req, res) => res.json(await saveSchedule(req.body))));
app.post('/api/reposts/schedule/run', wrap(async (req, res) => res.json(await runScheduleNow())));

// ---------- Comparar con otras cuentas (Business Discovery, server/src/compare.js) ----------
app.get('/api/compare', wrap(async (req, res) => res.json(await getCompare({ fresh: req.query.fresh === '1' }))));
app.post('/api/compare/accounts', wrap(async (req, res) => res.json(await addAccount(req.body?.username))));
app.delete('/api/compare/accounts/:username', wrap(async (req, res) => res.json(await removeAccount(req.params.username))));
// Métricas de la cuenta (server/src/accountInsights.js). ?days=7|14|28 · ?fresh=1 salta la caché de 10 min.
app.get('/api/account-insights', wrap(async (req, res) => {
  try {
    res.json(await getAccountInsights({ days: req.query.days, fresh: req.query.fresh === '1' }));
  } catch (e) {
    throw Object.assign(new Error(friendlyMessage(e)), { status: e.status });
  }
}));
// ---------- Historias: respuestas automáticas y métricas ----------
const webhookInfo = () => {
  const base = (process.env.PUBLIC_URL || '').trim().replace(/\/$/, '');
  return {
    url: base ? `${base}/webhooks/instagram` : null,
    verifyToken: Boolean((process.env.IG_WEBHOOK_VERIFY_TOKEN || '').trim()),
    secret: webhookSecrets().length > 0,
    canSubscribe: canSubscribeWebhooks(),
  };
};
app.get('/api/stories', wrap(async (req, res) => {
  res.json({ replies: await getStoryReplies(), insights: await getStoryInsightsView(), webhook: webhookInfo(), mock: isMock() });
}));
// Solo con datos simulados: un aviso falso, para probar la pantalla sin Meta.
app.post('/api/stories/simulate', wrap(async (req, res) => {
  if (!isMock()) return res.status(404).json({ error: 'Solo con datos simulados' });
  const kind = req.body?.kind === 'reply' ? 'reply' : 'mention';
  const n = Date.now();
  const message = kind === 'reply' ? { mid: `sim_${n}`, text: 'Temazo 🔥', reply_to: { story: { id: 'mock_story_1', url: 'https://example.com' } } } : { mid: `sim_${n}`, attachments: [{ type: 'story_mention', payload: { url: 'https://example.com' } }] };
  const sender = req.body?.sameSender ? '17840000000000001' : `1784${String(n).slice(-11)}`;
  await handleWebhook({ object: 'instagram', entry: [{ id: '1784000000000000', time: n, messaging: [{ sender: { id: sender }, recipient: { id: '1784000000000000' }, timestamp: n, message }] }] });
  await new Promise((r) => setTimeout(r, 300));
  res.json(await getStoryReplies());
}));
app.put('/api/stories/replies', wrap(async (req, res) => res.json(await saveStoryConfig(req.body))));
app.post('/api/stories/subscribe', wrap(async (req, res) => {
  await subscribeMessagesWebhook();
  res.json({ ok: true });
}));
app.put('/api/stories/insights', wrap(async (req, res) => res.json(await setCapture(req.body?.enabled === true))));
app.post('/api/stories/insights/run', wrap(async (req, res) => res.json(await captureNow())));

// En producción local, sirve el frontend compilado.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(dist)) {
  app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(dist));
  app.all('/api/*', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' })); // no devolver la página por error
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 3001;
// Por defecto solo escucha en localhost. Para publicarlo (Railway) se usa HOST=0.0.0.0,
// y entonces la contraseña es obligatoria: sin ella cualquiera podría enviar DMs desde la cuenta.
const host = (process.env.HOST || '127.0.0.1').trim();
// El valor no se repite en el log: si se pegaron varias variables juntas, podría incluir el token.
if (!/^[a-zA-Z0-9.:-]{1,255}$/.test(host)) {
  console.error('HOST no es válido (¿se pegaron varias variables en una sola?). Debe ser solo 0.0.0.0, una variable por línea.');
  process.exit(1);
}
const local = ['127.0.0.1', 'localhost', '::1'].includes(host);
if (!local && !authRequired()) {
  console.error(`HOST=${host} expone el servidor a la red: define APP_PASSWORD antes de arrancar.`);
  process.exit(1);
}
if (!local && !process.env.SESSION_SECRET) {
  console.warn('Sin SESSION_SECRET las sesiones se pierden en cada reinicio.');
}
const server = app.listen(port, host, () => {
  console.log(`Servidor en http://${host}:${port}${isMock() ? ' (datos simulados)' : ''}${authRequired() ? ' · con contraseña' : ''}`);
  if (hasToken() && !isMock()) checkToken();
  if (hasToken()) {
    startScheduler();
    startPublishScheduler();
    startSnapshotScheduler((id) => insightsOf(id, true));
    startStoryReplies().catch((e) => console.error(`Historias: ${e.message}`));
    startStoryInsights().catch((e) => console.error(`Métricas de historias: ${e.message}`));
  }
  if (/^(1|true|si|sí|yes)$/i.test((process.env.RESUME_AUTOMATION || '').trim())) {
    resumeAutomation().catch((e) => console.error(`No se pudo reactivar el envío automático: ${e.message}`));
  }
});
// Apagado limpio: Railway manda SIGTERM al reemplazar o reiniciar el servicio. Sin esto el proceso
// muere por la señal (código 143) y Railway lo puede contar como caída. Se deja de aceptar
// conexiones, se espera a que el registro de envíos termine de escribirse y se sale con código 0.
// Los automáticos no se detienen aquí: su estado guardado queda intacto para RESUME_AUTOMATION.
let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} recibido: cerrando el servidor`);
  setTimeout(() => process.exit(0), 5000).unref(); // por si una conexión no se cierra a tiempo
  server.close(() => flush().finally(() => process.exit(0)));
  server.closeIdleConnections();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
