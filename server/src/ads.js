// Anuncios: promocionar publicaciones de Instagram con la Marketing API de Meta (pantallas «Promocionar» y «Mis anuncios»).
// Necesita un token de Facebook (EAA…) con ads_management y ads_read (ADS_ACCESS_TOKEN, o si no IG_ACCESS_TOKEN), META_AD_ACCOUNT_ID, META_PAGE_ID e IG_USER_ID.
// Frenos: todo se crea en pausa salvo que se pida activarlo, el gasto diario tiene tope (ADS_MAX_DAILY) y solo se
// muestra en Instagram. Con MOCK_META=1 no se llama a Meta.
import { isMock } from './meta.js';
import { recordStore } from './recordStore.js';

const VER = process.env.IG_API_VERSION || 'v23.0';
const BASE = 'https://graph.facebook.com';
// ADS_ACCESS_TOKEN permite usar un token solo para anuncios sin tocar el de Instagram (IG_ACCESS_TOKEN).
const TOKEN = () => (process.env.ADS_ACCESS_TOKEN || process.env.IG_ACCESS_TOKEN || '').trim();
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

export const GOALS = ['reach', 'follow', 'download'];
export const AUDIENCES = ['new', 'fans'];
export const COUNTRIES = ['CL', 'MX', 'AR', 'CO', 'PE', 'EC', 'UY', 'VE', 'DO', 'PR', 'ES', 'US'];
// Monedas sin decimales para Meta: el presupuesto se envía tal cual, no en centavos.
const NO_DECIMALS = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
const MAX_DAYS = 30;
const KNOWN_AUDIENCE_DAYS = 365;

export function adsEnv(env = process.env) {
  const account = (env.META_AD_ACCOUNT_ID || '').trim().replace(/^act_/, '');
  return {
    accountId: account ? `act_${account}` : '',
    pageId: (env.META_PAGE_ID || '').trim(),
    igUserId: (env.IG_USER_ID || '').trim(),
    maxDaily: Number(env.ADS_MAX_DAILY) > 0 ? Number(env.ADS_MAX_DAILY) : null,
  };
}

// Tope diario por defecto según la moneda: 30 en monedas con centavos, 30.000 en las que no tienen.
export const defaultMaxDaily = (currency) => (NO_DECIMALS.has(currency) ? 30000 : 30);
export const minorUnits = (amount, currency) => Math.round(amount * (NO_DECIMALS.has(currency) ? 1 : 100));

