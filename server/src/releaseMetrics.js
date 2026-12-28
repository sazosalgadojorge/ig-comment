// Una captura corresponde a una publicación y una edad. Nunca se reemplaza por los valores actuales.
export const hours = [24, 72];
const hourMs = 3600000;
const maxDelay = 2 * hourMs;

export function dueCaptures(posts, now) {
  const due = [];
  for (const p of posts) {
    if (p.status !== 'published' || !p.campaign?.id || !p.mediaId || p.network === 'tiktok' || p.kind === 'story') continue;
    const published = Date.parse(p.doneAt);
    for (const hour of hours) {
      const at = published + hour * hourMs;
      if (!p.snapshots?.[hour] && at <= now && now < at + maxDelay) due.push({ p, hour, at });
    }
  }
  return due.sort((a, b) => a.at - b.at);
}

export function snapshotWorker({ posts, read, save, now = Date.now, batch = 6 }) {
  const retryAt = new Map();
  let running;
  let dirty = false;
  async function tick() {
    const time = now();
    for (const [id, until] of retryAt) if (until <= time) retryAt.delete(id);
    const queue = dueCaptures(await posts(), time).filter(({ p }) => !retryAt.has(p.id)).slice(0, batch);
    if (!queue.length && !dirty) return;
    const worker = async () => {
      while (queue.length) {
        const { p, hour, at } = queue.shift();
        let metrics;
        try { ({ metrics } = await read(p.mediaId)); } catch { /* reintentar más tarde */ }
        if (!metrics || !Object.values(metrics).some(Number.isFinite)) {
          retryAt.set(p.id, now() + 10 * 60000);
          continue;
        }
        const timestamp = now();
        if (timestamp >= at + maxDelay) continue;
        dirty = true;
        p.snapshots ??= {};
        p.snapshots[hour] = { at: new Date(timestamp).toISOString(), metrics };
      }
    };
    await Promise.all([worker(), worker()]);
    if (dirty) {
      await save();
      dirty = false;
    }
  }
  return () => running ??= tick().finally(() => { running = null; });
}
