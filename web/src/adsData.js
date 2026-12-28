// Cálculos de la pantalla «Promocionar», sin React para probarlos con node --test.

export function adsManagerUrl({ accountId, adsetId }) {
  const params = new URLSearchParams({ act: String(accountId).replace(/^act_/, ''), selected_adset_ids: adsetId });
  return 'https://adsmanager.facebook.com/adsmanager/manage/adsets?' + params;
}

const NO_DECIMALS = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);

// Montos por día para elegir con un toque, sin pasar del tope.
export function budgetPresets(currency, maxDaily) {
  const base = NO_DECIMALS.has(currency) ? [5000, 10000, 20000, 30000] : [5, 10, 20, 30];
  const list = base.filter((v) => !maxDaily || v <= maxDaily);
  return list.length ? list : [maxDaily];
}

// Guardados + compartidos por persona alcanzada: lo que más se parece a «le gustó a quien lo vio».
const engagement = (p) => {
  const m = p.metrics || {};
  return m.reach > 0 ? ((m.saved || 0) + (m.shares || 0)) / m.reach : 0;
};

// Publicaciones «buenas para gente nueva»: las resubidas de prueba (las vio gente que no te sigue) que
// rindieron sobre la mediana, y las del cuarto superior en guardados y compartidos por persona alcanzada.
export function goodForNew(posts) {
  const scored = posts.filter((p) => (p.metrics?.reach || 0) >= 100).map(engagement).sort((a, b) => a - b);
  if (!scored.length) return new Set();
  const at = (q) => scored[Math.min(scored.length - 1, Math.floor(q * scored.length))];
  const median = at(0.5);
  const top = at(0.75);
  return new Set(posts
    .filter((p) => (p.metrics?.reach || 0) >= 100)
    .filter((p) => (p.repost ? engagement(p) >= median : engagement(p) >= top && engagement(p) > 0))
    .map((p) => p.id));
}

// Por qué conviene promocionar esta publicación, en una frase.
export function whyPromote(post) {
  const m = post?.metrics;
  if (!m?.reach) return null;
  const parts = [`llegó a ${m.reach.toLocaleString()} personas`];
  if (m.saved) parts.push(`${m.saved.toLocaleString()} la guardaron`);
  if (m.shares) parts.push(`${m.shares.toLocaleString()} la compartieron`);
  const text = (post.repost ? 'Como reel de prueba (solo gente que no te sigue) ' : '') + parts.join(', ') + '.';
  return text[0].toUpperCase() + text.slice(1);
}
