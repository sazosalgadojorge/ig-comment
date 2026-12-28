// Cliente mínimo de la API de Instagram (Instagram API con Instagram Login).
// En modo MOCK_META=1 devuelve datos simulados y no llama a Meta.

// Con IG_USER_ID (token de Facebook / usuario del sistema) se usa graph.facebook.com;
// sin él, el flujo clásico de Instagram Login usa graph.instagram.com y /me.
// Un token de Instagram Login (empieza con IGAA) solo sirve en graph.instagram.com con /me: si quedó un
// IG_USER_ID de un token de Facebook anterior, se ignora, porque con él todas las llamadas fallan
// («Unsupported get request… does not exist… missing permissions» o «Invalid OAuth access token»).
const TOKEN = () => (process.env.IG_ACCESS_TOKEN || '').trim();
export const isInstagramLoginToken = (token = TOKEN()) => /^IG/.test(token);
const IG_ID = isInstagramLoginToken() ? '' : (process.env.IG_USER_ID || '').trim();
const BASE = process.env.META_BASE_URL || (IG_ID ? 'https://graph.facebook.com' : 'https://graph.instagram.com');

// Permisos que tiene el token, para avisar al arrancar cuál falta (GET /me/permissions; solo token de Facebook/EAA).
// Con el login unificado (token EAA del panel «Instagram API setup with Unified login») las métricas piden
// instagram_manage_insights; instagram_business_manage_insights es de Instagram Login (IGAA) y ahí no sirve.
export const NEEDED_PERMISSIONS = {
  instagram_basic: 'leer la cuenta y las publicaciones',
  instagram_manage_comments: 'leer y responder comentarios',
  instagram_manage_messages: 'mandar DMs',
  instagram_content_publish: 'publicar y resubir',
  instagram_manage_insights: 'ver métricas',
};
export async function missingPermissions() {
  if (isMock() || isInstagramLoginToken()) return null;
  const res = await request(apiUrl('me/permissions'));
  const granted = new Set((res.data || []).filter((p) => p.status === 'granted').map((p) => p.permission));
  return Object.keys(NEEDED_PERMISSIONS).filter((p) => !granted.has(p));
}

// Para el registro al arrancar: qué tipo de token hay y a dónde se llama (nunca el token).
export function tokenSetup(env = process.env) {
  const token = (env.IG_ACCESS_TOKEN || '').trim();
  const igLogin = isInstagramLoginToken(token);
  const userId = (env.IG_USER_ID || '').trim();
  const notes = [];
  if (igLogin && userId) notes.push('IG_USER_ID se ignora porque el token es de Instagram Login (IGAA…). Puedes borrar IG_USER_ID en Railway.');
  if (token && !igLogin && !userId) notes.push('El token no es de Instagram Login (IGAA…) y falta IG_USER_ID: con un token de Facebook (EAA…) hay que poner IG_USER_ID.');
  return { kind: !token ? 'none' : igLogin ? 'instagram' : 'facebook', host: new URL(BASE).host, path: IG_ID ? 'IG_USER_ID' : '/me', notes };
}
const VER = process.env.IG_API_VERSION || 'v23.0';

export const isMock = () => process.env.MOCK_META === '1';

// Cuando la llamada ni siquiera llega a Meta (red caída, DNS, tiempo agotado), fetch solo dice «fetch failed»
// y el motivo real queda en `cause`. Se traduce a algo legible y se reintenta un par de veces.
const TIMEOUT_MS = { GET: 30_000, POST: 120_000 }; // un POST (publicar, DM) puede tardar más; antes no había límite
let retryDelaysMs = [1000, 3000]; // dos reintentos, solo para lecturas (GET)
export function _setRetryDelays(ms) {
  retryDelaysMs = ms;
}

