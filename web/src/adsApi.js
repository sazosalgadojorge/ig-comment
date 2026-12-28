import { call } from './api.js';

// Anuncios (server/src/ads.js).
export const adsApi = {
  status: () => call('/ads/status'),
  list: ({ fresh = false } = {}) => call(`/ads${fresh ? '?fresh=1' : ''}`),
  forRelease: (id) => call('/ads?release=' + encodeURIComponent(id)),
  create: (body) => call('/ads', { method: 'POST', body }),
  setActive: (id, active) => call(`/ads/${encodeURIComponent(id)}/status`, { method: 'POST', body: { active } }),
  interests: (q) => call(`/ads/interests?q=${encodeURIComponent(q)}`),
};

export const COUNTRY_NAMES = {
  CL: 'Chile', MX: 'México', AR: 'Argentina', CO: 'Colombia', PE: 'Perú', EC: 'Ecuador', UY: 'Uruguay',
  VE: 'Venezuela', DO: 'Rep. Dominicana', PR: 'Puerto Rico', ES: 'España', US: 'Estados Unidos',
};

export const GOAL_TEXT = { reach: 'Que me conozcan', follow: 'Que me sigan', download: 'Que descarguen mi música' };
export const AUDIENCE_TEXT = { new: 'Gente nueva', fans: 'Tus seguidores y fans' };

export const money = (n, currency = 'USD') => {
  try {
    return Number(n).toLocaleString(undefined, { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 });
  } catch {
    return `${n} ${currency}`;
  }
};
