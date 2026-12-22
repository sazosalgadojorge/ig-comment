// Métricas de la cuenta (no de un reel): alcance a quienes no te siguen, seguidores nuevos por día,
// a qué hora están conectados tus seguidores y de dónde son, qué edad y qué género tienen.
// Solo lee. Cada bloque se pide por separado: si Meta rechaza uno, los demás se muestran igual.
import { getAccountInfo, getTokenFacts, getUserInsights, isMock, memo } from './meta.js';

export const PERIODS = [7, 14, 28];
const DAY_S = 24 * 3600;

// Meta responde 10, 200 o 3 cuando el token no tiene el permiso de métricas.
export function isPermissionError(e) {
  return [10, 200, 3].includes(Number(e?.code)) || /permission|permiso/i.test(e?.message || '');
}

// Error de un bloque para la pantalla: el mensaje de Meta y si es por falta de permiso.
// Los mensajes más comunes de Meta, en palabras simples; el resto se muestra tal cual.
export function friendlyMessage(e) {
  const msg = e?.message || 'Error desconocido';
  if (Number(e?.code) === 3006 || /not enough users/i.test(msg)) return 'Instagram todavía no tiene suficientes datos para mostrar esto.';
  if (Number(e?.code) === 190) return 'El token de Instagram venció o no es válido: genera uno nuevo y actualiza IG_ACCESS_TOKEN.';
  if (Number(e?.code) === 4 || Number(e?.code) === 17 || Number(e?.code) === 80002) return 'Meta limitó las consultas por un rato. Prueba «Actualizar» en unos minutos.';
  return msg;
}
// `meta` guarda el texto original de Meta, para que la pantalla diga la razón real y no solo «falta el permiso».
const sectionError = (e) => ({ message: friendlyMessage(e), permission: isPermissionError(e), meta: e?.message || null, code: e?.code ?? null });

// Qué explica un error 10 (Meta: «Application does not have permission for this action») según lo que se ve del
// token. Meta lo devuelve cuando falta un permiso, cuando el usuario no tiene la tarea de analizar en la página de
// Facebook conectada a la cuenta de Instagram, o cuando el token no ve esa página. Va de lo más seguro a lo menos.
export const INSIGHTS_PERMISSIONS = ['instagram_basic', 'instagram_manage_insights', 'pages_read_engagement'];
export function diagnosisHints(facts) {
  const hints = [];
  if (!facts) return hints;
  const granted = new Set((facts.permissions || []).filter((p) => p.status === 'granted').map((p) => p.permission));
  if (facts.permissions) {
    const missing = INSIGHTS_PERMISSIONS.filter((p) => !granted.has(p));
    if (missing.length) hints.push({ kind: 'permission', text: `Al token le falta: ${missing.join(', ')}.` });
  }
  if (facts.pages) {
    const page = facts.pages.find((p) => p.igId && p.igId === facts.igUserId);
    if (!page) {
      // Un token de usuario (p. ej. del Explorador de la API) llega a la cuenta por la página de Facebook. Sin página,
      // el camino es el token de «API setup with Unified login» de la propia app, que no necesita página.
      hints.push({ kind: 'page', text: (facts.pages.length
        ? 'El token no ve una página de Facebook conectada a esta cuenta de Instagram (IG_USER_ID).'
        : 'El token no ve ninguna página de Facebook.')
        + ' Con un token de tu perfil personal (como el del Explorador de la API), Meta pide esa página para alcance, horarios y audiencia.'
        + ' Si no quieres crear una página, genera el token en tu app, en «API setup with Unified login», con el permiso instagram_manage_insights: ese token no necesita página.' });
    } else if (!page.tasks.some((t) => ['ANALYZE', 'MANAGE'].includes(t))) {
      hints.push({ kind: 'tasks', text: `En la página «${page.name}» tu usuario no tiene la tarea de ver estadísticas (ANALYZE); tiene: ${page.tasks.join(', ') || 'ninguna'}. Meta la pide para estas métricas.` });
    }
  }
  if (!hints.length) {
    const explorer = /explorer/i.test(facts.app?.name || '');
    hints.push({ kind: 'unknown', text: explorer
      ? 'Los permisos y la página se ven bien. El token se generó con la app «Graph API Explorer» de Meta, no con tu app; Meta puede restringirle algunas métricas. Generarlo desde tu propia app es lo próximo que probaría.'
      : 'Los permisos y la página se ven bien, y Meta igual rechaza estas métricas. No se ve la causa desde aquí.' });
  }
  return hints;
}

// Resultados de un `total_value` con desglose: { FOLLOWER: 800, NON_FOLLOWER: 434 }.
export function breakdownValues(res) {
  const out = {};
  for (const b of res?.data?.[0]?.total_value?.breakdowns || []) {
    for (const r of b.results || []) {
      const key = (r.dimension_values || []).join(' · ');
      out[key] = (out[key] || 0) + (Number(r.value) || 0);
    }
  }
  return out;
}

const totalValue = (res) => {
  const v = res?.data?.[0]?.total_value?.value;
  return v == null ? null : Number(v);
};

