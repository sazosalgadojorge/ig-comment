export function planFor(campaign) {
  return campaign.room ?? {
    assets: [], contacts: [], gateId: '', budget: null, currency: 'USD', notes: '',
    tasks: [
      'Aprobar el máster final', 'Preparar la carátula', 'Revisar la página de descarga',
      'Programar los reels', 'Configurar las respuestas', 'Enviar el tema a DJs y sellos',
      'Revisar el presupuesto de promoción', 'Confirmar la publicación oficial', 'Evaluar los resultados',
    ].map((title) => ({ title, done: false })),
  };
}

export function progress({ tasks }) {
  const done = tasks.filter((t) => t.done).length;
  return { done, total: tasks.length, percent: tasks.length ? Math.round(100 * done / tasks.length) : 0 };
}

export function countdown(date, today) {
  if (!date) return 'Sin fecha';
  const days = (Date.parse(date) - Date.parse(today)) / 86400000;
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  if (days < 0) return days === -1 ? 'Ayer' : 'Hace ' + -days + ' días';
  return 'En ' + days + ' días';
}

export function releaseOrder(today) {
  const group = (r) => !r.date ? 1 : r.date >= today ? 0 : 2;
  return (a, b) => group(a) - group(b) || (group(a) === 2 ? -1 : 1) * a.date.localeCompare(b.date);
}

// Una campaña de marketing de Meta tiene su propio identificador. El vínculo es la pieza publicada.
export function releaseResults(posts, metrics, promotions) {
  const published = posts.filter((p) => p.status === 'published' && p.network === 'instagram' && p.mediaId);
  const ids = new Set(published.map((p) => p.mediaId));
  const rows = metrics.filter((p) => ids.has(p.id));
  const ads = promotions.filter((p) => ids.has(p.mediaId));
  const spend = {};
  for (const ad of ads) {
    if (!ad.error) spend[ad.currency] = (spend[ad.currency] || 0) + ad.spend;
  }
  const totals = {};
  for (const key of ['views', 'shares', 'saved', 'comments']) {
    const values = rows.map((p) => p.metrics?.[key]).filter(Number.isFinite);
    totals[key] = values.length ? values.reduce((sum, n) => sum + n, 0) : null;
  }
  return { published, ads, spend, totals, rows };
}
