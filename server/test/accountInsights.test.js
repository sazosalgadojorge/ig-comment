import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAccountInsights, breakdownValues, splitByFollow, dailySeries, onlineByUtcHour, ranked, isPermissionError,
} from '../src/accountInsights.js';

const tv = (value, rows) => ({ data: [{ total_value: { value, breakdowns: [{ dimension_keys: ['k'], results: rows.map(([k, v]) => ({ dimension_values: [k], value: v })) }] } }] });
const account = { user_id: '1784', username: 'doble', followers_count: 15100, media_count: 400 };
const NOW = Date.parse('2026-12-20T15:00:00Z');

test('alcance: separa seguidores y no seguidores', () => {
  assert.deepEqual(splitByFollow(tv(1000, [['FOLLOWER', 700], ['NON_FOLLOWER', 300]])), { total: 1000, followers: 700, nonFollowers: 300, other: 0 });
  // Sin total, se suma el desglose; lo que no es FOLLOWER ni NON_FOLLOWER queda en `other`.
  assert.deepEqual(splitByFollow(tv(null, [['FOLLOWER', 5], ['NON_FOLLOWER', 2], ['UNKNOWN', 1]])), { total: 8, followers: 5, nonFollowers: 2, other: 1 });
  assert.deepEqual(splitByFollow({ data: [] }), { total: null, followers: null, nonFollowers: null, other: null });
});

test('desglose: suma resultados repetidos y ordena de mayor a menor', () => {
  assert.deepEqual(breakdownValues(tv(null, [['CL', 3], ['CL', 2]])), { CL: 5 });
  assert.deepEqual(ranked(tv(null, [['ES', 10], ['CL', 50], ['AR', 20]])).map((r) => r.key), ['CL', 'AR', 'ES']);
});

test('seguidores por día: la fecha es el día que termina en end_time', () => {
  const res = { data: [{ values: [{ end_time: '2026-12-02T08:00:00+0000', value: 4 }, { end_time: '2026-12-03T08:00:00+0000', value: '7' }] }] };
  assert.deepEqual(dailySeries(res), [{ date: '2026-12-01', value: 4 }, { date: '2026-12-02', value: 7 }]);
});

test('seguidores conectados: promedio por hora pasado a UTC', () => {
  // Día que empieza a las 08:00 UTC: la hora 0 de Meta es la 8 UTC.
  const value = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h), h === 0 ? 100 : 10]));
  const res = { data: [{ values: [
    { end_time: '2026-12-02T08:00:00+0000', value },
    { end_time: '2026-12-03T08:00:00+0000', value: { ...value, 0: 200 } },
    { end_time: '2026-12-04T08:00:00+0000', value: {} }, // días sin datos no cuentan
  ] }] };
  const out = onlineByUtcHour(res);
  assert.equal(out.days, 2);
  assert.equal(out.hoursUtc[8], 150);
  assert.equal(out.hoursUtc[9], 10);
  assert.equal(onlineByUtcHour({ data: [] }), null);
});

test('permiso: reconoce los códigos de Meta', () => {
  assert.ok(isPermissionError({ code: 10, message: '(#10) Application does not have permission for this action' }));
  assert.ok(isPermissionError({ code: 200, message: 'x' }));
  assert.ok(!isPermissionError({ code: 100, message: 'Invalid parameter' }));
});

function fakeGet(handler) {
  const calls = [];
  const get = async (path, q) => {
    calls.push({ path, q });
    return handler(q);
  };
  return { get, calls };
}

test('arma todos los bloques con las consultas que pide Meta', async () => {
  const { get, calls } = fakeGet((q) => {
    if (q.metric === 'reach') return tv(1000, [['FOLLOWER', 600], ['NON_FOLLOWER', 400]]);
    if (q.metric === 'views') return tv(5000, [['FOLLOWER', 3000], ['NON_FOLLOWER', 2000]]);
    if (q.metric === 'follows_and_unfollows') return tv(null, [['FOLLOWER', 30], ['NON_FOLLOWER', 12]]);
    if (q.metric === 'follower_count') return { data: [{ values: [{ end_time: '2026-12-19T08:00:00+0000', value: 5 }] }] };
    if (q.metric === 'online_followers') return { data: [{ values: [{ end_time: '2026-12-19T08:00:00+0000', value: { 0: 1 } }] }] };
    if (q.metric === 'profile_views') return { data: [{ total_value: { value: 77 } }] };
    if (q.metric === 'follower_demographics') return tv(null, [[{ country: 'CL', age: '25-34', gender: 'F' }[q.breakdown], 9]]);
    throw new Error('inesperado');
  });
  const r = await buildAccountInsights({ days: 28, now: NOW, account, get });
  assert.deepEqual(r.reach, { total: 1000, followers: 600, nonFollowers: 400, other: 0 });
  assert.equal(r.views.nonFollowers, 2000);
  assert.deepEqual(r.follows, { follows: 30, unfollows: 12 });
  assert.deepEqual(r.followerCount, [{ date: '2026-12-18', value: 5 }]);
  assert.equal(r.online.hoursUtc[8], 1);
  assert.deepEqual(r.demographics.country, [{ key: 'CL', value: 9 }]);
  assert.deepEqual(r.demographics.gender, [{ key: 'F', value: 9 }]);
  assert.equal(r.account.followers, 15100);
  assert.equal(r.profileViews, 77);
  assert.deepEqual(r.errors, {});
  assert.equal(r.missingPermission, false);
  // Todas a la cuenta, y el período dentro de los 30 días que acepta Meta.
  assert.ok(calls.every((c) => c.path === '1784/insights'));
  const reach = calls.find((c) => c.q.metric === 'reach').q;
  assert.equal(reach.breakdown, 'follow_type');
  assert.equal(reach.metric_type, 'total_value');
  assert.ok(Number(reach.until) - Number(reach.since) < 28 * 86400);
});

