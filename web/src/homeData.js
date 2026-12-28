import { releaseEvents, calendarItems, categories, onDay, weekDays } from './calendarData.js';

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

// Reunir las citas, los seguimientos y las publicaciones de la semana en la misma zona.
export function weekAgenda(data, selected) {
  const days = weekDays(selected);
  const followUps = data.people.filter((p) => p.followUp).map((p) => ({
    id: 'contact-' + p.id, contactId: p.id, isLabel: p.role === 'Sello', category: 'followUp', title: p.name,
    start: p.followUp, end: p.followUp, allDay: true,
  }));
  const items = calendarItems([...data.events, ...releaseEvents(data.releases), ...followUps], data.scheduled, data.timeZone, days[0], days.at(-1));
  return days.map((day) => ({
    day,
    items: items.filter((e) => onDay(e, day)).map((e) => {
      const post = e.category === 'post';
      const id = e.releaseId || e.contactId || (post ? e.id.slice(5) : e.id);
      return {
        title: e.title, category: categories[e.category].label, color: categories[e.category].color,
        time: e.start.slice(0, 10) < day ? 'En curso' : e.allDay ? 'Todo el día' : e.start.slice(11),
        location: e.location, screen: e.releaseId ? 'lanzamientos' : post ? 'programadas' : e.isLabel ? 'sellos' : e.contactId ? 'networking' : 'calendario',
        target: { id, day },
      };
    }),
  }));
}

export function reachBreakdown(reach) {
  if (!(reach?.total > 0) || !Number.isFinite(reach.nonFollowers) || reach.nonFollowers < 0 || reach.nonFollowers > reach.total) return null;
  const remaining = reach.total - reach.nonFollowers;
  const known = Number.isFinite(reach.followers) && reach.followers >= 0 && reach.followers <= remaining;
  return {
    percent: Math.round(100 * reach.nonFollowers / reach.total),
    segments: [
      { label: 'No seguidores', value: reach.nonFollowers },
      { label: known ? 'Seguidores' : 'Resto del alcance', value: known ? reach.followers : remaining },
      ...(known && remaining > reach.followers ? [{ label: 'Otros', value: remaining - reach.followers }] : []),
    ],
  };
}
