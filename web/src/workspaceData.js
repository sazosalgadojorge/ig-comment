import { calendarItems, localTime, onDay, shiftDay } from './calendarData.js';
import { SCREENS } from './nav.js';

export function workspaceData(data, autos, offline, now = Date.now()) {
  const search = Object.entries(SCREENS).map(([screen, title]) => ({ screen, title, detail: 'Sección' }));
  const activity = [], alerts = [], day = [];
  const notify = (key, title, screen, target, detail) => alerts.push({ key, title, screen, target, detail });
  const recent = (at, title, screen, target) => {
    if (at) activity.push({ at, title, screen, target, detail: new Date(at).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) });
  };
  if (offline) notify('instagram', 'Revisa la conexión con Instagram', 'ajustes');
  for (const a of autos) {
    if (['stopped', 'error'].includes(a.status)) notify('auto' + a.mediaId + a.startedAt, 'Automatización detenida', 'dms', { id: a.mediaId }, a.error || a.mediaId);
    recent(a.startedAt, 'Automatización iniciada', 'dms', { id: a.mediaId });
  }
  if (data) {
    const local = localTime(now, data.timeZone);
    const today = local.slice(0, 10);
    const tomorrow = shiftDay(today, 1);
    const minutes = (v) => Date.parse(v + ':00Z') / 60000;
    for (const e of calendarItems(data.events, [], data.timeZone)) {
      const target = { id: e.id, day: e.start.slice(0, 10) };
      search.push({ title: e.title, detail: [target.day, e.location].filter(Boolean).join(' · '), screen: 'calendario', target });
      recent(e.updatedAt, 'Evento · ' + e.title, 'calendario', target);
    }
    for (const e of calendarItems(data.events, [], data.timeZone, today, tomorrow)) {
      const date = e.start.slice(0, 10);
      const target = { id: e.id, day: date };
      const detail = e.allDay ? 'Todo el día' : e.start.slice(11);
      if (onDay(e, today)) day.push({ title: e.title, screen: 'calendario', detail: date < today ? 'En curso' : detail, target });
      const left = minutes(e.allDay ? date + 'T09:00' : e.start) - minutes(local);
      if (e.reminder && left <= +e.reminder && left >= -30) {
        notify('rem' + e.id + e.start, e.title, 'calendario', target, (date === today ? 'Hoy' : 'Mañana') + ' · ' + detail);
      } else if (date === tomorrow) notify('next' + e.id + e.start, 'Mañana · ' + e.title, 'calendario', target, detail);
    }
    const pending = data.people.filter((c) => !c.followUp && c.role === 'Productor' && c.stage === 'Por contactar');
    if (pending.length) notify('producers' + pending.length, pending.length === 1 ? 'Un productor por contactar' : pending.length + ' productores por contactar',
      'networking', { producers: true }, 'Sin seguimiento programado');
    for (const c of data.people) {
      const target = { id: c.id };
      search.push({ title: c.name, detail: [c.role, c.instagram, c.tags].filter(Boolean).join(' · '), screen: 'networking', target });
      recent(c.updatedAt, 'Contacto · ' + c.name, 'networking', target);
      if (c.followUp === today) day.push({ title: c.name, detail: 'Seguimiento', screen: 'networking', target });
      if (c.followUp && c.followUp <= today) notify('follow' + c.id + c.followUp, 'Contactar a ' + c.name, 'networking', target, c.role + ' · ' + c.followUp);
    }
    for (const p of [...data.scheduled, ...data.history]) {
      const target = { id: p.id };
      const title = p.caption || p.kind;
      const detail = p.network + ' · ' + localTime(p.scheduledAt, data.timeZone).replace('T', ' ');
      search.push({ title, detail, screen: 'programadas', target });
      recent(p.doneAt || p.createdAt, ({ published: 'Publicada', failed: 'Falló', missed: 'Atrasada', canceled: 'Cancelada' }[p.status] || 'Programada') + ' · ' + title, 'programadas', target);
      if (['failed', 'missed'].includes(p.status) || p.automation?.status === 'failed') {
        notify('post' + p.id + p.doneAt, p.automation?.status === 'failed' ? 'Falló la automatización al publicar' : 'Publicación sin completar', 'programadas', target, title);
      }
    }
    for (const g of data.gates) {
      const target = { id: g.id };
      search.push({ title: g.title, detail: g.artist, screen: 'descargas', target });
      recent(g.updatedAt, 'Descarga · ' + g.title, 'descargas', target);
      const level = Math.floor(g.stats.downloads / 100) * 100;
      if (level) notify('downloads' + g.id + level, g.title, 'descargas', target, 'Alcanzó ' + level + ' descargas');
    }
    for (const s of data.sends) recent(s.at, 'Respuesta a @' + (s.username || 'usuario'), 'dms', { id: s.mediaId });
    for (const s of data.stories) {
      if (s.status === 'sent') recent(s.sentAt || s.at, 'Respuesta a historia enviada', 'historias');
      if (['failed', 'pending'].includes(s.status)) notify('story' + s.id + s.status, s.status === 'failed' ? 'Falló una respuesta' : 'Historia pendiente de respuesta', 'historias');
    }
  }
  activity.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { search, activity: activity.slice(0, 6), day, alerts };
}