const NETWORK_REASONS = {
  UND_ERR_CONNECT_TIMEOUT: 'se agotó el tiempo para conectar',
  UND_ERR_HEADERS_TIMEOUT: 'Meta no respondió a tiempo',
  UND_ERR_BODY_TIMEOUT: 'Meta dejó de responder a mitad de la respuesta',
  UND_ERR_SOCKET: 'se cortó la conexión',
  ECONNRESET: 'se cortó la conexión',
  ECONNREFUSED: 'la conexión fue rechazada',
  ETIMEDOUT: 'se agotó el tiempo para conectar',
  ENOTFOUND: 'no se encontró el servidor (DNS)',
  EAI_AGAIN: 'falló la búsqueda del servidor (DNS)',
  ENETUNREACH: 'no hay red',
  EHOSTUNREACH: 'no hay ruta al servidor',
};

// Error de red (no de Meta): describe el motivo con el código de `cause` (o de la causa de la causa).
export function networkError(e, url) {
  const host = new URL(url).host;
  const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
  const cause = e?.cause?.cause || e?.cause || {};
  const code = timedOut ? 'TIMEOUT' : cause.code || e?.code || '';
  const reason = timedOut
    ? 'Meta no respondió a tiempo'
    : NETWORK_REASONS[code] || cause.message || e?.message || 'error de red';
  const detail = code && code !== 'TIMEOUT' && !reason.includes(code) ? ` (${code})` : '';
  return Object.assign(new Error(`No se pudo conectar con Instagram (${host}): ${reason}${detail}`), { network: true, causeCode: code });
}

const isNetworkFailure = (e) => e instanceof TypeError || e?.name === 'TimeoutError' || e?.name === 'AbortError';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function send(url, { method, body }) {
  const retries = method === 'GET' ? retryDelaysMs : []; // un POST (DM, publicar) no se repite: podría salir dos veces
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${TOKEN()}`, // sin espacios ni saltos de línea pegados por error
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS[method] || TIMEOUT_MS.POST),
      });
    } catch (e) {
      if (!isNetworkFailure(e)) throw e;
      const err = networkError(e, url);
      const last = attempt >= retries.length;
      console.error(`[meta] ${method} ${new URL(url).pathname} sin respuesta: ${err.message}${last ? '' : ` (reintento ${attempt + 1} de ${retries.length})`}`);
      if (last) throw err;
      await sleep(retries[attempt]);
    }
  }
}

async function request(url, { method = 'GET', body } = {}) {
  const started = Date.now();
  const res = await send(url, { method, body });
  const data = await res.json().catch(() => ({}));
  // Registro de cada llamada (sin token ni parámetros) para diagnosticar límites de Meta.
  const ms = Date.now() - started;
  console.log(`[meta] ${method} ${new URL(url).pathname} ${res.status} ${ms}ms${data?.error ? ` error ${data.error.code}: ${data.error.message}` : ''}`);
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data;
}

function apiUrl(path, query = {}) {
  const url = new URL(`${BASE}/${VER}/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url;
}

async function getAll(path, query, maxPages = 50) {
  const items = [];
  let next = apiUrl(path, query);
  for (let i = 0; next && i < maxPages; i++) {
    const page = await request(next);
    items.push(...(page.data || []));
    next = page.paging?.next ? new URL(page.paging.next) : null;
  }
  return items;
}

// ---------- Simulación ----------
const DAY = 24 * 3600 * 1000;
function mockComments() {
  const names = ['ana', 'luis', 'sofia', 'diego', 'camila', 'pedro', 'valen', 'nico', 'fran', 'javi'];
  const out = [];
  for (let i = 0; i < 40; i++) {
    const age = (i % 10 === 9 ? 9 : (i * 0.17) % 6.5) * DAY; // algunos con más de 7 días
    const c = {
      id: `mock_c_${i}`,
      username: i === 25 ? `${names[0]}_0` : `${names[i % 10]}_${Math.floor(i / 10)}`, // i=25: usuario repetido
      timestamp: new Date(Date.now() - age).toISOString(),
    };
    if (i % 8 !== 7) c.text = ['quiero el link', 'info!', 'yo yo', 'link porfa 🙏'][i % 4]; // como Meta: GIF/sticker sin `text`
    out.push(c);
  }
  // Un comentario nuevo cada 20 s, para probar el envío automático.
  const slot = Math.floor(Date.now() / 20000);
  for (let s = slot - 2; s <= slot; s++) {
    const c = { id: `mock_new_${s}`, username: `fan_${s % 1000}`, timestamp: new Date(s * 20000).toISOString() };
    if (s % 2) c.text = 'Link porfa';
    out.push(c);
  }
  return out;
}