// Seguidores vs no seguidores. Meta usa FOLLOWER / NON_FOLLOWER (a veces también UNKNOWN).
export function splitByFollow(res) {
  const by = breakdownValues(res);
  const followers = by.FOLLOWER ?? null;
  const nonFollowers = by.NON_FOLLOWER ?? null;
  const parts = Object.values(by).reduce((a, b) => a + b, 0);
  const total = totalValue(res) ?? (Object.keys(by).length ? parts : null);
  return { total, followers, nonFollowers, other: Object.keys(by).length ? Math.max(0, parts - (followers || 0) - (nonFollowers || 0)) : null };
}

// Seguidores nuevos por día: [{ date: '2026-12-01', value: 12 }]. `end_time` marca el fin del día (la medianoche
// de la zona de Meta, p. ej. 08:00 UTC); 12 h antes cae siempre dentro del día que se midió.
export function dailySeries(res) {
  return (res?.data?.[0]?.values || [])
    .map((v) => ({ date: new Date(Date.parse(v.end_time) - 12 * 3600 * 1000).toISOString().slice(0, 10), value: Number(v.value) || 0 }))
    .filter((d) => d.date && !Number.isNaN(Date.parse(d.date)));
}

// Seguidores conectados por hora. Meta da, por cada día, un objeto { "0": n, …, "23": n } con las horas de su
// zona (el día empieza a la hora UTC de `end_time`). Se devuelve el promedio por hora UTC (índice 0 = 00:00 UTC),
// para que el navegador lo pase a la hora de quien mira.
export function onlineByUtcHour(res) {
  const sums = Array(24).fill(0);
  const counts = Array(24).fill(0);
  let days = 0;
  for (const v of res?.data?.[0]?.values || []) {
    if (!v?.value || typeof v.value !== 'object' || !Object.keys(v.value).length) continue;
    const startUtc = Number.isNaN(Date.parse(v.end_time)) ? 0 : new Date(v.end_time).getUTCHours();
    days++;
    for (const [h, n] of Object.entries(v.value)) {
      const hour = Number(h);
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
      const utc = (hour + startUtc) % 24;
      sums[utc] += Number(n) || 0;
      counts[utc]++;
    }
  }
  if (!days) return null;
  return { days, hoursUtc: sums.map((s, i) => (counts[i] ? Math.round(s / counts[i]) : 0)) };
}

// Desglose demográfico ordenado de mayor a menor: [{ key: 'CL', value: 5000 }].
export function ranked(res) {
  return Object.entries(breakdownValues(res))
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => b.value - a.value);
}

const DEMOGRAPHICS = ['country', 'age', 'gender'];

