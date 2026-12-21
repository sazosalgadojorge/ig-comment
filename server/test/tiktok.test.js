// TikTok: conectar la cuenta (OAuth), reglas de privacidad sin auditar, subida por partes y publicación.
// `fetch` global queda bloqueado; las llamadas a TikTok van a un fetch falso que registra lo que se pidió.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'igc-tiktok-'));
process.env.MOCK_META = '1';
process.env.MOCK_PROCESSING_MS = '0';
process.env.PUBLIC_URL = 'https://flash.example.test/';
process.env.REPOST_TZ = 'America/Santiago';
globalThis.fetch = async (url) => {
  throw new Error(`Llamada de red no permitida en las pruebas: ${url}`);
};

const tt = await import('../src/tiktok.js');
const pub = await import('../src/publish.js');
const { dataDir } = await import('../src/store.js');
await mkdir(dataDir, { recursive: true });

const MB = 1024 * 1024;
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(200)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
const upload = (buf) => pub.saveUpload(Readable.from([buf]));
const OPTS = { privacy: 'SELF_ONLY' };

// Fetch falso de TikTok: responde según la ruta y guarda cada llamada.
function fakeTikTok(overrides = {}) {
  const calls = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const fn = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    for (const [k, v] of Object.entries(overrides)) if (u.includes(k)) return v(u, init, calls);
    if (u.endsWith('/v2/oauth/token/')) {
      return json({ access_token: 'act.1', expires_in: 7200, refresh_token: 'rft.1', refresh_expires_in: 15552000, open_id: 'open1', scope: 'user.info.basic,video.publish', token_type: 'Bearer' });
    }
    if (u.endsWith('/creator_info/query/')) {
      return json({ data: { creator_username: 'doblesmusic', creator_nickname: 'Dobles', privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'], comment_disabled: false, duet_disabled: false, stitch_disabled: true, max_video_post_duration_sec: 600 }, error: { code: 'ok' } });
    }
    if (u.endsWith('/video/init/')) return json({ data: { publish_id: 'v_pub_1', upload_url: 'https://open-upload.tiktokapis.com/video/?upload_id=1&upload_token=x' }, error: { code: 'ok' } });
    if (u.startsWith('https://open-upload.tiktokapis.com/')) return { ok: true, status: 201, json: async () => ({}) };
    if (u.endsWith('/status/fetch/')) return json({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] }, error: { code: 'ok' } });
    if (u.endsWith('/v2/oauth/revoke/')) return { ok: true, status: 200, json: async () => ({}) };
    throw new Error(`Ruta inesperada: ${u}`);
  };
  fn.calls = calls;
  return fn;
}

// Conecta con credenciales «reales» (fetch falso) y devuelve el fetch para revisar llamadas.
async function connectReal(fetchFn = fakeTikTok()) {
  process.env.TIKTOK_CLIENT_KEY = 'ck_test';
  process.env.TIKTOK_CLIENT_SECRET = 'cs_test';
  tt._setFetch(fetchFn);
  const { url } = tt.startConnect({ returnTo: 'https://flash.example.test/#/crear/publicar' });
  const state = new URL(url).searchParams.get('state');
  const back = await tt.finishConnect({ code: 'abc', scopes: 'user.info.basic,video.publish', state });
  assert.match(back, /tiktok=ok/);
  return fetchFn;
}

beforeEach(async () => {
  delete process.env.TIKTOK_CLIENT_KEY;
  delete process.env.TIKTOK_CLIENT_SECRET;
  delete process.env.TIKTOK_AUDITED;
  tt._setFetch(null);
  tt._reload();
  await tt.disconnect();
});

test('URL para conectar: scopes, redirect a PUBLIC_URL/tiktok/callback y state', () => {
  process.env.TIKTOK_CLIENT_KEY = 'ck_test';
  process.env.TIKTOK_CLIENT_SECRET = 'cs_test';
  const { url } = tt.startConnect({ returnTo: 'https://flash.example.test/#/crear/publicar' });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(u.searchParams.get('client_key'), 'ck_test');
  assert.equal(u.searchParams.get('scope'), 'user.info.basic,video.publish');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://flash.example.test/tiktok/callback');
  assert.ok(u.searchParams.get('state').length >= 30);
});

test('sin credenciales de TikTok (y fuera de simulación) no se puede conectar', async () => {
  process.env.MOCK_META = '0';
  try {
    assert.equal(tt.isConfigured(), false);
    assert.throws(() => tt.startConnect({}), /TIKTOK_CLIENT_KEY/);
    assert.equal((await tt.getStatus()).configured, false);
  } finally {
    process.env.MOCK_META = '1';
  }
});