// Reels simulados: uno con más de 7 días (se puede resubir) y los que se "publican" en modo simulación.
const mockMedia = new Map([
  ['mock_m2', {
    id: 'mock_m2', caption: 'Reel viejo que funcionó bien', media_type: 'VIDEO', media_product_type: 'REELS',
    permalink: 'https://www.instagram.com/reel/demo2/', timestamp: new Date(Date.now() - 20 * DAY).toISOString(),
    comments_count: 12, media_url: 'https://example.com/mock.mp4',
  }],
]);
const mockContainers = new Map();
const mockHash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

// ---------- API pública ----------
// La cuenta no cambia mientras corre el servidor: se pide una sola vez.
let meOnce = null;
export function getMe() {
  if (isMock()) return Promise.resolve({ user_id: '1784000000000000', username: 'cuenta_demo' });
  meOnce ||= (IG_ID
    ? request(apiUrl(IG_ID, { fields: 'id,username' })).then((me) => ({ user_id: me.id, username: me.username }))
    : request(apiUrl('me', { fields: 'user_id,username' }))
  ).catch((e) => {
    meOnce = null;
    throw e;
  });
  return meOnce;
}

// Para explicar un error 10 de Meta en las métricas: qué permisos tiene el token, con qué app se generó y qué
// páginas de Facebook ve (con las tareas del usuario en cada una y la cuenta de Instagram conectada). Solo lee.
export async function getTokenFacts() {
  if (isMock() || isInstagramLoginToken()) return null;
  const safe = (p) => p.then((v) => v, (e) => ({ error: e.message }));
  const [permissions, app, pages] = await Promise.all([
    safe(request(apiUrl('me/permissions'))),
    safe(request(apiUrl('app', { fields: 'id,name' }))),
    safe(getAll('me/accounts', { fields: 'name,tasks,instagram_business_account{id,username}', limit: '50' }, 4)),
  ]);
  return {
    host: new URL(BASE).host,
    version: VER,
    igUserId: IG_ID,
    app: app?.error ? null : { id: app.id, name: app.name },
    permissions: permissions?.error ? null : (permissions.data || []).map((p) => ({ permission: p.permission, status: p.status })),
    pages: Array.isArray(pages) ? pages.map((p) => ({ name: p.name, tasks: p.tasks || [], igId: p.instagram_business_account?.id || null, igUsername: p.instagram_business_account?.username || null })) : null,
    errors: [permissions, app, pages].filter((x) => x?.error).map((x) => x.error),
  };
}

// Datos básicos de la cuenta para la pestaña de métricas (seguidores y publicaciones de hoy).
export function getAccountInfo() {
  if (isMock()) return Promise.resolve({ user_id: '1784000000000000', username: 'cuenta_demo', followers_count: 15120, media_count: 412 });
  return IG_ID
    ? request(apiUrl(IG_ID, { fields: 'id,username,followers_count,media_count' })).then(({ id, ...rest }) => ({ user_id: id, ...rest }))
    : request(apiUrl('me', { fields: 'user_id,username,followers_count,media_count' }));
}

// Métricas de la cuenta (GET {ig-user-id}/insights). Requiere instagram_business_manage_insights
// (token IGAA) o instagram_manage_insights + pages_read_engagement (token EAA).
export function getUserInsights(igUserId, query) {
  return request(apiUrl(`${igUserId}/insights`, query));
}