// Arma todas las métricas con `get(path, query)` (inyectable para pruebas).
export async function buildAccountInsights({ days = 28, now = Date.now(), account, get, tokenFacts = async () => null }) {
  const until = Math.floor(now / 1000);
  const since = until - days * DAY_S + 60; // un minuto de margen: Meta rechaza un inicio de más de 30 días
  const igId = account.user_id;
  const range = { since: new Date(since * 1000).toISOString(), until: new Date(until * 1000).toISOString(), days };
  const errors = {};
  const run = async (name, fn) => {
    try {
      return await fn();
    } catch (e) {
      errors[name] = sectionError(e);
      return null;
    }
  };
  const ins = (query) => get(`${igId}/insights`, query);
  const window = { period: 'day', since: String(since), until: String(until) };

  // Demografía: con algunas versiones de la API hace falta `timeframe`; si Meta rechaza la consulta, se reintenta con él.
  const demographic = (breakdown) => run(`demographics_${breakdown}`, async () => {
    const q = { metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value', breakdown };
    try {
      return ranked(await ins(q));
    } catch (e) {
      if (!(e.status >= 400 && e.status < 500) || Number(e.code) === 190) throw e;
      return ranked(await ins({ ...q, timeframe: 'this_month' }));
    }
  });

  const [reach, views, follows, followerCount, online, profileViews, dailyReach, ...demo] = await Promise.all([
    // Meta a veces rechaza el desglose `follow_type` del alcance (incluso con el permiso de métricas, con un
    // error de «permiso») aunque acepte el alcance total. Entonces se pide el total y se dice por qué falta el desglose.
    run('reach', async () => {
      try {
        return splitByFollow(await ins({ ...window, metric: 'reach', metric_type: 'total_value', breakdown: 'follow_type' }));
      } catch (e) {
        if (!(e.status >= 400 && e.status < 500) || Number(e.code) === 190) throw e;
        const total = totalValue(await ins({ ...window, metric: 'reach', metric_type: 'total_value' }));
        return { total, followers: null, nonFollowers: null, other: null, splitError: sectionError(e) };
      }
    }),
    run('views', async () => splitByFollow(await ins({ ...window, metric: 'views', metric_type: 'total_value', breakdown: 'follow_type' }))),
    run('follows', async () => {
      const by = breakdownValues(await ins({ ...window, metric: 'follows_and_unfollows', metric_type: 'total_value', breakdown: 'follow_type' }));
      return { follows: by.FOLLOWER ?? null, unfollows: by.NON_FOLLOWER ?? null };
    }),
    run('followerCount', async () => dailySeries(await ins({ ...window, metric: 'follower_count' }))),
    run('online', async () => onlineByUtcHour(await ins({ metric: 'online_followers', period: 'lifetime', since: String(since), until: String(until) }))),
    // Visitas al perfil en el período (la franja del Inicio). Si Meta la rechaza, solo falta ese número.
    run('profileViews', async () => totalValue(await ins({ ...window, metric: 'profile_views', metric_type: 'total_value' }))),
    run('dailyReach', async () => dailySeries(await ins({ ...window, metric: 'reach', metric_type: 'time_series' }))),
    ...DEMOGRAPHICS.map(demographic),
  ]);

  const failed = Object.values(errors);
  // Con un error 10 de Meta en algún bloque, se junta lo que se puede revisar del token para decir por qué.
  const denied = [...failed, reach?.splitError].some((e) => Number(e?.code) === 10);
  const facts = denied ? await tokenFacts().catch(() => null) : null;
  return {
    account: { username: account.username, followers: account.followers_count ?? null, posts: account.media_count ?? null },
    range,
    reach,
    views,
    follows,
    followerCount,
    dailyReach,
    online,
    profileViews,
    demographics: Object.fromEntries(DEMOGRAPHICS.map((k, i) => [k, demo[i]])),
    errors,
    // Todos los bloques fallaron por permisos: el token no tiene el permiso de métricas.
    missingPermission: failed.length === 7 + DEMOGRAPHICS.length && failed.every((e) => e.permission),
    tokenType: process.env.IG_USER_ID ? 'facebook' : 'instagram',
    diagnosis: facts ? { facts, hints: diagnosisHints(facts) } : null,
    fetchedAt: new Date(now).toISOString(),
  };
}

// ---------- Simulación (MOCK_META=1) ----------
function mockGet(path, q) {
  const tv = (value, key, rows) => ({ data: [{ name: q.metric, total_value: { value, breakdowns: [{ dimension_keys: [key], results: rows.map(([k, v]) => ({ dimension_values: [k], value: v })) }] } }] });
  const days = Math.round((Number(q.until) - Number(q.since)) / DAY_S) || 28;
  const endTimes = () => Array.from({ length: Math.min(days, 30) }, (_, i) => new Date((Number(q.until) - (days - i - 1) * DAY_S) * 1000)
    .toISOString().slice(0, 10) + 'T08:00:00+0000');
  switch (q.metric) {
    case 'reach': return q.metric_type === 'time_series' ? { data: [{ values: endTimes().map((end_time, i) => ({ end_time, value: 4000 + (i * 1900 % 6200) })) }] } : tv(41200, 'follow_type', [['FOLLOWER', 30100], ['NON_FOLLOWER', 11100]]);
    case 'views': return tv(96700, 'follow_type', [['FOLLOWER', 61500], ['NON_FOLLOWER', 35200]]);
    case 'follows_and_unfollows': return tv(null, 'follow_type', [['FOLLOWER', 214], ['NON_FOLLOWER', 187]]);
    case 'profile_views': return tv(1050, 'none', []);
    case 'follower_count': return { data: [{ name: q.metric, values: endTimes().map((t, i) => ({ end_time: t, value: 3 + ((i * 7) % 13) })) }] };
    case 'online_followers': return {
      data: [{ name: q.metric, values: endTimes().slice(-7).map((t) => ({
        end_time: t,
        value: Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h), Math.round(2600 + 2400 * Math.sin(((h - 10) / 24) * 2 * Math.PI))])),
      })) }],
    };
    case 'follower_demographics':
      if (q.breakdown === 'country') return tv(null, 'country', [['CL', 9100], ['ES', 1800], ['AR', 1100], ['MX', 760], ['PE', 420], ['US', 310], ['CO', 280], ['IT', 140]]);
      if (q.breakdown === 'age') return tv(null, 'age', [['13-17', 300], ['18-24', 5200], ['25-34', 6100], ['35-44', 2300], ['45-54', 800], ['55-64', 250], ['65+', 80]]);
      return tv(null, 'gender', [['F', 7300], ['M', 7400], ['U', 420]]);
    default: throw Object.assign(new Error('Métrica no simulada'), { status: 400 });
  }
}

// Caché de 10 minutos: Meta limita las consultas y estas métricas cambian poco. `fresh` la salta.
const cache = memo(10 * 60 * 1000);

export function getAccountInsights({ days = 28, fresh = false } = {}) {
  const d = PERIODS.includes(Number(days)) ? Number(days) : 28;
  return cache(String(d), async () => {
    const account = await getAccountInfo();
    const get = isMock() ? async (path, query) => mockGet(path, query) : (path, query) => getUserInsights(path.split('/')[0], query);
    return buildAccountInsights({ days: d, account, get, tokenFacts: getTokenFacts });
  }, { fresh });
}
