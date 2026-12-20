// Métricas de tus historias. Meta solo las entrega mientras la historia está activa (24 h), así que,
// con la captura encendida, el servidor las guarda cada hora: el último valor antes de vencer queda
// en data/story-insights.json y se puede ver después.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { listStories, getStoryInsights, tooFewViewers } from './meta.js';
import { isRateLimit, isFatal } from './jobs.js';

const file = path.join(dataDir, 'story-insights.json');
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MAX_STORIES = 300;
export const CAPTURE_EVERY_MS = HOUR;

let state = null; // { enabled, lastRun, lastError, stories: { [id]: ficha } }

async function load() {
  if (state) return state;
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    state = {
      enabled: raw.enabled === true,
      lastRun: typeof raw.lastRun === 'string' ? raw.lastRun : null,
      lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
      stories: raw.stories && typeof raw.stories === 'object' ? raw.stories : {},
    };
  } catch {
    state = { enabled: false, lastRun: null, lastError: null, stories: {} };
  }
  return state;
}

let writing = Promise.resolve();
function persist() {
  const write = async () => {
    const ids = Object.keys(state.stories).sort((a, b) => Date.parse(state.stories[b].timestamp) - Date.parse(state.stories[a].timestamp));
    for (const id of ids.slice(MAX_STORIES)) delete state.stories[id];
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(state, null, 2));
    await fs.rename(`${file}.tmp`, file);
  };
  writing = writing.then(write, write);
  return writing;
}

// Porcentajes que importan en una historia: cuántos salieron y cuántos siguieron a la siguiente.
export function summarize(story) {
  const reach = story.metrics?.reach;
  const nav = story.navigation || {};
  const pct = (n) => (reach && n != null ? Math.round((n / reach) * 1000) / 10 : null);
  return { ...story, exitRate: pct(nav.tapExit), forwardRate: pct(nav.tapForward) };
}

export function view(s = state, now = Date.now()) {
  const stories = Object.values(s?.stories || {})
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .map((st) => summarize({ ...st, active: now - Date.parse(st.timestamp) < DAY }));
  return { enabled: Boolean(s?.enabled), lastRun: s?.lastRun || null, lastError: s?.lastError || null, stories };
}

export async function getStoryInsightsView() {
  return view(await load());
}

let busy = null;

// Pide las historias activas y guarda sus métricas. Una historia sin datos todavía (menos de 5 vistas)
// conserva lo último que tenía.
export function captureNow() {
  busy ||= (async () => {
    const s = await load();
    const at = new Date().toISOString();
    try {
      const stories = await listStories();
      for (const st of stories) {
        const prev = s.stories[st.id] || {};
        const base = {
          id: st.id,
          timestamp: st.timestamp,
          mediaType: st.media_type,
          permalink: st.permalink,
          thumbnail: st.thumbnail_url || (st.media_type === 'IMAGE' ? st.media_url : undefined),
          metrics: prev.metrics,
          navigation: prev.navigation,
          capturedAt: prev.capturedAt,
        };
        try {
          const ins = await getStoryInsights(st.id);
          s.stories[st.id] = { ...base, ...ins, capturedAt: at, note: null };
        } catch (e) {
          if (isRateLimit(e) || isFatal(e)) throw e;
          s.stories[st.id] = { ...base, note: tooFewViewers(e) ? 'Menos de 5 vistas: Meta todavía no muestra métricas' : e.message };
        }
      }
      s.lastError = null;
    } catch (e) {
      s.lastError = e.message;
    } finally {
      s.lastRun = at;
      await persist();
    }
    return view(s);
  })().finally(() => {
    busy = null;
  });
  return busy;
}

export async function setCapture(enabled) {
  const s = await load();
  s.enabled = Boolean(enabled);
  await persist();
  if (s.enabled) await captureNow();
  return view(s);
}

let timer = null;
export async function startStoryInsights() {
  clearInterval(timer);
  timer = setInterval(async () => {
    const s = await load();
    if (s.enabled) captureNow().catch((e) => console.error(`Métricas de historias: ${e.message}`));
  }, CAPTURE_EVERY_MS);
  timer.unref?.();
  const s = await load();
  if (s.enabled) captureNow().catch((e) => console.error(`Métricas de historias: ${e.message}`));
}

// Solo para pruebas.
export function _reset() {
  state = null;
  clearInterval(timer);
}