// Caché corta por cantidad de páginas (1 = últimas 25; para resubir se piden más, hasta 100).
const mediaCache = new Map();
export const clearMediaCache = () => mediaCache.clear();

export async function listMedia(pages = 1) {
  if (isMock()) {
    return [
      { id: 'mock_m1', caption: 'Reel de prueba', media_type: 'VIDEO', permalink: 'https://www.instagram.com/reel/demo/', timestamp: new Date().toISOString(), comments_count: 40 },
      ...[...mockMedia.values()].reverse(),
    ];
  }
  const hit = mediaCache.get(pages);
  if (hit && Date.now() - hit.at < 60 * 1000) return hit.data;
  const data = await getAll(
    `${IG_ID || 'me'}/media`,
    { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,comments_count,thumbnail_url,media_url', limit: '25' },
    pages,
  );
  mediaCache.set(pages, { at: Date.now(), data });
  return data;
}

// Listado de a una página con el cursor de Meta, para el selector y su «Ver más publicaciones».
// Sin `after` es la primera página (las últimas 25).
export async function listMediaPage(after = '') {
  if (isMock()) return { items: after ? [] : await listMedia(), after: null };
  const page = await request(apiUrl(`${IG_ID || 'me'}/media`, {
    fields: 'id,caption,media_type,media_product_type,permalink,timestamp,comments_count,thumbnail_url,media_url',
    limit: '25',
    ...(after ? { after } : {}),
  }));
  return { items: page.data || [], after: page.paging?.next ? page.paging.cursors?.after || null : null };
}

// Caché corta por clave que además comparte la petición en curso: si la pantalla y un automático
// piden lo mismo a la vez, se descarga una sola vez. `fresh` la salta (botón «Recargar»).
export function memo(ttlMs) {
  const entries = new Map();
  const get = (key, load, { fresh = false } = {}) => {
    const hit = entries.get(key);
    if (hit && (hit.pending || (!fresh && Date.now() - hit.at < ttlMs))) return hit.promise;
    const entry = { pending: true, promise: null, at: 0 };
    entry.promise = Promise.resolve()
      .then(load)
      .then(
        (data) => Object.assign(entry, { pending: false, at: Date.now() }) && data,
        (e) => {
          if (entries.get(key) === entry) entries.delete(key); // un error no queda guardado
          throw e;
        },
      );
    entries.set(key, entry);
    return entry.promise;
  };
  get.clear = () => entries.clear();
  return get;
}

const commentsCache = memo(20 * 1000);

export function listComments(mediaId, { fresh = false } = {}) {
  if (isMock()) return Promise.resolve(mockComments());
  return commentsCache(mediaId, () => getAll(`${mediaId}/comments`, { fields: 'id,text,timestamp,username', limit: '100' }), { fresh });
}

// Texto simple, o plantilla con un botón que abre `button.url`.
export function buildMessage(text, button) {
  if (!button) return { text };
  return {
    attachment: {
      type: 'template',
      payload: { template_type: 'button', text, buttons: [{ type: 'web_url', url: button.url, title: button.title }] },
    },
  };
}

// Respuesta privada: un único mensaje por comentario, dentro de 7 días.
export async function sendPrivateReply(igUserId, commentId, text, button = null) {
  if (isMock()) {
    if (commentId.endsWith('_13')) throw Object.assign(new Error('Error simulado de Meta'), { status: 400 });
    if (button && commentId.endsWith('_5')) throw Object.assign(new Error('Plantilla no admitida (simulado)'), { status: 400, code: 100 });
    return { recipient_id: 'mock', message_id: `mock_${commentId}` };
  }
  return request(apiUrl(`${igUserId}/messages`), {
    method: 'POST',
    body: { recipient: { comment_id: commentId }, message: buildMessage(text, button) },
  });
}

// Respuesta pública debajo del comentario (queda visible para todos).
export async function replyToComment(commentId, message) {
  if (isMock()) {
    if (commentId.endsWith('_21')) throw Object.assign(new Error('Error simulado de Meta (respuesta pública)'), { status: 400 });
    return { id: `mock_r_${commentId}` };
  }
  return request(apiUrl(`${commentId}/replies`), { method: 'POST', body: { message } });
}

// ---------- Publicación de reels (Content Publishing API) ----------
// Requiere el permiso de publicar contenido: instagram_business_content_publish
// (o instagram_content_publish con token de Facebook / usuario del sistema).

const REEL_FIELDS = 'id,caption,media_type,media_product_type,media_url,permalink,timestamp,thumbnail_url';

// Una publicación con su `media_url` recién pedido (el de la lista vence a las pocas horas).
export async function getMedia(mediaId) {
  if (isMock()) {
    const m = mockMedia.get(mediaId) || (mediaId === 'mock_m1' ? (await listMedia())[0] : null);
    if (!m) throw Object.assign(new Error('Publicación no encontrada (simulado)'), { status: 404 });
    return m;
  }
  return request(apiUrl(mediaId, { fields: REEL_FIELDS }));
}

export const GRADUATIONS = ['MANUAL', 'SS_PERFORMANCE'];

export function trialParams(graduation) {
  if (!GRADUATIONS.includes(graduation)) throw new Error('Opción de reel de prueba no válida.');
  return JSON.stringify({ graduation_strategy: graduation });
}

// Paso 1: contenedor del reel. Meta descarga el video desde `videoUrl` (tiene que ser público).
// `trial_params` lo crea como reel de prueba: primero se muestra solo a quienes no te siguen.
export async function createReelContainer(igUserId, { videoUrl, caption, thumbOffsetMs, graduation }) {
  if (isMock()) {
    const id = `mock_container_${Date.now()}`;
    mockContainers.set(id, { at: Date.now(), caption, graduation });
    return { id };
  }
  const body = { media_type: 'REELS', video_url: videoUrl, caption };
  if (Number.isFinite(thumbOffsetMs)) body.thumb_offset = thumbOffsetMs;
  if (graduation) body.trial_params = trialParams(graduation);
  return request(apiUrl(`${igUserId}/media`), { method: 'POST', body });
}

// Paso 2: Meta procesa el video. status_code: IN_PROGRESS, FINISHED, ERROR, EXPIRED o PUBLISHED.
export async function getContainerStatus(containerId) {
  if (isMock()) {
    const c = mockContainers.get(containerId);
    if (c?.error) return { status_code: 'ERROR', status: c.error };
    return { status_code: c && Date.now() - c.at > (c.readyMs ?? 3000) ? 'FINISHED' : 'IN_PROGRESS' };
  }
  return request(apiUrl(containerId, { fields: 'status_code,status' }));
}

// Paso 3: publicar el contenedor ya procesado.
export async function publishContainer(igUserId, containerId) {
  if (isMock()) {
    const c = mockContainers.get(containerId);
    const id = `mock_reel_${Date.now()}`;
    const [mediaType, product] = MOCK_PUBLISHED[c?.mediaType] || ['VIDEO', 'REELS'];
    mockMedia.set(id, {
      id, caption: c?.caption || '', media_type: mediaType, media_product_type: product, comments_count: 0,
      permalink: `https://www.instagram.com/reel/${id}/`, timestamp: new Date().toISOString(), media_url: 'https://example.com/mock.mp4',
    });
    return { id };
  }
  return request(apiUrl(`${igUserId}/media_publish`), { method: 'POST', body: { creation_id: containerId } });
}

// Cuántas publicaciones hizo la cuenta por API en las últimas 24 h y el máximo que permite Meta.
export async function getPublishingLimit(igUserId) {
  if (isMock()) return { used: 0, total: 100 };
  const res = await request(apiUrl(`${igUserId}/content_publishing_limit`, { fields: 'quota_usage,config' }));
  const d = res.data?.[0] || {};
  return { used: d.quota_usage ?? null, total: d.config?.quota_total ?? null };
}

// Métricas de una publicación. Meta cambia seguido qué métricas existen (p. ej. `plays` se reemplazó por
// `views`) y una sola inválida hace fallar toda la consulta: si falla, se piden de a una y se guardan las que existan.
export const METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved'];
export async function getInsights(mediaId) {
  if (isMock()) {
    const h = mockHash(mediaId);
    return { views: 800 + (h % 5000), reach: 500 + (h % 3000), likes: 40 + (h % 300), comments: h % 40, shares: h % 60, saved: h % 80 };
  }
  const parse = (res) => Object.fromEntries((res.data || []).map((m) => [m.name, m.values?.[0]?.value ?? m.total_value?.value ?? null]));
  try {
    return parse(await request(apiUrl(`${mediaId}/insights`, { metric: METRICS.join(',') })));
  } catch (e) {
    if (e.status !== 400) throw e;
    const out = {};
    for (const metric of METRICS) {
      try {
        Object.assign(out, parse(await request(apiUrl(`${mediaId}/insights`, { metric }))));
      } catch (err) {
        if (err.status !== 400) throw err;
      }
    }
    if (!Object.keys(out).length) throw e;
    return out;
  }
}

// ---------- Publicar fotos, carruseles, historias y reels (pestaña «Publicar», server/src/publish.js) ----------
// Lo que la simulación guarda al publicar cada tipo de contenedor.
const MOCK_PUBLISHED = { STORIES: ['IMAGE', 'STORY'], CAROUSEL: ['CAROUSEL_ALBUM', 'FEED'], IMAGE: ['IMAGE', 'FEED'], REELS: ['VIDEO', 'REELS'] };
let mockSeq = 0;

// Crea un contenedor con los parámetros tal cual los pide Meta (POST /{ig-user-id}/media); se omiten los vacíos.
// En simulación, un enlace que contenga «mock-error» queda con estado ERROR, para probar los fallos.
export async function createContainer(igUserId, params) {
  const body = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''));
  if (isMock()) {
    const id = `mock_container_${Date.now()}_${++mockSeq}`;
    const url = body.image_url || body.video_url || '';
    mockContainers.set(id, {
      at: Date.now(),
      caption: body.caption,
      mediaType: body.media_type || (body.image_url ? 'IMAGE' : 'VIDEO'),
      readyMs: Number(process.env.MOCK_PROCESSING_MS ?? 1500),
      error: /mock-error/.test(url) ? 'Simulado: Meta no pudo descargar el archivo' : '',
    });
    return { id };
  }
  return request(apiUrl(`${igUserId}/media`), { method: 'POST', body });
}

