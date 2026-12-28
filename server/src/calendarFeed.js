import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from './store.js';
import { isMock } from './meta.js';
import { listEvents } from './calendar.js';
import { releaseDates } from './library.js';
import { listPosts, zonedToUtc } from './publish.js';
import { localNow, timeZone } from './repostSchedule.js';

const compact = (s) => s.replace(/[-:]/g, '');
const utc = (value) => compact(new Date(value).toISOString().slice(0, 19)) + 'Z';
const escapeText = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');

function fold(line) {
  let result = '', bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

function localStamp(value, zone) {
  const { date, minutes } = localNow(Date.parse(value), zone);
  const pad = (n) => String(n).padStart(2, '0');
  return compact(date) + 'T' + pad(Math.floor(minutes / 60)) + pad(minutes % 60) + '00';
}

// El feed solo comparte títulos y fechas. Los eventos de día completo tienen fin exclusivo en iCalendar.
export function calendarFile(events, releases, scheduled, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FlashReply//Agenda//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:FlashReply'];
  function event(id, title, fields) {
    lines.push('BEGIN:VEVENT', 'UID:' + id + '@flashreply', 'DTSTAMP:' + utc(now),
      'SUMMARY:' + escapeText(title), ...fields, 'END:VEVENT');
  }
  for (const e of events) {
    const zone = e.timeZone || timeZone();
    const fields = e.allDay ? [
      'DTSTART;VALUE=DATE:' + compact(e.start),
      'DTEND;VALUE=DATE:' + compact(new Date(Date.parse(e.end) + 86400000).toISOString().slice(0, 10)),
    ] : e.repeat ? [
      'DTSTART;TZID=' + zone + ':' + localStamp(e.start, zone),
      'DTEND;TZID=' + zone + ':' + localStamp(e.end, zone),
    ] : ['DTSTART:' + utc(e.start), 'DTEND:' + utc(e.end)];
    if (e.repeat) {
      const until = e.until && (e.allDay ? compact(e.until) : utc(zonedToUtc(e.until + 'T23:59', zone)));
      fields.push('RRULE:FREQ=' + e.repeat.toUpperCase() + (until ? ';UNTIL=' + until : ''));
    }
    event('event-' + e.id, e.title, fields);
  }
  for (const r of releases) {
    if (r.date) event('release-' + r.id, 'Lanzamiento · ' + r.name, ['DTSTART;VALUE=DATE:' + compact(r.date)]);
  }
  for (const p of scheduled) {
    event('post-' + p.id, 'Publicación · ' + (p.network === 'tiktok' ? 'TikTok' : 'Instagram'), ['DTSTART:' + utc(p.scheduledAt)]);
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}

export function feedKey(file) {
  let queue = Promise.resolve();
  async function update(method) {
    if (method === 'DELETE') {
      await unlink(file).catch((e) => { if (e.code !== 'ENOENT') throw e; });
      return null;
    }
    const value = await readFile(file, 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; });
    if (/^[a-f0-9]{64}$/.test(value)) return value;
    if (method !== 'POST') return null;
    const key = randomBytes(32).toString('hex');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file + '.tmp', key, { mode: 0o600 });
    await rename(file + '.tmp', file);
    return key;
  }
  return (method) => {
    const result = queue.then(() => update(method));
    queue = result.catch(() => {});
    return result;
  };
}

export function mountCalendarFeed(app, wrap) {
  const key = feedKey(path.join(dataDir, isMock() ? 'agenda.mock.key' : 'agenda.key'));
  async function download(res) {
    const [events, releases, posts] = await Promise.all([listEvents(), releaseDates(), listPosts()]);
    res.set('Cache-Control', 'private, no-store').attachment('FlashReply.ics').type('text/calendar')
      .send(calendarFile(events, releases, posts.scheduled));
  }
  app.get('/agenda/:key.ics', wrap(async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
    if (!/^[a-f0-9]{64}$/.test(req.params.key) || req.params.key !== await key()) return res.sendStatus(404);
    await download(res);
  }));
  app.get('/api/calendar/export', wrap(async (req, res) => download(res)));
  for (const method of ['get', 'post', 'delete']) {
    app[method]('/api/calendar/feed', wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store').json({ token: await key(req.method) });
    }));
  }
}
