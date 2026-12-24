export const fmt = (n) => Number(n || 0).toLocaleString('es-CL');
export const day = (iso) => (iso ? new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export const metrics = [
  ['visits', 'Visitas'],
  ['signups', 'Registros'],
  ['downloads', 'Descargas'],
];

export function pageFigures(stats = {}) {
  return [
    ...metrics.map(([key, label]) => [label, fmt(stats[key])]),
    ['Conversión', stats.visits ? Math.round(100 * (stats.downloads || 0) / stats.visits) + '%' : '—'],
  ];
}

export function dailySeries(daily, metric) {
  return Object.keys(daily || {}).sort().slice(-30).map((date) => ({ date, value: daily[date][metric] || 0 }));
}
