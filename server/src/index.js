import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { getMe, listMedia, listComments, isMock } from './meta.js';
import { getLog } from './store.js';
import { createJob, getJob, cancelJob } from './jobs.js';
import { annotateComments, parseKeywords } from './comments.js';
import { parseMessages } from './messages.js';
import { getAutomation, startAutomation, stopAutomation } from './automation.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

const hasToken = () => isMock() || Boolean(process.env.IG_ACCESS_TOKEN);
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => res.status(e.status && e.status < 600 ? e.status : 500).json({ error: e.message }));

app.use('/api', (req, res, next) => {
  if (!hasToken()) return res.status(400).json({ error: 'Falta IG_ACCESS_TOKEN en el archivo .env' });
  next();
});

app.get('/api/status', (req, res) => res.json({ mock: isMock(), hasToken: hasToken() }));

app.get('/api/me', wrap(async (req, res) => res.json(await getMe())));

app.get('/api/media', wrap(async (req, res) => res.json(await listMedia())));

app.get('/api/media/:id/comments', wrap(async (req, res) => {
  const [comments, log] = await Promise.all([listComments(req.params.id), getLog()]);
  res.json(annotateComments(comments, log));
}));

app.get('/api/log', wrap(async (req, res) => res.json(await getLog())));

app.post('/api/jobs', wrap(async (req, res) => {
  const { items, mediaId, dryRun = true } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'No hay comentarios seleccionados' });
  if (items.length > 500) return res.status(400).json({ error: 'Máximo 500 por lote' });
  const messages = parseMessages(req.body);
  if (messages.error) return res.status(400).json({ error: messages.error });
  if (!dryRun) {
    const log = await getLog();
    const already = items.filter((i) => log[i.id]?.status === 'sent');
    if (already.length) return res.status(409).json({ error: `${already.length} comentarios ya recibieron mensaje` });
  }
  const me = await getMe();
  const job = createJob({ igUserId: me.user_id, mediaId, items, ...messages, dryRun: Boolean(dryRun) });
  res.json({ id: job.id });
}));

app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'No existe' });
  const { cancel, promise, ...rest } = job;
  res.json(rest);
});

app.post('/api/jobs/:id/cancel', (req, res) => {
  if (!cancelJob(req.params.id)) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
});

app.get('/api/automation', (req, res) => res.json(getAutomation()));

app.post('/api/automation', wrap(async (req, res) => {
  const { mediaId, keywords, includeMedia = true, dryRun = true, intervalMin = 2 } = req.body || {};
  if (!mediaId) return res.status(400).json({ error: 'Elige una publicación' });
  const messages = parseMessages(req.body);
  if (messages.error) return res.status(400).json({ error: messages.error });
  const me = await getMe();
  res.json(startAutomation({
    igUserId: me.user_id,
    mediaId: String(mediaId),
    keywords: parseKeywords(keywords),
    includeMedia: Boolean(includeMedia),
    ...messages,
    dryRun: Boolean(dryRun),
    intervalMin,
  }));
}));

app.post('/api/automation/stop', (req, res) => res.json({ ok: stopAutomation() }));

// En producción local, sirve el frontend compilado.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 3001;
// Solo escucha en localhost: el token nunca queda expuesto a la red.
app.listen(port, '127.0.0.1', () => {
  console.log(`Servidor en http://127.0.0.1:${port}${isMock() ? ' (datos simulados)' : ''}`);
});