test('un bloque que falla no tapa a los demás', async () => {
  const { get } = fakeGet((q) => {
    if (q.metric === 'online_followers') throw Object.assign(new Error('Not enough users'), { status: 400, code: 3006 });
    if (q.metric === 'follower_count') return { data: [] };
    return tv(10, [['FOLLOWER', 10]]);
  });
  const r = await buildAccountInsights({ days: 7, now: NOW, account, get });
  assert.equal(r.online, null);
  assert.equal(r.errors.online.permission, false);
  assert.equal(r.reach.followers, 10);
  assert.deepEqual(r.followerCount, []);
  assert.equal(r.missingPermission, false);
});

test('demografía: si Meta pide timeframe, reintenta con this_month', async () => {
  const { get, calls } = fakeGet((q) => {
    if (q.metric === 'follower_demographics' && !q.timeframe) throw Object.assign(new Error('timeframe is required'), { status: 400, code: 100 });
    if (q.metric === 'follower_demographics') return tv(null, [['ES', 3]]);
    return { data: [] };
  });
  const r = await buildAccountInsights({ days: 7, now: NOW, account, get });
  assert.deepEqual(r.demographics.country, [{ key: 'ES', value: 3 }]);
  assert.ok(calls.some((c) => c.q.timeframe === 'this_month'));
});

test('sin permiso de métricas: lo marca para mostrar qué hacer', async () => {
  const { get, calls } = fakeGet(() => {
    throw Object.assign(new Error('(#10) Application does not have permission for this action'), { status: 403, code: 10 });
  });
  const r = await buildAccountInsights({ days: 28, now: NOW, account, get });
  assert.equal(r.missingPermission, true);
  assert.equal(r.reach, null);
  assert.ok(r.errors.reach.permission);
  // La demografía reintenta una vez con timeframe y sigue marcando el permiso.
  assert.equal(calls.filter((c) => c.q.timeframe).length, 3);
  assert.ok(r.errors.demographics_country.permission);
});

test('mensajes de Meta en palabras simples', async () => {
  const { friendlyMessage } = await import('../src/accountInsights.js');
  assert.match(friendlyMessage({ code: 3006, message: '(#3006) Not enough users' }), /suficientes datos/);
  assert.match(friendlyMessage({ code: 190, message: 'Invalid OAuth access token' }), /token de Instagram venció/);
  assert.match(friendlyMessage({ code: 4, message: 'Application request limit reached' }), /limitó las consultas/);
  assert.equal(friendlyMessage({ code: 100, message: 'Otra cosa' }), 'Otra cosa');
});

test('un bloque sin suficientes datos se explica en español', async () => {
  const get = async (path, q) => {
    if (q.metric === 'online_followers') throw Object.assign(new Error('(#3006) Not enough users'), { status: 400, code: 3006 });
    return { data: [] };
  };
  const r = await buildAccountInsights({ days: 7, now: NOW, account, get });
  assert.match(r.errors.online.message, /suficientes datos/);
});

