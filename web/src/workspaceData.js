import { calendarItems, feeAskDay, feeBalance, feePaid, feeQuestions, formatMoney, localTime, onDay, shiftDay } from './calendarData.js';
import { SCREENS } from './nav.js';

const ALERT_LIMIT = 20;
const ALERT_AGE = 30 * 86400000;

export function workspaceData(data, autos, offline, now = Date.now()) {
  const search = Object.entries(SCREENS).map(([screen, title]) => ({ screen, title, detail: 'Sección' }));
  const activity = [], alerts = [], day = [];
  const notify = (key, title, screen, target, detail, date, pending = false) => {
    const timestamp = Date.parse(date);
    const at = Number.isFinite(timestamp) ? timestamp : now;
    if (pending || now - at <= ALERT_AGE) alerts.push({ key, title, screen, target, detail, at, pending });
  };
  const recent = (at, title, screen, target, action) => {
    if (at) activity.push({ at, title, screen, target, action });
  };
  if (offline) notify('instagram', 'Revisa la conexión con Instagram', 'ajustes', null, '', null, true);
  for (const a of autos) {
    if (['stopped', 'error'].includes(a.status)) notify('auto' + a.mediaId + a.startedAt, 'Automatización detenida', 'dms', { id: a.mediaId }, a.error || a.mediaId, a.lastCheck || a.startedAt);
    recent(a.startedAt, 'Automatización iniciada', 'dms', { id: a.mediaId });
  }
  if (data) {
    const local = localTime(now, data.timeZone);
    const today = local.slice(0, 10);
    const tomorrow = shiftDay(today, 1);
    for (const r of data.releases || []) {
      const target = { id: r.id };
      const screen = 'lanzamientos';
      search.push({ title: r.name, detail: ['Lanzamiento', r.date].filter(Boolean).join(' · '), screen, target });
      if (r.date === today) day.push({ title: r.name, detail: 'Lanzamiento', screen, target });
      if (r.date === tomorrow) notify('release' + r.id + r.date, 'Mañana · ' + r.name, screen, target, 'Lanzamiento');
    }
    const minutes = (v) => Date.parse(v + ':00Z') / 60000;
    for (const e of calendarItems(data.events, [], data.timeZone)) {
      const target = { id: e.id, day: e.start.slice(0, 10) };
      search.push({ title: e.title, detail: [target.day, e.location].filter(Boolean).join(' · '), screen: 'calendario', target });
      recent(e.updatedAt, e.title, 'calendario', target, 'Evento actualizado');
    }
    // La clave cambia con cada recordatorio para que la pregunta vuelva a contar como no leída.
    for (const e of feeQuestions(calendarItems(data.events, [], data.timeZone), local)) {
      const left = formatMoney(feeBalance(e.fee), e.fee.currency);
      notify('fee' + e.id + (e.fee.remindAt || ''), '¿Te pagaron «' + e.title + '»?', 'cobros', null,
        [feePaid(e.fee) ? 'Falta ' + left : left, e.fee.client].filter(Boolean).join(' · '), feeAskDay(e), true);
      alerts.at(-1).fee = { event: e, today };
    }
    for (const e of calendarItems(data.events, [], data.timeZone, today, tomorrow)) {
      const date = e.start.slice(0, 10);
      const target = { id: e.id, day: date };
      const detail = e.allDay ? 'Todo el día' : e.start.slice(11);
      if (onDay(e, today)) day.push({ title: e.title, screen: 'calendario', detail: date < today ? 'En curso' : detail, target });
      const left = minutes(e.allDay ? date + 'T09:00' : e.start) - minutes(local);
      if (e.reminder && left <= +e.reminder && left >= -30) {
        notify('rem' + e.id + e.start, e.title, 'calendario', target, (date === today ? 'Hoy' : 'Mañana') + ' · ' + detail, null, true);
      } else if (date === tomorrow) notify('next' + e.id + e.start, 'Mañana · ' + e.title, 'calendario', target, detail);
    }
    const pending = data.people.filter((c) => !c.followUp && c.role === 'Productor' && c.stage === 'Por contactar');
    if (pending.length) notify('producers' + pending.length, pending.length === 1 ? 'Un productor por contactar' : pending.length + ' productores por contactar',
      'networking', { producers: true }, 'Sin seguimiento programado');
    for (const c of data.people) {
      const target = { id: c.id };
      const screen = c.role === 'Sello' ? 'sellos' : 'networking';
      search.push({ title: c.name, detail: [c.role, c.instagram, c.genre, screen === 'sellos' && c.arContact, c.tags].filter(Boolean).join(' · '), screen, target });
      recent(c.updatedAt, c.name, screen, target, screen === 'sellos' ? 'Sello actualizado' : 'Contacto actualizado');
      if (c.followUp === today) day.push({ title: c.name, detail: 'Seguimiento', screen, target });
      if (c.followUp && c.followUp <= today) notify('follow' + c.id + c.followUp, 'Contactar a ' + c.name, screen, target, c.role + ' · ' + c.followUp, c.followUp, true);
    }
    for (const p of [...data.scheduled, ...data.history]) {
      const target = { id: p.id };
      const title = p.caption || p.kind;
      const detail = p.network + ' · ' + localTime(p.scheduledAt, data.timeZone).replace('T', ' ');
      search.push({ title, detail, screen: 'programadas', target });
      recent(p.doneAt || p.createdAt, title, 'programadas', target, ({ published: 'Publicación realizada', failed: 'Publicación fallida', missed: 'Publicación atrasada', canceled: 'Publicación cancelada' }[p.status] || 'Publicación programada'));
      if (p.status === 'published' && p.network === 'instagram' && p.campaignId && data.releases?.some((r) => r.id === p.campaignId)) {
        const age = (now - Date.parse(p.doneAt)) / 3600000;
        const hour = age >= 72 ? 72 : 24;
        if (age >= hour && age < hour + 24) {
          notify('review' + p.id + '-' + hour, 'Revisar resultados a las ' + hour + ' h', 'lanzamientos',
            { id: p.campaignId, results: true }, title, new Date(Date.parse(p.doneAt) + hour * 3600000).toISOString());
        }
      }
      if (['failed', 'missed'].includes(p.status) || p.automation?.status === 'failed') {
        notify('post' + p.id + p.doneAt, p.automation?.status === 'failed' ? 'Falló la automatización al publicar' : 'Publicación sin completar', 'programadas', target, title, p.doneAt || p.scheduledAt);
      }
    }
    for (const g of data.gates) {
      const target = { id: g.id };
      search.push({ title: g.title, detail: g.artist, screen: 'descargas', target });
      recent(g.updatedAt, g.title, 'descargas', target, 'Página de descarga actualizada');
      const level = Math.floor(g.stats.downloads / 100) * 100;
      if (level) notify('downloads' + g.id + level, g.title, 'descargas', target, 'Alcanzó ' + level + ' descargas', g.milestoneAt || g.updatedAt);
    }
    for (const s of data.sends) recent(s.at, 'Respuesta a @' + (s.username || 'usuario'), 'dms', { id: s.mediaId });
    for (const s of data.stories) {
      if (s.status === 'sent') recent(s.sentAt || s.at, 'Respuesta a historia enviada', 'historias');
      if (['failed', 'pending'].includes(s.status)) notify('story' + s.id + s.status, s.status === 'failed' ? 'Falló una respuesta' : 'Historia pendiente de respuesta', 'historias', null, '', s.at, s.status === 'pending');
    }
  }
  activity.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  alerts.sort((a, b) => Number(b.pending) - Number(a.pending) || b.at - a.at);
  return { search, activity: activity.slice(0, 6), day, alerts: alerts.slice(0, ALERT_LIMIT) };
}
