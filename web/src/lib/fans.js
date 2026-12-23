import { csvCell } from './csv.js';

export const fanStates = {
  registered: 'Registrado',
  connected: 'Conectado',
  requested: 'Descarga solicitada',
  error: 'Error de conexión',
  legacy: 'Registro anterior',
};

// También funciona mientras el servidor anterior aún entrega registros en «downloads».
export function fanActivity(row) {
  return row.activity ?? row.downloads.map((d) => ({ ...d, status: 'legacy' })).reverse();
}

// El estado más reciente y las solicitudes deben corresponder al mismo filtro de tema.
export function scopeFans(rows, gateId) {
  const scoped = [];
  for (const row of rows) {
    const activity = fanActivity(row).filter((a) => !gateId || a.gateId === gateId);
    if (gateId && !activity.length) continue;
    const downloads = activity.filter((a) => a.status === 'requested');
    const latest = activity[0];
    const lastSeen = gateId ? latest.updatedAt || latest.at : row.lastSeen;
    scoped.push({ ...row, activity, downloads, latest, lastSeen });
  }
  return scoped;
}

export function fanConversion(rows) {
  const tracked = rows.filter((r) => r.activity.some((a) => a.status !== 'legacy'));
  const requested = tracked.filter((r) => r.downloads.length).length;
  return { registered: tracked.length, requested, percent: tracked.length ? Math.round(100 * requested / tracked.length) : null };
}

export function fansCsv(rows) {
  const head = ['instagram', 'soundcloud', 'correo', 'descargas', 'temas', 'comentarios_ig', 'primera_vez', 'ultima_vez', 'acepto_avisos', 'ultimo_estado', 'ultimo_tema', 'temas_registrados'];
  const titles = (items) => [...new Set(items.map((d) => d.title))].join(' | ');
  const lines = rows.map((r) => [
    r.instagram, r.soundcloud, r.email, r.latest?.status === 'legacy' ? '' : r.downloads.length,
    titles(r.downloads), r.comments, r.firstSeen, r.lastSeen, r.consentAt,
    fanStates[r.latest?.status] || '', r.latest?.title, titles(r.activity),
  ].map(csvCell).join(','));
  return `\uFEFF${[head.join(','), ...lines].join('\r\n')}\r\n`;
}