async function request(path, { method = 'GET', query = {}, body } = {}) {
  const url = new URL(`${BASE}/${VER}/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  const res = await fetch(url, {
    method, signal: AbortSignal.timeout(method === 'GET' ? 15000 : 90000),
    headers: { Authorization: `Bearer ${TOKEN()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  console.log(`[ads] ${method} ${url.pathname} ${res.status}${data?.error ? ` error ${data.error.code}: ${data.error.message}` : ''}`);
  if (!res.ok) {
    const e = data?.error || {};
    throw Object.assign(new Error(e.error_user_msg || e.message || `HTTP ${res.status}`), { status: res.status >= 500 ? 502 : 400, code: e.code, subcode: e.error_subcode, raw: e.message || '' });
  }
  return data;
}

// ---------- Validación y armado (sin red, para probarlo) ----------

export function validatePromotion(input, { currency = 'USD', maxDaily } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const limit = maxDaily || defaultMaxDaily(currency);
  if (typeof i.mediaId !== 'string' || !/^[\w-]{1,64}$/.test(i.mediaId)) throw bad('Elige la publicación que quieres promocionar.');
  if (!AUDIENCES.includes(i.audience)) throw bad('Elige a quién quieres llegar.');
  if (!GOALS.includes(i.goal)) throw bad('Elige qué quieres que haga la gente.');
  const daily = Number(i.daily);
  if (!Number.isFinite(daily) || daily <= 0) throw bad('Indica cuánto gastar por día.');
  if (daily > limit) throw bad(`El máximo por día es ${limit} ${currency}. Puedes cambiarlo con ADS_MAX_DAILY.`);
  const days = Number(i.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw bad(`La duración debe ser de 1 a ${MAX_DAYS} días.`);
  const countries = [...new Set(Array.isArray(i.countries) ? i.countries : [])].filter((c) => COUNTRIES.includes(c));
  if (!countries.length) throw bad('Elige al menos un país.');
  const ageMin = Math.min(Math.max(Number(i.ageMin) || 18, 18), 65);
  const ageMax = Math.min(Math.max(Number(i.ageMax) || 65, ageMin), 65);
  const interests = (Array.isArray(i.interests) ? i.interests : [])
    .filter((x) => x && /^\d{1,24}$/.test(String(x.id)) && typeof x.name === 'string')
    .slice(0, 10)
    .map((x) => ({ id: String(x.id), name: x.name.slice(0, 80) }));
  let link = null;
  if (i.goal === 'download') {
    try {
      const u = new URL(String(i.link || ''));
      if (!/^https?:$/.test(u.protocol)) throw new Error();
      link = u.toString();
    } catch {
      throw bad('Elige la página de descarga a la que llevar a la gente.');
    }
  }
  return {
    mediaId: i.mediaId,
    caption: typeof i.caption === 'string' ? i.caption.slice(0, 120) : '',
    permalink: typeof i.permalink === 'string' ? i.permalink.slice(0, 300) : '',
    audience: i.audience, goal: i.goal, daily, days, countries, ageMin, ageMax, interests, link,
    activate: i.activate === true,
  };
}

const OBJECTIVE = { reach: 'OUTCOME_AWARENESS', follow: 'OUTCOME_TRAFFIC', download: 'OUTCOME_TRAFFIC' };

export function buildTargeting(p, knownAudienceId) {
  const t = {
    geo_locations: { countries: p.countries },
    publisher_platforms: ['instagram'],
    instagram_positions: ['stream', 'reels', 'explore_home'],
  };
  if (p.audience === 'fans') {
    // A quien ya te conoce: público cerrado, sin que Meta lo amplíe.
    t.custom_audiences = [{ id: knownAudienceId }];
    t.age_min = p.ageMin;
    t.age_max = p.ageMax;
    t.targeting_automation = { advantage_audience: 0 };
    return t;
  }
  // Gente nueva: Advantage+ busca el público; edad e intereses son pistas, y la exclusión sí se respeta.
  t.excluded_custom_audiences = [{ id: knownAudienceId }];
  t.targeting_automation = { advantage_audience: 1 };
  t.age_min = 18;
  t.age_range = [p.ageMin, p.ageMax];
  if (p.interests.length) t.flexible_spec = [{ interests: p.interests }];
  return t;
}

export function buildAdSet(p, { campaignId, currency, knownAudienceId, now = Date.now() }) {
  const base = {
    name: `FlashReply · ${p.caption.slice(0, 40) || p.mediaId}`,
    campaign_id: campaignId,
    daily_budget: minorUnits(p.daily, currency),
    end_time: new Date(now + p.days * 86400000).toISOString(),
    billing_event: 'IMPRESSIONS',
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    targeting: buildTargeting(p, knownAudienceId),
    status: 'PAUSED', // se habilita solo después de crear el anuncio
  };
  if (p.goal === 'reach') {
    return { ...base, optimization_goal: 'REACH', frequency_control_specs: [{ event: 'IMPRESSIONS', interval_days: 7, max_frequency: 2 }] };
  }
  if (p.goal === 'follow') return { ...base, optimization_goal: 'VISIT_INSTAGRAM_PROFILE', destination_type: 'INSTAGRAM_PROFILE' };
  return { ...base, optimization_goal: 'LINK_CLICKS', destination_type: 'WEBSITE' };
}

export function buildCreative(p, { pageId, igUserId }) {
  const c = { name: `FlashReply · ${p.mediaId}`, object_id: pageId, instagram_user_id: igUserId, source_instagram_media_id: p.mediaId };
  if (p.goal === 'download') c.call_to_action = { type: 'DOWNLOAD', value: { link: p.link } };
  return c;
}

// Resultado principal según el objetivo, a partir de las acciones que devuelve Meta.
export function resultOf(goal, insights = {}) {
  const actions = Array.isArray(insights.actions) ? insights.actions : [];
  const sum = (re) => actions.filter((a) => re.test(a.action_type)).reduce((t, a) => t + (Number(a.value) || 0), 0);
  if (goal === 'reach') return { label: 'alcanzados', value: Number(insights.reach) || 0 };
  if (goal === 'follow') return { label: 'visitas al perfil', value: sum(/profile_visit|instagram_profile/) };
  return { label: 'clics al enlace', value: sum(/^link_click$/) };
}

// Meta retira intereses y avisa con su reemplazo en el mensaje del error (subcódigo 1870247).
// Devuelve los intereses con los reemplazos aplicados, o null si el error no es ese.
export function replaceDeprecatedInterests(interests, error) {
  if (error?.subcode !== 1870247) return null;
  const text = `${error.message} ${error.raw || ''}`;
  const match = text.match(/\[\s*\{.*?\}\s*\]/s);
  if (!match) return null;
  let alternatives;
  try { alternatives = JSON.parse(match[0]); } catch { return null; }
  const map = new Map(alternatives.map((a) => [String(a.deprecated_interest_id), a]));
  return interests
    .map((i) => {
      const alt = map.get(i.id);
      if (!alt) return i;
      return alt.alternative_interest_id ? { id: String(alt.alternative_interest_id), name: alt.alternative_interest_name || i.name } : null;
    })
    .filter(Boolean);
}

// ---------- Estado guardado ----------

const store = recordStore('ads', (input) => input);
let state = { knownAudienceId: null };
const statePromise = (async () => {
  const records = await store.list().catch(() => []);
  const saved = records.find((r) => r.kind === 'state');
  if (saved) state = { ...state, ...saved };
})();

async function saveState(fields) {
  await statePromise;
  const records = await store.list();
  const saved = records.find((r) => r.kind === 'state');
  const record = await store.save({ ...(saved || {}), kind: 'state', ...fields }, saved?.id);
  state = { ...state, ...record };
}

// ---------- Cuenta ----------

let accountCache = null;
async function account() {
  const env = adsEnv();
  if (isMock()) return { name: 'Cuenta simulada', currency: 'USD', status: 1 };
  if (accountCache && Date.now() - accountCache.at < 10 * 60 * 1000) return accountCache.value;
  const a = await request(env.accountId, { query: { fields: 'name,currency,account_status' } });
  const value = { name: a.name, currency: a.currency, status: a.account_status };
  accountCache = { at: Date.now(), value };
  return value;
}

export async function getAdsStatus() {
  const env = adsEnv();
  const missing = [];
  if (!isMock()) {
    if (!env.accountId) missing.push('META_AD_ACCOUNT_ID');
    if (!env.pageId) missing.push('META_PAGE_ID');
    if (!env.igUserId) missing.push('IG_USER_ID');
    if (/^IG/.test(TOKEN())) missing.push('un token de Facebook (EAA…) con ads_management y ads_read');
  }
  if (missing.length) return { configured: false, mock: false, missing };
  try {
    const a = await account();
    return {
      configured: true, mock: isMock(), account: a.name, currency: a.currency,
      active: a.status === 1, maxDaily: env.maxDaily || defaultMaxDaily(a.currency), countries: COUNTRIES,
    };
  } catch (e) {
    return { configured: false, mock: false, missing: [], error: `Meta no dejó leer la cuenta publicitaria: ${e.message}. Revisa que el token tenga ads_read y ads_management.` };
  }
}

// Público «Ya me conocen»: quienes interactuaron con tu Instagram en el último año. Se crea una vez.
async function knownAudience() {
  await statePromise;
  if (state.knownAudienceId) return state.knownAudienceId;
  if (isMock()) {
    await saveState({ knownAudienceId: 'mock_audience' });
    return 'mock_audience';
  }
  const env = adsEnv();
  const res = await request(`${env.accountId}/customaudiences`, {
    method: 'POST',
    body: {
      name: 'FlashReply · Ya me conocen (Instagram, 365 días)',
      prefill: true,
      rule: {
        inclusions: {
          operator: 'or',
          rules: [{
            event_sources: [{ id: env.igUserId, type: 'ig_business' }],
            retention_seconds: KNOWN_AUDIENCE_DAYS * 86400,
            filter: { operator: 'and', filters: [{ field: 'event', operator: 'eq', value: 'ig_business_profile_all' }] },
          }],
        },
      },
    },
  });
  await saveState({ knownAudienceId: res.id });
  return res.id;
}

export async function searchInterests(q) {
  const query = String(q || '').trim().slice(0, 60);
  if (query.length < 2) return [];
  if (isMock()) {
    return ['DJ', 'Reggaetón', 'Música electrónica', 'Perreo', 'Techno', 'Fiesta']
      .filter((n) => n.toLowerCase().includes(query.toLowerCase().slice(0, 3)))
      .map((name, i) => ({ id: String(6003000000000 + i), name, size: 1000000 * (i + 1) }));
  }
  const res = await request('search', { query: { type: 'adinterest', q: query, limit: '8', locale: 'es_LA' } });
  return (res.data || []).map((x) => ({ id: String(x.id), name: x.name, size: x.audience_size_upper_bound ?? x.audience_size ?? null }));
}

// ---------- Promociones ----------

export async function createPromotion(input) {
  const status = await getAdsStatus();
  if (!status.configured) throw bad(status.error || `Falta configurar: ${status.missing.join(', ')}.`);
  const p = validatePromotion(input, { currency: status.currency, maxDaily: status.maxDaily });
  const env = adsEnv();
  const record = { kind: 'promotion', ...p, currency: status.currency, createdAt: new Date().toISOString() };
  if (isMock()) {
    const id = `mock_${Date.now()}`;
    return store.save({ ...record, campaignId: `${id}_c`, adsetId: `${id}_s`, adId: `${id}_a`, status: p.activate ? 'ACTIVE' : 'PAUSED' });
  }
  const audienceId = await knownAudience();
  const campaign = await request(`${env.accountId}/campaigns`, {
    method: 'POST',
    body: {
      name: `FlashReply · ${p.caption.slice(0, 40) || p.mediaId}`,
      objective: OBJECTIVE[p.goal],
      status: 'PAUSED',
      special_ad_categories: [],
      is_adset_budget_sharing_enabled: false,
    },
  });
  try {
    const adsetBody = (promo) => buildAdSet(promo, { campaignId: campaign.id, currency: status.currency, knownAudienceId: audienceId });
    let adset;
    try {
      adset = await request(`${env.accountId}/adsets`, { method: 'POST', body: adsetBody(p) });
    } catch (e) {
      const interests = replaceDeprecatedInterests(p.interests, e);
      if (!interests) throw e;
      p.interests = interests; // se reintenta una vez con los intereses vigentes que propone Meta
      adset = await request(`${env.accountId}/adsets`, { method: 'POST', body: adsetBody(p) });
    }
    let creative;
    const base = { ...record, interests: p.interests, campaignId: campaign.id, adsetId: adset.id, accountId: env.accountId };
    try {
      creative = await request(`${env.accountId}/adcreatives`, { method: 'POST', body: buildCreative(p, env) });
    } catch (e) {
      if (e.subcode !== 1885183) throw e;
      // En modo desarrollo el usuario completa el conjunto desde Meta. Ambos niveles quedan en pausa.
      return await store.save({ ...base, activate: false, needsAd: true, status: 'PAUSED' });
    }
    const ad = await request(`${env.accountId}/ads`, { method: 'POST', body: { name: `FlashReply · ${p.mediaId}`, adset_id: adset.id, creative: { creative_id: creative.id }, status: 'ACTIVE' } });
    await request(adset.id, { method: 'POST', body: { status: 'ACTIVE' } });
    const saved = await store.save({ ...base, adId: ad.id, creativeId: creative.id, status: 'PAUSED' });
    if (!p.activate) return saved;
    // No eliminar ni repetir una promoción completa si se pierde la respuesta a la activación.
    try { return await setPromotionStatus(saved.id, true); }
    catch { return { ...saved, activationUnknown: true }; }
  } catch (e) {
    // Sin la campaña a medias: se borra lo creado y se muestra el motivo.
    await request(campaign.id, { method: 'DELETE' }).catch(() => {});
    throw e;
  }
}

function mockInsights(r) {
  const days = Math.max(0, Math.min(r.days, (Date.now() - new Date(r.createdAt)) / 86400000));
  const spend = r.status === 'ACTIVE' ? Math.round(r.daily * Math.max(days, 0.4) * 100) / 100 : 0;
  const reach = Math.round(spend * 230);
  return { spend: String(spend), reach: String(reach), impressions: String(Math.round(reach * 1.6)), frequency: '1.6', actions: [{ action_type: 'link_click', value: String(Math.round(reach / 40)) }, { action_type: 'onsite_conversion.ig_profile_visit', value: String(Math.round(reach / 30)) }] };
}

const insightsCache = new Map();
export async function listPromotions({ fresh = false, mediaIds } = {}) {
  const records = (await store.list()).filter((r) => r.kind === 'promotion' && (!mediaIds || mediaIds.has(r.mediaId))).reverse();
  const out = [];
  for (const r of records) {
    let insights = {};
    let status = r.status;
    let error = null;
    if (isMock()) insights = mockInsights(r);
    else {
      const hit = insightsCache.get(r.campaignId);
      if (!fresh && hit && Date.now() - hit.at < 10 * 60 * 1000) ({ insights, status } = hit.value);
      else {
        try {
          const [c, ins] = await Promise.all([
            request(r.campaignId, { query: { fields: 'effective_status' } }),
            request(`${r.campaignId}/insights`, { query: { fields: 'spend,reach,impressions,frequency,actions', date_preset: 'maximum' } }),
          ]);
          status = c.effective_status || status;
          insights = ins.data?.[0] || {};
          insightsCache.set(r.campaignId, { at: Date.now(), value: { insights, status } });
        } catch (e) {
          error = e.message;
        }
      }
    }
    const ended = Date.now() > new Date(r.createdAt).getTime() + r.days * 86400000;
    out.push({
      ...(r.needsAd && { needsAd: true, adsetId: r.adsetId, accountId: r.accountId }),
      id: r.id, version: r.version, campaignId: r.campaignId, mediaId: r.mediaId, caption: r.caption, permalink: r.permalink,
      audience: r.audience, goal: r.goal, daily: r.daily, days: r.days, currency: r.currency, createdAt: r.createdAt,
      status: ended && status === 'ACTIVE' ? 'ENDED' : status, error,
      spend: Number(insights.spend) || 0, reach: Number(insights.reach) || 0, frequency: Number(insights.frequency) || 0,
      result: resultOf(r.goal, insights),
    });
  }
  return { promotions: out };
}

export async function setPromotionStatus(id, active) {
  const records = await store.list();
  const r = records.find((x) => x.id === id && x.kind === 'promotion');
  if (!r) throw bad('La promoción ya no existe. Recarga la página.', 404);
  if (r.needsAd && active) throw bad('Completa y activa esta promoción desde el Administrador de anuncios.', 409);
  const status = active ? 'ACTIVE' : 'PAUSED';
  if (!isMock()) {
    await request(r.campaignId, { method: 'POST', body: { status } });
    insightsCache.delete(r.campaignId);
  }
  return store.save({ ...r, status }, r.id);
}
