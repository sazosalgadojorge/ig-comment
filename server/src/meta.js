// Cliente mínimo de la API de Instagram (Instagram API con Instagram Login).
// En modo MOCK_META=1 devuelve datos simulados y no llama a Meta.

// Con IG_USER_ID (token de Facebook / usuario del sistema) se usa graph.facebook.com;
// sin él, el flujo clásico de Instagram Login usa graph.instagram.com y /me.
const IG_ID = process.env.IG_USER_ID || '';
const BASE = process.env.META_BASE_URL || (IG_ID ? 'https://graph.facebook.com' : 'https://graph.instagram.com');
const VER = process.env.IG_API_VERSION || 'v23.0';

export const isMock = () => process.env.MOCK_META === '1';

async function request(url, { method = 'GET', body } = {}) {
  const started = Date.now();
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.IG_ACCESS_TOKEN}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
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

let mediaCache = null;

export async function listMedia() {
  if (isMock()) {
    return [
      { id: 'mock_m1', caption: 'Reel de prueba', media_type: 'VIDEO', permalink: 'https://www.instagram.com/reel/demo/', timestamp: new Date().toISOString(), comments_count: 40 },
    ];
  }
  if (mediaCache && Date.now() - mediaCache.at < 60 * 1000) return mediaCache.data;
  const res = await request(
    apiUrl(`${IG_ID || 'me'}/media`, { fields: 'id,caption,media_type,permalink,timestamp,comments_count,thumbnail_url,media_url', limit: '25' }),
  );
  mediaCache = { at: Date.now(), data: res.data || [] };
  return mediaCache.data;
}

export async function listComments(mediaId) {
  if (isMock()) return mockComments();
  return getAll(`${mediaId}/comments`, { fields: 'id,text,timestamp,username', limit: '50' });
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