test('regreso desde TikTok: state desconocido, cancelado o sin video.publish no conecta', async () => {
  process.env.TIKTOK_CLIENT_KEY = 'ck_test';
  process.env.TIKTOK_CLIENT_SECRET = 'cs_test';
  const fetchFn = fakeTikTok();
  tt._setFetch(fetchFn);
  assert.match(await tt.finishConnect({ code: 'x', state: 'inventado', scopes: 'video.publish' }), /tiktok=error/);
  let st = new URL(tt.startConnect({}).url).searchParams.get('state');
  assert.match(decodeURIComponent(await tt.finishConnect({ error: 'access_denied', state: st })), /Cancelaste/);
  st = new URL(tt.startConnect({}).url).searchParams.get('state');
  assert.match(decodeURIComponent(await tt.finishConnect({ code: 'x', scopes: 'user.info.basic', state: st })), /video\.publish/);
  // Un state sirve una sola vez.
  st = new URL(tt.startConnect({}).url).searchParams.get('state');
  assert.match(await tt.finishConnect({ code: 'x', scopes: 'user.info.basic,video.publish', state: st }), /tiktok=ok/);
  assert.match(await tt.finishConnect({ code: 'x', scopes: 'user.info.basic,video.publish', state: st }), /tiktok=error/);
  assert.equal(fetchFn.calls.filter((c) => c.url.endsWith('/oauth/token/')).length, 1);
});

test('regreso: solo vuelve a la app (PUBLIC_URL o ALLOWED_ORIGINS), nunca a otro sitio', async () => {
  process.env.TIKTOK_CLIENT_KEY = 'ck_test';
  process.env.TIKTOK_CLIENT_SECRET = 'cs_test';
  tt._setFetch(fakeTikTok());
  let st = new URL(tt.startConnect({ returnTo: 'https://malo.example/robar' }).url).searchParams.get('state');
  assert.ok((await tt.finishConnect({ code: 'x', scopes: 'video.publish', state: st })).startsWith('https://flash.example.test/?tiktok=ok'));
  process.env.ALLOWED_ORIGINS = 'http://localhost:5180';
  st = new URL(tt.startConnect({ returnTo: 'http://localhost:5180/#/crear/publicar' }).url).searchParams.get('state');
  assert.equal(await tt.finishConnect({ code: 'x', scopes: 'video.publish', state: st }), 'http://localhost:5180/?tiktok=ok#/crear/publicar');
  delete process.env.ALLOWED_ORIGINS;
});

test('canjea el código y guarda los tokens; el estado muestra la cuenta', async () => {
  const fetchFn = await connectReal();
  const tokenCall = fetchFn.calls.find((c) => c.url.endsWith('/oauth/token/'));
  const body = new URLSearchParams(tokenCall.init.body);
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('redirect_uri'), 'https://flash.example.test/tiktok/callback');
  const saved = JSON.parse(await readFile(join(dataDir, 'tiktok.mock.json'), 'utf8'));
  assert.equal(saved.refreshToken, 'rft.1');
  assert.equal(saved.username, 'doblesmusic');
  const st = await tt.getStatus();
  assert.equal(st.connected, true);
  assert.equal(st.creator.creator_nickname, 'Dobles');
  assert.equal(st.audited, false);
});

test('renueva el token vencido y guarda el nuevo token de renovación', async () => {
  let n = 0;
  const fetchFn = await connectReal(fakeTikTok({
    '/oauth/token/': (u, init) => {
      n++;
      const grant = new URLSearchParams(init.body).get('grant_type');
      return { ok: true, status: 200, json: async () => ({ access_token: `act.${n}`, expires_in: grant === 'authorization_code' ? 1 : 7200, refresh_token: `rft.${n}`, refresh_expires_in: 15552000, open_id: 'open1', scope: 'user.info.basic,video.publish' }) };
    },
  }));
  await tt.creatorInfo();
  const refresh = fetchFn.calls.filter((c) => c.url.endsWith('/oauth/token/')).pop();
  assert.equal(new URLSearchParams(refresh.init.body).get('grant_type'), 'refresh_token');
  assert.equal(new URLSearchParams(refresh.init.body).get('refresh_token'), 'rft.1');
  const lastCreator = fetchFn.calls.filter((c) => c.url.endsWith('/creator_info/query/')).pop();
  assert.equal(lastCreator.init.headers.Authorization, 'Bearer act.2');
  assert.equal(JSON.parse(await readFile(join(dataDir, 'tiktok.mock.json'), 'utf8')).refreshToken, 'rft.2');
});

