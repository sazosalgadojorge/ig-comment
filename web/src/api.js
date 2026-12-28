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

export async function call(path, options, responseType = 'json') {
  const token = getToken();
  const res = await fetch(`${BASE}/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.ok && responseType === 'blob') return res.blob();
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.auth) {
    setToken('');
    window.dispatchEvent(new Event('auth-required')); // la sesión venció
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status });
  if (options?.method && path.startsWith('/library') && (data.type === 'campaign' || options.method === 'DELETE')) window.dispatchEvent(new Event('workspace-refresh'));
  if (options?.method && path !== '/calendar/feed' && !/^\/publish\/(media|batch)\//.test(path) && /^\/(contacts|calendar|publish|gates)(\/|$)/.test(path)) window.dispatchEvent(new Event('workspace-refresh'));
  return data;
}

// Sube un archivo tal cual (sin formulario) e informa el avance en `onProgress(0..1)`.
// Con XMLHttpRequest porque fetch no informa cuánto se ha subido.
export function uploadFile(path, file, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}/api${path}`);
    const token = getToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 401 && data.auth) {
        setToken('');
        window.dispatchEvent(new Event('auth-required'));
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || (xhr.status === 413 ? 'El archivo es demasiado grande.' : `Error ${xhr.status}`)));
    };
    xhr.onerror = () => reject(new Error('Se cortó la conexión mientras se subía el archivo.'));
    xhr.send(file);
  });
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
  publishList: () => call('/publish'),
  calendar: () => call('/calendar'),
  contacts: () => call('/contacts'),
  saveContact: (body) => body.id
    ? call(`/contacts/${encodeURIComponent(body.id)}`, { method: 'PUT', body })
    : call('/contacts', { method: 'POST', body }),
  deleteContact: ({ id, version }) => call(`/contacts/${encodeURIComponent(id)}`, { method: 'DELETE', body: { version } }),
  saveEvent: (body) => body.id
    ? call(`/calendar/${encodeURIComponent(body.id)}`, { method: 'PUT', body })
    : call('/calendar', { method: 'POST', body }),
  deleteEvent: ({ id, version }) => call(`/calendar/${encodeURIComponent(id)}`, { method: 'DELETE', body: { version } }),
  publishCheck: (body) => call('/publish', { method: 'POST', body: { ...body, dryRun: true } }),
  publishCreate: (body) => call('/publish', { method: 'POST', body: { ...body, dryRun: false } }),
  publishCancel: (id) => call(`/publish/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  publishRetry: (id) => call(`/publish/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  publishRetryAutomation: (id) => call(`/publish/${encodeURIComponent(id)}/automation/retry`, { method: 'POST' }),
  publishDeleteFile: (name) => call(`/publish/media/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  tiktokStatus: () => call('/tiktok'),
  tiktokConnect: (returnTo) => call('/tiktok/connect', { method: 'POST', body: { returnTo } }),
  tiktokDisconnect: () => call('/tiktok/disconnect', { method: 'POST' }),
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
  postMetrics: ({ fresh = false } = {}) => call(`/posts/metrics${fresh ? '?fresh=1' : ''}`),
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
