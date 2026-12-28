import { randomUUID } from 'node:crypto';
import { batchDraft, campaignSnapshot, prepareVideo } from './library.js';
import { createPost, deleteUpload, findBatchPost, listPosts, validatePost } from './publish.js';
import { getMe, getPublishingLimit } from './meta.js';

const reviews = new Map();
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

// El video se prepara solo al confirmar. La autorización caduca al reiniciar o en 30 minutos.
export async function reviewReel({ id, version, live, coverFile } = {}) {
  const now = Date.now();
  for (const [key, review] of reviews) if (review.expiry < now) reviews.delete(key);
  if (await findBatchPost(id)) fail('Este borrador ya se programó. Revisa Programadas.', 409);
  const { draft, asset } = await batchDraft(id, version);
  if (!asset.duration || asset.duration < 3 || asset.duration > 900) fail('Verifica la duración del clip. Necesita entre 3 segundos y 15 minutos.');
  if (Boolean(draft.cover) !== Boolean(coverFile)) fail('Revisa la imagen de portada. No se pudo preparar.');
  const campaign = await campaignSnapshot(draft.campaignId);
  const input = {
    kind: 'reel', caption: draft.caption, when: 'later', scheduledLocal: draft.at, items: [{ assetId: asset.id }],
    graduation: draft.graduation || undefined, shareToFeed: draft.shareToFeed !== false,
    coverFile, thumbOffsetSec: coverFile ? undefined : draft.thumbSec, duration: asset.duration,
    automation: draft.rule?.enabled ? { prefs: draft.rule.prefs, dryRun: live !== true } : undefined,
  };
  const { post } = await validatePost(input, { now, libraryVideo: asset });
  if ((await listPosts()).scheduled.some((p) => p.scheduledAt === post.scheduledAt)) fail('Ya hay una publicación a esta hora.');
  const token = randomUUID();
  reviews.set(token, { expiry: now + 30 * 60000, id, version, input, campaign, assetId: asset.id });
  return { token, scheduledAt: post.scheduledAt, live: post.automation?.dryRun === false };
}

const pending = new Map();
export async function scheduleReel({ id, token, confirmLive } = {}) {
  if (!id || typeof id !== 'string') fail('Falta el borrador.');
  const existing = await findBatchPost(id);
  if (existing) return { id: existing.id, status: existing.status, repeated: true };
  const review = reviews.get(token);
  if (!review || review.id !== id || review.expiry < Date.now()) fail('Vuelve a revisar el reel antes de programar.', 409);
  if (review.input.automation?.dryRun === false && confirmLive !== true) fail('Confirma el envío de respuestas reales.');
  if (pending.has(id)) return pending.get(id);
  const operation = (async () => {
    await batchDraft(id, review.version);
    const video = await prepareVideo(review.assetId);
    try {
      const { post } = await createPost({ ...review.input, items: [{ file: video.file }] },
        { dryRun: false, campaign: review.campaign, batchDraftId: id });
      reviews.delete(token);
      return { id: post.id, status: post.status };
    } catch (e) {
      await deleteUpload(video.file).catch(() => {});
      throw e;
    }
  })();
  pending.set(id, operation);
  try { return await operation; } finally { pending.delete(id); }
}

export function mountBatch(app, wrap) {
  app.post('/api/publish/batch/review', wrap(async (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > 60) fail('Selecciona entre 1 y 60 reels.');
    const account = await getMe();
    const limit = await getPublishingLimit(account.user_id).catch(() => null);
    const results = [];
    const slots = new Set();
    for (const row of rows) {
      try {
        const result = await reviewReel(row);
        if (slots.has(result.scheduledAt)) fail('Hay otro reel del lote a la misma hora.');
        slots.add(result.scheduledAt);
        results.push(result);
      } catch (e) { results.push({ error: e.message }); }
    }
    res.json({ results, limit, username: account.username });
  }));
  app.post('/api/publish/batch/schedule', wrap(async (req, res) => res.json(await scheduleReel(req.body))));
}