test('privacidad: sin auditar solo «Solo yo»; sin elegir no se publica; contenido de marca no puede ser privado', () => {
  assert.throws(() => tt.validateOptions({}), /Elige quién/);
  assert.throws(() => tt.validateOptions({ privacy: 'PUBLIC_TO_EVERYONE' }), /Solo yo/);
  assert.deepEqual(tt.validateOptions({ privacy: 'SELF_ONLY' }), { privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, allowStitch: false, yourBrand: false, branded: false });
  assert.deepEqual(tt.allowedPrivacy(['PUBLIC_TO_EVERYONE', 'SELF_ONLY']), ['SELF_ONLY']);
  process.env.TIKTOK_AUDITED = '1';
  assert.deepEqual(tt.allowedPrivacy(['PUBLIC_TO_EVERYONE', 'SELF_ONLY']), ['PUBLIC_TO_EVERYONE', 'SELF_ONLY']);
  assert.throws(() => tt.validateOptions({ privacy: 'PUBLIC_TO_EVERYONE', disclose: true }), /promociona/);
  assert.throws(() => tt.validateOptions({ privacy: 'SELF_ONLY', disclose: true, branded: true }), /no puede ser privado/);
  assert.equal(tt.validateOptions({ privacy: 'PUBLIC_TO_EVERYONE', disclose: true, branded: true }).branded, true);
  // Marcas sin el interruptor de divulgación no cuentan.
  assert.equal(tt.validateOptions({ privacy: 'PUBLIC_TO_EVERYONE', branded: true }).branded, false);
});

test('opciones contra la cuenta: privacidad que TikTok no ofrece y interacciones apagadas por la persona', () => {
  process.env.TIKTOK_AUDITED = '1';
  const creator = { privacy_level_options: ['FOLLOWER_OF_CREATOR', 'SELF_ONLY'], comment_disabled: true, duet_disabled: false, stitch_disabled: true };
  assert.throws(() => tt.checkAgainstCreator({ privacy: 'PUBLIC_TO_EVERYONE' }, creator), /no está disponible/);
  const r = tt.checkAgainstCreator({ privacy: 'FOLLOWER_OF_CREATOR', allowComment: true, allowDuet: true, allowStitch: true }, creator);
  assert.deepEqual([r.allowComment, r.allowDuet, r.allowStitch], [false, true, false]);
});

test('partes del archivo: hasta 64 MB va entero; más grande, trozos de 10 MB y el último con el resto', () => {
  assert.deepEqual(tt.chunkPlan(3 * MB), { chunkSize: 3 * MB, count: 1 });
  assert.deepEqual(tt.chunkPlan(64 * MB), { chunkSize: 64 * MB, count: 1 });
  assert.deepEqual(tt.chunkPlan(65 * MB), { chunkSize: 10 * MB, count: 6 });
  assert.deepEqual(tt.chunkPlan(300 * MB), { chunkSize: 10 * MB, count: 30 });
  const body = tt.postBody({ caption: 'Hola #dj' }, { privacy: 'SELF_ONLY', allowComment: true, allowDuet: false, allowStitch: false, yourBrand: true, branded: false }, 65 * MB);
  assert.deepEqual(body.post_info, { title: 'Hola #dj', privacy_level: 'SELF_ONLY', disable_comment: false, disable_duet: true, disable_stitch: true, brand_content_toggle: false, brand_organic_toggle: true });
  assert.deepEqual(body.source_info, { source: 'FILE_UPLOAD', video_size: 65 * MB, chunk_size: 10 * MB, total_chunk_count: 6 });
});

test('publicación TikTok: validación (un video subido, sin enlaces ni fotos)', async () => {
  const video = await upload(MP4);
  const photo = await upload(JPG);
  await assert.rejects(pub.validatePost({ network: 'tiktok', items: [{ url: 'https://x.test/v.mp4', type: 'video' }], tiktok: OPTS }), /no acepta enlaces/);
  await assert.rejects(pub.validatePost({ network: 'tiktok', items: [{ file: photo.file }], tiktok: OPTS }), /video/);
  await assert.rejects(pub.validatePost({ network: 'tiktok', items: [{ file: video.file }, { file: video.file }], tiktok: OPTS }), /un solo video/);
  await assert.rejects(pub.validatePost({ network: 'tiktok', items: [{ file: video.file }], tiktok: {} }), /Elige quién/);
  await assert.rejects(pub.validatePost({ network: 'tiktok', items: [{ file: video.file }], caption: 'x'.repeat(2201), tiktok: OPTS }), /2200/);
  const { post } = await pub.validatePost({ network: 'tiktok', items: [{ file: video.file }], caption: 'Nuevo set', tiktok: { ...OPTS, allowComment: true } });
  assert.equal(post.network, 'tiktok');
  assert.equal(post.kind, 'video');
  assert.equal(post.tiktok.allowComment, true);
});

test('sin conectar TikTok no se puede revisar ni guardar una publicación', async () => {
  const video = await upload(MP4);
  await assert.rejects(pub.createPost({ network: 'tiktok', items: [{ file: video.file }], tiktok: OPTS }), /Conecta tu cuenta de TikTok/);
});

