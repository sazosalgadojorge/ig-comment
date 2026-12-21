// Cálculos de la pantalla de Inicio, separados para poder probarlos sin React.

const nf = new Intl.NumberFormat('es-CL');
export const fmtNum = (n) => (n == null || Number.isNaN(Number(n)) ? '—' : nf.format(Number(n)));

// Franja de números de la semana. Cada número puede faltar por separado (Meta rechaza algunas métricas según el token).
export function weekStrip(insights) {
  const err = (key) => insights?.errors?.[key]?.message || '';
  return [
    { key: 'follows', label: 'Seguidores nuevos', value: insights?.follows?.follows ?? null, error: err('follows'), positive: true },
    { key: 'reach', label: 'Alcance', value: insights?.reach?.total ?? null, error: err('reach') },
    { key: 'profileViews', label: 'Visitas al perfil', value: insights?.profileViews ?? null, error: err('profileViews') },
  ].map((s) => ({ ...s, text: s.value == null ? '—' : `${s.positive && s.value > 0 ? '+' : ''}${fmtNum(s.value)}` }));
}

// Lo que dice la tarjeta «Medir»: un dato que sirva para decidir, con lo que Meta haya entregado.
export function measureHint(insights) {
  const reach = insights?.reach;
  if (reach?.total && reach.nonFollowers != null) {
    const pct = Math.round((reach.nonFollowers / reach.total) * 100);
    return { big: `${pct}%`, label: 'del alcance fue gente que no te sigue', detail: `${fmtNum(reach.nonFollowers)} de ${fmtNum(reach.total)} cuentas alcanzadas no te siguen.` };
  }
  const f = insights?.follows;
  if (f?.follows != null && f?.unfollows != null) {
    const net = f.follows - f.unfollows;
    return { big: `${net > 0 ? '+' : ''}${fmtNum(net)}`, label: 'seguidores netos', detail: `${fmtNum(f.follows)} te siguieron y ${fmtNum(f.unfollows)} dejaron de seguirte.` };
  }
  if (insights?.account?.followers != null) return { big: fmtNum(insights.account.followers), label: 'seguidores', detail: 'Meta no entregó más métricas de la semana.' };
  return null;
}

// Próximas publicaciones: lo programado (en orden) y la resubida diaria si está activa.
export function upcoming(publish, schedule) {
  const posts = (publish?.scheduled || []).filter((p) => p.status === 'scheduled' || p.status === 'publishing');
  const repost = schedule?.enabled && schedule.next ? { next: schedule.next, dryRun: Boolean(schedule.dryRun) } : null;
  return { posts, repost, empty: posts.length === 0 && !repost };
}
