async function call(path, options) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.auth) window.dispatchEvent(new Event('auth-required')); // la sesión venció
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export const api = {
  session: () => call('/session'),
  login: (password) => call('/login', { method: 'POST', body: { password } }),
  logout: () => call('/logout', { method: 'POST' }),
  status: () => call('/status'),
  me: () => call('/me'),
  media: () => call('/media'),
  comments: (id) => call(`/media/${id}/comments`),
  markManual: (body) => call('/manual', { method: 'POST', body }),
  unmarkManual: (id) => call(`/manual/${id}`, { method: 'DELETE' }),
  log: () => call('/log'),
  importLog: (entries) => call('/log/import', { method: 'POST', body: entries }),
  settings: () => call('/settings'),
  saveSettings: (body) => call('/settings', { method: 'PUT', body }),
  startJob: (body) => call('/jobs', { method: 'POST', body }),
  job: (id) => call(`/jobs/${id}`),
  cancelJob: (id) => call(`/jobs/${id}/cancel`, { method: 'POST' }),
  automation: () => call('/automation'),
  startAutomation: (body) => call('/automation', { method: 'POST', body }),
  stopAutomation: () => call('/automation/stop', { method: 'POST' }),
};