test('alcance: si Meta rechaza el desglose por seguidores, muestra el total y la razón real', async () => {
  const { get, calls } = fakeGet((q) => {
    if (q.metric === 'reach' && q.breakdown) throw Object.assign(new Error('(#10) Application does not have permission for this action'), { status: 403, code: 10 });
    if (q.metric === 'reach') return { data: [{ total_value: { value: 4200 } }] };
    return tv(10, [['FOLLOWER', 6], ['NON_FOLLOWER', 4]]);
  });
  const r = await buildAccountInsights({ days: 28, now: NOW, account, get });
  assert.equal(r.reach.total, 4200);
  assert.equal(r.reach.nonFollowers, null);
  assert.equal(r.reach.splitError.permission, true);
  assert.match(r.reach.splitError.meta, /#10/);
  assert.equal(r.errors.reach, undefined);
  assert.equal(r.views.nonFollowers, 4);
  assert.ok(calls.some((c) => c.q.metric === 'reach' && !c.q.breakdown));
});

test('alcance: un token vencido no se disfraza de falta de desglose', async () => {
  const { get } = fakeGet((q) => {
    if (q.metric === 'reach') throw Object.assign(new Error('Invalid OAuth access token'), { status: 400, code: 190 });
    return { data: [] };
  });
  const r = await buildAccountInsights({ days: 7, now: NOW, account, get });
  assert.equal(r.reach, null);
  assert.match(r.errors.reach.message, /venció/);
});

test('vistas: se separan con follow_type, el desglose que acepta Meta', async () => {
  const { get, calls } = fakeGet(() => ({ data: [] }));
  await buildAccountInsights({ days: 28, now: NOW, account, get });
  assert.equal(calls.find((c) => c.q.metric === 'views').q.breakdown, 'follow_type');
});

test('error 10: junta lo que se ve del token y dice la causa más probable', async () => {
  const { diagnosisHints } = await import('../src/accountInsights.js');
  const perms = (list) => list.map((permission) => ({ permission, status: 'granted' }));
  const base = { igUserId: '1784', app: { name: 'Graph API Explorer' }, permissions: perms(['instagram_basic', 'instagram_manage_insights', 'pages_read_engagement']) };
  // Sin la página conectada a la cuenta.
  assert.equal(diagnosisHints({ ...base, pages: [{ name: 'Otra', tasks: ['ANALYZE'], igId: '999' }] })[0].kind, 'page');
  // Con la página pero sin la tarea de ver estadísticas.
  const tasks = diagnosisHints({ ...base, pages: [{ name: 'Doble S', tasks: ['MODERATE'], igId: '1784' }] });
  assert.equal(tasks[0].kind, 'tasks');
  assert.match(tasks[0].text, /Doble S/);
  // Falta un permiso.
  assert.equal(diagnosisHints({ ...base, permissions: perms(['instagram_basic']), pages: [{ name: 'Doble S', tasks: ['ANALYZE'], igId: '1784' }] })[0].kind, 'permission');
  // Todo bien: menciona la app de Graph API Explorer.
  const ok = diagnosisHints({ ...base, pages: [{ name: 'Doble S', tasks: ['ANALYZE', 'MODERATE'], igId: '1784' }] });
  assert.equal(ok[0].kind, 'unknown');
  assert.match(ok[0].text, /Graph API Explorer/);
});

test('error 10: solo entonces se revisa el token', async () => {
  let asked = 0;
  const tokenFacts = async () => { asked++; return { igUserId: '1784', app: null, permissions: [], pages: [] }; };
  const fail10 = fakeGet((q) => { if (q.metric === 'online_followers') throw Object.assign(new Error('(#10) Application does not have permission for this action'), { status: 403, code: 10 }); return { data: [] }; });
  const r = await buildAccountInsights({ days: 7, now: NOW, account, get: fail10.get, tokenFacts });
  assert.equal(asked, 1);
  assert.ok(r.diagnosis.hints.length >= 1);
  const fine = fakeGet(() => ({ data: [] }));
  const r2 = await buildAccountInsights({ days: 7, now: NOW, account, get: fine.get, tokenFacts });
  assert.equal(asked, 1);
  assert.equal(r2.diagnosis, null);
});

test('visitas al perfil: total del período, y si Meta la rechaza solo falta ese número', async () => {
  const ok = fakeGet((q) => (q.metric === 'profile_views' ? { data: [{ total_value: { value: 321 } }] } : { data: [] }));
  const r = await buildAccountInsights({ days: 7, now: NOW, account, get: ok.get });
  assert.equal(r.profileViews, 321);
  const pv = ok.calls.find((c) => c.q.metric === 'profile_views');
  assert.equal(pv.q.metric_type, 'total_value');
  assert.equal(pv.q.period, 'day');

  const bad = fakeGet((q) => {
    if (q.metric === 'profile_views') throw Object.assign(new Error('(#100) metric not supported'), { status: 400, code: 100 });
    return { data: [] };
  });
  const r2 = await buildAccountInsights({ days: 7, now: NOW, account, get: bad.get });
  assert.equal(r2.profileViews, null);
  assert.ok(r2.errors.profileViews);
  assert.equal(r2.missingPermission, false);
});

test('error 10 sin página: ofrece el token de Unified login, que no necesita página', async () => {
  const { diagnosisHints } = await import('../src/accountInsights.js');
  const facts = { igUserId: '1784', app: { name: 'Graph API Explorer' }, pages: [],
    permissions: ['instagram_basic', 'instagram_manage_insights', 'pages_read_engagement'].map((permission) => ({ permission, status: 'granted' })) };
  const [hint] = diagnosisHints(facts);
  assert.equal(hint.kind, 'page');
  assert.match(hint.text, /Unified login/);
  assert.match(hint.text, /no necesita página/);
});