// ---------- Historias (server/src/storyReplies.js y storyInsights.js) ----------

// DM a una persona por su IGSID (el `sender.id` del aviso de Meta). Solo funciona dentro de la ventana
// de 24 h desde que esa persona te escribió, te mencionó o respondió tu historia.
// Requiere instagram_business_manage_messages (o instagram_manage_messages con token EAA).
export async function sendDirectMessage(igUserId, recipientId, text) {
  if (isMock()) {
    if (String(recipientId).endsWith('13')) throw Object.assign(new Error('Error simulado de Meta'), { status: 400 });
    return { recipient_id: recipientId, message_id: `mock_dm_${recipientId}_${Date.now()}` };
  }
  return request(apiUrl(`${igUserId}/messages`), { method: 'POST', body: { recipient: { id: String(recipientId) }, message: { text } } });
}

// Nombre de usuario de quien te escribió (solo para la variable {username} del mensaje).
export async function getSenderUsername(igsid) {
  if (isMock()) return `fan_${String(igsid).slice(-4)}`;
  const r = await request(apiUrl(String(igsid), { fields: 'username' }));
  return r.username || '';
}

// Historias activas (las últimas 24 h). Meta no devuelve historias vencidas.
export async function listStories() {
  if (isMock()) {
    const hour = 3600 * 1000;
    return [1, 5, 20].map((h) => ({
      id: `mock_story_${h}`, media_type: h === 5 ? 'VIDEO' : 'IMAGE', media_product_type: 'STORY',
      permalink: `https://www.instagram.com/stories/cuenta_demo/${h}/`, timestamp: new Date(Date.now() - h * hour).toISOString(),
    }));
  }
  return getAll(`${IG_ID || 'me'}/stories`, { fields: 'id,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url' }, 4);
}

