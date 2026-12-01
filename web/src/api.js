async function call(path, options) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export const api = {
  status: () => call('/status'),
  me: () => call('/me'),
  media: () => call('/media'),
  comments: (id) => call(`/media/${id}/comments`),
  log: () => call('/log'),
  startJob: (body) => call('/jobs', { method: 'POST', body }),
  job: (id) => call(`/jobs/${id}`),
  cancelJob: (id) => call(`/jobs/${id}/cancel`, { method: 'POST' }),
  automation: () => call('/automation'),
  startAutomation: (body) => call('/automation', { method: 'POST', body }),
  stopAutomation: () => call('/automation/stop', { method: 'POST' }),
};
