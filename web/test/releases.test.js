import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progress, planFor, countdown, releaseOrder, releaseResults } from '../src/releaseData.js';
import { weekAgenda } from '../src/homeData.js';
import { workspaceData } from '../src/workspaceData.js';
import { adsManagerUrl } from '../src/adsData.js';

test('la campaña anterior recibe su propio plan y puede quedarse sin tareas', () => {
  const a = planFor({}), b = planFor({});
  a.tasks[0].done = true;
  assert.equal(progress(a).percent, 11);
  assert.equal(progress(b).done, 0);
  assert.equal(progress(planFor({ room: { tasks: [] } })).percent, 0);
});

test('orden y cuenta regresiva por fecha civil', () => {
  const today = '2027-01-01';
  const days = ['2026-12-28', '', '2027-01-10', '2026-12-31', '2027-01-01', '2027-01-02'];
  const ordered = days.map((date) => ({ date })).sort(releaseOrder(today));
  assert.deepEqual(ordered.map((r) => countdown(r.date, today)), ['Hoy', 'Mañana', 'En 9 días', 'Sin fecha', 'Ayer', 'Hace 4 días']);
});

test('buscador y Mi día abren la sala y notifican el lanzamiento de mañana', () => {
  const data = { events: [], people: [], scheduled: [], history: [], sends: [], gates: [], stories: [], timeZone: 'America/Santiago',
    releases: [{ id: 'a', date: '2027-01-01', name: 'Tema' }, { id: 'b', date: '2027-01-02', name: 'Tema II' }] };
  const view = workspaceData(data, [], false, Date.parse('2027-01-02T01:00Z'));
  assert.equal(view.day[0].target.id, 'a');
  const item = weekAgenda(data, '2027-01-01').find((d) => d.day === '2027-01-01').items[0];
  assert.equal(item.screen, 'lanzamientos');
  assert.equal(item.target.id, 'a');
  assert.equal(view.search.find((v) => v.title === 'Tema').screen, 'lanzamientos');
  assert.ok(view.alerts.some((a) => a.target?.id === 'b'));
});

test('solo suma las piezas publicadas del tema y mantiene monedas y datos faltantes separados', () => {
  const post = { mediaId: '1', status: 'published', network: 'instagram' };
  const posts = [post, { ...post, mediaId: '2', status: 'failed' }, { ...post, mediaId: '3', network: 'tiktok' }];
  const metrics = posts.map((p) => ({ id: p.mediaId, metrics: { views: 23, shares: 0 } }));
  const ads = posts.map((p) => ({ mediaId: p.mediaId, currency: 'CLP', spend: 3200 }));
  const r = releaseResults(posts, metrics, [...ads, { mediaId: '1', currency: 'USD', spend: 10 }]);
  assert.deepEqual(r.totals, { views: 23, saved: null, shares: 0, comments: null });
  assert.deepEqual(r.spend, { CLP: 3200, USD: 10 });
});

test('el enlace abre el conjunto en la cuenta publicitaria correspondiente', () => {
  const url = new URL(adsManagerUrl({ accountId: 'act_123', adsetId: '456' }));
  assert.equal(url.hostname, 'adsmanager.facebook.com');
  assert.equal(url.searchParams.get('act'), '123');
  assert.equal(url.searchParams.get('selected_adset_ids'), '456');
});

test('las revisiones a las 24 y 72 h llevan a resultados y se retiran al día siguiente', () => {
  const start = '2027-01-01T12:00Z';
  const data = { events: [], people: [], scheduled: [], sends: [], gates: [], stories: [], timeZone: 'America/Santiago',
    releases: [{ id: 'a', date: '', name: 'Tema' }],
    history: [{ id: 'p', network: 'instagram', campaignId: 'a', kind: 'reel', status: 'published', doneAt: start, scheduledAt: start }] };
  const alerts = (h) => workspaceData(data, [], false, Date.parse(start) + 3600000 * h).alerts;
  assert.equal(alerts(23).length, 0);
  assert.deepEqual(alerts(24)[0].target, { id: 'a', results: true });
  assert.equal(alerts(49).length, 0);
  assert.match(alerts(75)[0].title, /72 h/);
  assert.equal(alerts(96).length, 0);
});
