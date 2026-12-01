import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { getMe, listMedia, listComments, isMock } from './meta.js';
import { getLog, sentUsernames } from './store.js';
import { createJob, getJob, cancelJob, isExpired } from './jobs.js';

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
  const sentUsers = sentUsernames(log);
  const seen = new Set();
  const out = comments
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
    .map((c) => {
      const user = (c.username || '').toLowerCase();
      const duplicateUser = user && seen.has(user);
      if (user) seen.add(user);
      return {
        ...c,
        expired: isExpired(c.timestamp),
        noText: !c.text || !c.text.trim(),
        alreadySent: log[c.id]?.status === 'sent',
        userAlreadySent: sentUsers.has(user),
        duplicateUser,
      };
    });
  res.json(out);
}));

app.get('/api/log', wrap(async (req, res) => res.json(await getLog())));

app.post('/api/jobs', wrap(async (req, res) => {
  const { items, template, dryRun = true } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'No hay comentarios seleccionados' });
  if (items.length > 500) return res.status(400).json({ error: 'Máximo 500 por lote' });
  if (typeof template !== 'string' || !template.trim()) return res.status(400).json({ error: 'El mensaje está vacío' });
  if (template.length > 1000) return res.status(400).json({ error: 'El mensaje supera 1000 caracteres' });
  if (!dryRun) {
    const log = await getLog();
    const already = items.filter((i) => log[i.id]?.status === 'sent');
    if (already.length) return res.status(409).json({ error: `${already.length} comentarios ya recibieron mensaje` });
  }
  const me = await getMe();
  const job = createJob({ igUserId: me.user_id, items, template, dryRun: Boolean(dryRun) });
  res.json({ id: job.id });
}));

app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'No existe' });
  const { cancel, ...rest } = job;
  res.json(rest);
});

app.post('/api/jobs/:id/cancel', (req, res) => {
  if (!cancelJob(req.params.id)) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
});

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
