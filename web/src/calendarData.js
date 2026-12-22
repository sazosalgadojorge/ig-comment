// La cuadrícula opera sobre fechas civiles. UTC evita saltos de día por la zona del navegador.
const dayMs = 86400000;
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

export function monthDays(selected) {
  const first = new Date(selected.slice(0, 7) + '-01T00:00:00Z');
  const offset = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((count + offset) / 7) * 7 }, (_, i) => isoDate(+first + (i - offset) * dayMs));
}

export function shiftMonth(selected, delta) {
  const first = new Date(selected.slice(0, 7) + '-01T00:00:00Z');
  return isoDate(first.setUTCMonth(first.getUTCMonth() + delta));
}

export function localTime(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(instant));
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
}

export function calendarItems(events, posts, zone) {
  const manual = events.map((e) => e.allDay ? e : { ...e, start: localTime(e.start, zone), end: localTime(e.end, zone) });
  const scheduled = posts.map((p) => {
    const start = localTime(p.scheduledAt, zone);
    const type = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia', video: 'Video' }[p.kind];
    const network = p.network === 'tiktok' ? 'TikTok' : 'Instagram';
    return { id: 'post-' + p.id, category: 'post', start, end: start, title: p.caption || type || network, location: network + ' · ' + (type || 'Publicación') };
  });
  return [...manual, ...scheduled].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

export function onDay(event, day) {
  if (event.category === 'post') return event.start.slice(0, 10) === day;
  if (event.allDay) return event.start <= day && event.end >= day;
  return event.start.slice(0, 10) <= day && event.end > day + 'T00:00';
}
