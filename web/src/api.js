// Servidor al que habla el frontend. Vacío = el mismo que lo sirve (o el proxy de Vite al servidor local).
// Para usar el de Railway desde el frontend local: VITE_API_URL=https://… en web/.env.local
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

// Token de sesión: necesario cuando el servidor está en otro dominio (ahí el navegador no manda cookies).
const TOKEN_KEY = 'igc_token';
const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};
const setToken = (t) => {
  try {
    t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);
  } catch {}
};

export const apiServer = BASE || null;

export async function call(path, options) {
  const token = getToken();
  const res = await fetch(`${BASE}/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.auth) {
    setToken('');
    window.dispatchEvent(new Event('auth-required')); // la sesión venció
  }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export const api = {
  session: () => call('/session'),
  login: async (password) => {
    const r = await call('/login', { method: 'POST', body: { password } });
    setToken(r.token);
    return r;
  },
  logout: async () => {
    setToken('');
    return call('/logout', { method: 'POST' });
  },
  status: () => call('/status'),
  me: () => call('/me'),
  media: (all = false) => call(`/media${all ? '?all=1' : ''}`),
  mediaPage: (after = '') => call(`/media-page${after ? `?after=${encodeURIComponent(after)}` : ''}`),
  bootstrap: () => call('/bootstrap'),
  comments: (id, { fresh = false } = {}) => call(`/media/${id}/comments${fresh ? '?fresh=1' : ''}`),
  markManual: (body) => call('/manual', { method: 'POST', body }),
  unmarkManual: (id, mediaId) => call(`/manual/${encodeURIComponent(id)}?mediaId=${encodeURIComponent(mediaId)}`, { method: 'DELETE' }),
  log: () => call('/log'),
  importLog: (entries) => call('/log/import', { method: 'POST', body: entries }),
  settings: () => call('/settings'),
  saveReel: (mediaId, body) => call(`/settings/reels/${encodeURIComponent(mediaId)}`, { method: 'PUT', body }),
  forgetReel: (mediaId) => call(`/settings/reels/${encodeURIComponent(mediaId)}`, { method: 'DELETE' }),
  setLastMedia: (mediaId) => call(`/settings/last/${encodeURIComponent(mediaId)}`, { method: 'PUT' }),
  startJob: (body) => call('/jobs', { method: 'POST', body }),
  job: (id) => call(`/jobs/${id}`),
  cancelJob: (id) => call(`/jobs/${id}/cancel`, { method: 'POST' }),
  automation: () => call('/automation'),
  startAutomation: (body) => call('/automation', { method: 'POST', body }),
  stopAutomation: (mediaId) => call('/automation/stop', { method: 'POST', body: mediaId ? { mediaId } : {} }),
  reposts: () => call('/reposts'),
  startRepost: (body) => call('/reposts', { method: 'POST', body }),
  repostMetrics: () => call('/reposts/metrics'),
  repostSchedule: () => call('/reposts/schedule'),
  saveRepostSchedule: (body) => call('/reposts/schedule', { method: 'PUT', body }),
  runRepostSchedule: () => call('/reposts/schedule/run', { method: 'POST' }),
  compare: ({ fresh = false } = {}) => call(`/compare${fresh ? '?fresh=1' : ''}`),
  addCompareAccount: (username) => call('/compare/accounts', { method: 'POST', body: { username } }),
  removeCompareAccount: (username) => call(`/compare/accounts/${encodeURIComponent(username)}`, { method: 'DELETE' }),
  accountInsights: (days = 28, fresh = false) => call(`/account-insights?days=${days}${fresh ? '&fresh=1' : ''}`),
  stories: () => call('/stories'),
  saveStoryReplies: (body) => call('/stories/replies', { method: 'PUT', body }),
  subscribeStories: () => call('/stories/subscribe', { method: 'POST' }),
  setStoryInsights: (enabled) => call('/stories/insights', { method: 'PUT', body: { enabled } }),
  runStoryInsights: () => call('/stories/insights/run', { method: 'POST' }),
  simulateStory: (kind, sameSender = false) => call('/stories/simulate', { method: 'POST', body: { kind, sameSender } }),
};