test('publicar en TikTok (credenciales de prueba): init, subida con Content-Range, estado y enlace al perfil', async () => {
  const fetchFn = await connectReal();
  const video = await upload(MP4);
  const r = await pub.createPost({ network: 'tiktok', items: [{ file: video.file }], caption: 'Nuevo set #dj', tiktok: { privacy: 'SELF_ONLY', allowComment: true } }, { dryRun: false });
  assert.equal(r.post.network, 'tiktok');
  await pub.tick(Date.now() + 1000);
  const done = (await pub.listPosts()).history.find((p) => p.id === r.post.id);
  assert.equal(done.status, 'published', done.error);
  assert.equal(done.permalink, 'https://www.tiktok.com/@doblesmusic');
  const init = fetchFn.calls.find((c) => c.url.endsWith('/video/init/'));
  const body = JSON.parse(init.init.body);
  assert.equal(body.post_info.privacy_level, 'SELF_ONLY');
  assert.equal(body.post_info.disable_comment, false);
  assert.equal(body.post_info.title, 'Nuevo set #dj');
  assert.equal(body.source_info.video_size, MP4.length);
  const put = fetchFn.calls.find((c) => c.init.method === 'PUT');
  assert.equal(put.init.headers['Content-Range'], `bytes 0-${MP4.length - 1}/${MP4.length}`);
  assert.equal(put.init.headers['Content-Type'], 'video/mp4');
  // Publicada: el archivo se borra del servidor.
  await assert.rejects(readFile(join(dataDir, 'publish-media', video.file)));
});

test('TikTok rechaza por cuenta pública sin auditar: falla con la explicación, sin reintentar', async () => {
  await connectReal(fakeTikTok({
    '/video/init/': () => ({ ok: false, status: 403, json: async () => ({ error: { code: 'unaudited_client_can_only_post_to_private_accounts', message: 'x' } }) }),
  }));
  const video = await upload(MP4);
  const r = await pub.createPost({ network: 'tiktok', items: [{ file: video.file }], tiktok: OPTS }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  const p = (await pub.listPosts()).history.find((x) => x.id === r.post.id);
  assert.equal(p.status, 'failed');
  assert.match(p.error, /Cuenta privada/);
});

test('TikTok caído al iniciar: queda programada para reintentar; si falla después de subir, no se repite', async () => {
  await connectReal(fakeTikTok({ '/video/init/': () => ({ ok: false, status: 503, json: async () => ({ error: { code: 'internal', message: 'caído' } }) }) }));
  const video = await upload(MP4);
  let r = await pub.createPost({ network: 'tiktok', items: [{ file: video.file }], tiktok: OPTS }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  let p = (await pub.listPosts()).scheduled.find((x) => x.id === r.post.id);
  assert.equal(p.status, 'scheduled');
  assert.match(p.error, /intento 1 de 3/);
  await pub.cancelPost(r.post.id);

  await connectReal(fakeTikTok({ '/status/fetch/': () => ({ ok: true, status: 200, json: async () => ({ data: { status: 'FAILED', fail_reason: 'frame_rate_check_failed' }, error: { code: 'ok' } }) }) }));
  const v2 = await upload(MP4);
  r = await pub.createPost({ network: 'tiktok', items: [{ file: v2.file }], tiktok: OPTS }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  p = (await pub.listPosts()).history.find((x) => x.id === r.post.id);
  assert.equal(p.status, 'failed');
  assert.match(p.error, /cuadros por segundo/);
});

test('simulación (MOCK_META=1 sin credenciales): conectar y publicar sin llamar a TikTok', async () => {
  const { url } = tt.startConnect({ returnTo: 'https://flash.example.test/' });
  assert.ok(url.startsWith('/tiktok/callback?'));
  const q = Object.fromEntries(new URL(url, 'https://x.test').searchParams);
  assert.match(await tt.finishConnect(q), /tiktok=ok/);
  const st = await tt.getStatus();
  assert.equal(st.simulated, true);
  assert.equal(st.creator.creator_username, 'cuenta_demo');
  const video = await upload(MP4);
  const r = await pub.createPost({ network: 'tiktok', items: [{ file: video.file }], tiktok: OPTS }, { dryRun: false });
  await pub.tick(Date.now() + 1000);
  assert.equal((await pub.listPosts()).history.find((x) => x.id === r.post.id).status, 'published');
});

test('desconectar revoca el token en TikTok y lo olvida', async () => {
  const fetchFn = await connectReal();
  await tt.disconnect();
  assert.ok(fetchFn.calls.some((c) => c.url.endsWith('/v2/oauth/revoke/')));
  assert.equal((await tt.getStatus()).connected, false);
});