// Métricas de una historia. `navigation` va aparte porque lleva desglose (tocar para seguir, volver,
// salir, deslizar a la siguiente) y el desglose no se puede pedir junto con las demás.
export const STORY_METRICS = ['reach', 'views', 'replies', 'shares', 'follows', 'profile_visits', 'total_interactions'];
const NAV_KEYS = { tap_forward: 'tapForward', tap_back: 'tapBack', tap_exit: 'tapExit', swipe_forward: 'swipeForward' };

// Error #10 de Meta: menos de 5 personas la vieron y no muestra métricas.
export const tooFewViewers = (e) => e?.code === 10 || /not enough viewers/i.test(e?.message || '');

export function parseNavigation(res) {
  const out = {};
  for (const m of res?.data || []) {
    for (const b of m.total_value?.breakdowns || []) {
      for (const r of b.results || []) {
        const key = NAV_KEYS[String(r.dimension_values?.[0] || '').toLowerCase()];
        if (key) out[key] = r.value ?? 0;
      }
    }
    if (m.total_value?.value != null) out.total = m.total_value.value;
  }
  return out;
}

export async function getStoryInsights(storyId) {
  if (isMock()) {
    const h = mockHash(storyId);
    const reach = 150 + (h % 600);
    return {
      metrics: { reach, views: reach + (h % 200), replies: h % 9, shares: h % 7, follows: h % 4, profile_visits: h % 30, total_interactions: h % 25 },
      navigation: { tapForward: 40 + (h % 120), tapBack: h % 20, tapExit: 10 + (h % 60), swipeForward: h % 40 },
    };
  }
  const parse = (res) => Object.fromEntries((res.data || []).map((m) => [m.name, m.values?.[0]?.value ?? m.total_value?.value ?? null]));
  let metrics = {};
  try {
    metrics = parse(await request(apiUrl(`${storyId}/insights`, { metric: STORY_METRICS.join(',') })));
  } catch (e) {
    if (e.status !== 400 || tooFewViewers(e)) throw e;
    // Una métrica que Meta ya no acepta hace fallar todas: se piden de a una y se guardan las que existan.
    for (const metric of STORY_METRICS) {
      try {
        Object.assign(metrics, parse(await request(apiUrl(`${storyId}/insights`, { metric }))));
      } catch (err) {
        if (err.status !== 400 || tooFewViewers(err)) throw err;
      }
    }
    if (!Object.keys(metrics).length) throw e;
  }
  let navigation = {};
  try {
    navigation = parseNavigation(await request(apiUrl(`${storyId}/insights`, { metric: 'navigation', breakdown: 'story_navigation_action_type' })));
  } catch (e) {
    if (e.status !== 400) throw e; // sin desglose de navegación quedan igual las demás métricas
  }
  return { metrics, navigation };
}

// Activa los avisos de mensajes (menciones y respuestas a historias) para tu cuenta.
// Con token de Instagram (IGAA) es una llamada; con token EAA se activan desde la página de Facebook.
export const canSubscribeWebhooks = () => !IG_ID;
export async function subscribeMessagesWebhook() {
  if (isMock()) return { success: true };
  if (IG_ID) throw Object.assign(new Error('Con token EAA los avisos se activan en la página de Facebook conectada (ver README).'), { status: 400 });
  return request(apiUrl('me/subscribed_apps', { subscribed_fields: 'messages' }), { method: 'POST' });
}
