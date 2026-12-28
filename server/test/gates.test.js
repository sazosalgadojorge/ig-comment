// Páginas de descarga y lista de fans. Carpeta de datos temporal y sin llamadas reales a SoundCloud.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'igc-gates-'));
process.env.MOCK_META = '1';
delete process.env.APP_PASSWORD;
delete process.env.PUBLIC_URL;
delete process.env.GATE_PUBLIC_URL;
// Registro de envíos con dos personas que comentaron (una de ellas también deja sus datos al descargar).
await writeFile(join(process.env.DATA_DIR, 'sent.json'), JSON.stringify({
  c1: { username: 'Ana.dj', mediaId: 'm1', status: 'sent', at: '2026-12-01T10:00:00Z' },
  c2: { username: 'ana.dj', mediaId: 'm2', status: 'replied', at: '2026-12-02T10:00:00Z' },
  c3: { username: 'luis', mediaId: 'm1', status: 'manual', at: '2026-12-03T10:00:00Z' },
  c4: { username: 'pedro', mediaId: 'm1', status: 'failed', at: '2026-12-03T10:00:00Z' },
}));

const gates = await import('../src/gates.js');
test('el hito de descargas conserva su fecha cuando cambia la página', () => {
  const gate = { stats: { downloads: 209 }, updatedAt: '2026-12-22',
    daily: { '2026-12-10': { downloads: 5 }, '2026-12-15': { downloads: 9 }, '2026-12-21': { visits: 32 } } };
  assert.equal(gates.downloadMilestone(gate), '2026-12-10');
  assert.equal(gates.downloadMilestone({ stats: { downloads: 99 } }), null);
});
const fans = await import('../src/fans.js');
const { mountGates, soundcloudInfo } = await import('../src/gateRoutes.js');
const { buttonFor } = await import('../src/jobs.js');

let server;
let base;
before(async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  mountGates(app);
  await new Promise((r) => (server = app.listen(0, '127.0.0.1', r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const req = (path, opts = {}) => fetch(`${base}${path}`, { redirect: 'manual', ...opts });
const json = (path, method, body) => req(path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
// Las páginas piden el correo por defecto: si la prueba no manda uno, va uno de ejemplo con la casilla.
const withEmail = (fields, ip) => ('email' in fields ? fields : { ...fields, email: `fan-${ip}@ejemplo.cl`, consent: '1' });
const form = (path, fields, ip = '10.0.0.1') =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': ip }, body: new URLSearchParams(withEmail(fields, ip)).toString() });

const VALID = {
  title: 'Polvos Que No Se Olvidan (Doble S Remix)',
  artist: 'Doble S',
  soundcloudUrl: 'https://soundcloud.com/doblesmusic/polvos-remix?si=abc&utm_source=x',
  downloadUrl: 'https://drive.example.com/archivo.wav',
  artworkUrl: 'https://i1.sndcdn.com/artworks-xyz-t500x500.jpg',
};

test('validación: título, enlaces https y SoundCloud de un tema', () => {
  const g = gates.sanitizeGateInput(VALID);
  assert.equal(g.soundcloudUrl, 'https://soundcloud.com/doblesmusic/polvos-remix');
  assert.deepEqual(g.steps, { comment: true, like: true, repost: true, follow: true });
  assert.equal(g.askEmail, true);
  assert.throws(() => gates.sanitizeGateInput({ ...VALID, title: ' ' }), /título/);
  assert.throws(() => gates.sanitizeGateInput({ ...VALID, downloadUrl: 'http://x.com/a' }), /https/);
  assert.throws(() => gates.sanitizeGateInput({ ...VALID, downloadUrl: '' }), /Falta el enlace de descarga/);
  assert.throws(() => gates.sanitizeGateInput({ ...VALID, soundcloudUrl: 'https://evil.com/doblesmusic/x' }), /soundcloud\.com/);
  assert.throws(() => gates.sanitizeGateInput({ ...VALID, soundcloudUrl: 'https://soundcloud.com/doblesmusic' }), /enlace del tema/);
  assert.throws(() => gates.sanitizeGateInput({ ...VALID, slug: 'Con Espacios' }), /letras, números y guiones/);
  assert.equal(gates.sanitizeGateInput({ ...VALID, soundcloudUrl: 'https://on.soundcloud.com/AbC123' }).soundcloudUrl, 'https://on.soundcloud.com/AbC123');
  assert.equal(gates.soundcloudProfileUrl('https://soundcloud.com/doblesmusic/polvos-remix'), 'https://soundcloud.com/doblesmusic');
  assert.equal(gates.soundcloudProfileUrl('https://on.soundcloud.com/AbC123'), '');
  assert.equal(gates.slugify('Canción Ñandú — (Doble S Remix)!'), 'cancion-nandu-doble-s-remix');
  assert.equal(gates.slugify('¡¡!!'), 'remix');
});

test('crear, editar y borrar; el enlace no se repite', async () => {
  const a = await (await json('/api/gates', 'POST', VALID)).json();
  const b = await (await json('/api/gates', 'POST', VALID)).json();
  assert.equal(a.slug, 'polvos-que-no-se-olvidan-doble-s-remix');
  assert.equal(b.slug, `${a.slug}-2`);
  assert.match(a.code, /^[a-f0-9]{12}$/);
  assert.notEqual(a.code, b.code);
  assert.equal((await json('/api/gates', 'POST', { ...VALID, slug: a.slug })).status, 409);
  const edited = await (await json(`/api/gates/${b.id}`, 'PUT', { ...VALID, title: 'Otro', slug: 'otro' })).json();
  assert.equal(edited.slug, 'otro');
  assert.equal(edited.code, b.code);
  assert.equal(edited.title, 'Otro');
  assert.equal((await json(`/api/gates/${b.id}`, 'DELETE')).status, 200);
  assert.equal((await req(`/${b.code}`)).status, 404);
  assert.equal((await json(`/api/gates/${b.id}`, 'DELETE')).status, 404);
  const list = await (await req('/api/gates')).json();
  assert.equal(list.gates.length, 1);
  assert.equal(list.gates[0].followUrl, 'https://soundcloud.com/doblesmusic');
  assert.match(list.base, /^http:\/\/127\.0\.0\.1:/);
});

test('el código estable y el enlace antiguo comparten página, clics y descargas', async () => {
  process.env.PUBLIC_URL = 'https://service.example.com';
  process.env.GATE_PUBLIC_URL = 'https://mkt.doblesmusic.com/';
  try {
    const g = await gates.createGate({ ...VALID, slug: 'anterior' });
    gates._resetCache();
    const data = await (await req('/api/gates')).json();
    assert.equal(data.base, 'https://mkt.doblesmusic.com');
    assert.equal(data.gates.find((item) => item.id === g.id).code, g.code);
    const path = `/${g.code}`;
    const html = await (await req(`${path}?ig=ana.dj`)).text();
    assert.ok(html.includes(`action="${path}/download"`));
    const old = await (await req('/d/anterior')).text();
    assert.ok(old.includes(`property="og:url" content="${data.base}${path}"`));
    assert.equal((await req(`${path}/click/like`, { method: 'POST' })).status, 204);
    assert.equal((await req('/d/anterior/click/like', { method: 'POST' })).status, 204);
    const result = await form(`${path}/download`, {});
    assert.equal(result.status, 303);
    assert.equal(result.headers.get('location'), VALID.downloadUrl);
    const { stats } = await gates.getGateByLink({ code: g.code });
    assert.equal(stats.visits, 1);
    assert.equal(stats.like, 1);
    assert.equal(stats.downloads, 1);
    await gates.updateGate(g.id, { ...VALID, enabled: false });
    assert.equal((await req(path)).status, 404);
    assert.equal((await req(`${path}/download`)).status, 404);
    await gates.deleteGate(g.id);
  } finally {
    delete process.env.GATE_PUBLIC_URL;
    delete process.env.PUBLIC_URL;
  }
});

test('página pública: pasos de SoundCloud antes de la descarga, texto escapado y CSP', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, title: '<script>alert(1)</script> Remix', slug: 'xss' })).json();
  const res = await req('/d/xss?ig=ana.dj');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; Remix'));
  assert.match(res.headers.get('content-security-policy'), /script-src 'nonce-/);
  assert.equal(html.match(/<section data-step>/g).length, 3);
  assert.ok(html.indexOf('name="email"') < html.indexOf('data-action="comment"'));
  assert.ok(html.indexOf('data-action="comment"') < html.indexOf('Descargar</button>'), 'comentar va antes que descargar');
  assert.ok(!html.includes('data-skip'), 'sin botón para omitir');
  assert.ok(html.includes('id="back"'));
  assert.ok(html.includes('href="https://soundcloud.com/doblesmusic"'), 'seguir abre el perfil');
  assert.ok(!html.includes('name="instagram"') && !html.includes('name="soundcloud"'), 'el paso 1 solo pide el correo');
  assert.ok(/name="email" required/.test(html) && /name="consent"[^>]*required/.test(html), 'el correo y la casilla son obligatorios');
  assert.ok(html.includes('data-needs-email'), '«Continuar» se activa solo con correo y casilla');
  assert.ok(html.includes('w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fdoblesmusic%2Fpolvos-remix'));
  assert.ok(!html.includes(VALID.downloadUrl), 'el enlace del archivo no aparece en la página');
  // Sin pasos: solo la descarga, sin numerar.
  await json(`/api/gates/${g.id}`, 'PUT', { ...VALID, slug: 'xss', steps: { comment: false, like: false, repost: false, follow: false }, askEmail: false, showPlayer: false });
  const plain = await (await req('/d/xss')).text();
  assert.ok(!/data-action="(comment|like|repost|follow)"/.test(plain));
  assert.ok(!plain.includes('name="email"'));
  assert.ok(!plain.includes('w.soundcloud.com'));
  assert.equal(plain.match(/<section data-step>/g).length, 1);
  // Pausada o inexistente: 404 con página propia.
  await json(`/api/gates/${g.id}`, 'PUT', { ...VALID, slug: 'xss', enabled: false });
  const off = await req('/d/xss');
  assert.equal(off.status, 404);
  assert.match(await off.text(), /ya no está disponible/);
  assert.equal((await req('/d/no-existe')).status, 404);
  assert.equal((await form('/d/xss/download', {})).status, 404);
  await json(`/api/gates/${g.id}`, 'DELETE');
});

test('clics y visitas se cuentan una vez por persona; acciones desconocidas no', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'clics' })).json();
  const ip = { 'X-Forwarded-For': '10.0.0.9' };
  await req('/d/clics', { headers: ip });
  await req('/d/clics', { headers: ip });
  assert.equal((await req('/d/clics/click/comment', { method: 'POST', headers: ip })).status, 204);
  await req('/d/clics/click/comment', { method: 'POST', headers: ip });
  await req('/d/clics/click/repost', { method: 'POST', headers: { 'X-Forwarded-For': '10.0.0.10' } });
  assert.equal((await req('/d/clics/click/hack', { method: 'POST', headers: ip })).status, 404);
  await new Promise((r) => setTimeout(r, 20)); // la visita se guarda sin esperar
  const { stats } = (await (await req('/api/gates')).json()).gates.find((x) => x.id === g.id);
  assert.equal(stats.visits, 1);
  assert.equal(stats.comment, 1);
  assert.equal(stats.repost, 1);
  assert.equal(stats.like, 0);
});

test('si la página pide el correo, sin correo no hay descarga; si no lo pide, se descarga sin datos', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'sin-datos' })).json();
  const res = await form('/d/sin-datos/download', { email: '' }, '10.0.1.1');
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Escribe tu correo/);
  assert.equal((await req('/d/sin-datos/download')).headers.get('location'), `/${g.code}`, 'el acceso directo vuelve a la página');
  await json(`/api/gates/${g.id}`, 'PUT', { ...VALID, slug: 'sin-datos', askEmail: false });
  const free = await form('/d/sin-datos/download', { email: '' }, '10.0.1.1');
  assert.equal(free.status, 303);
  assert.equal(free.headers.get('location'), VALID.downloadUrl);
  const get = await req('/d/sin-datos/download', { headers: { 'X-Forwarded-For': '10.0.1.2' } });
  assert.equal(get.status, 303);
  const { stats } = (await (await req('/api/gates')).json()).gates.find((x) => x.id === g.id);
  assert.equal(stats.downloads, 2);
  assert.equal(stats.signups, 0);
});

test('datos sin aceptar: vuelve a la página con el aviso y no guarda nada', async () => {
  await json('/api/gates', 'POST', { ...VALID, slug: 'consent' });
  const res = await form('/d/consent/download', { email: 'fan@correo.cl' }, '10.0.2.1');
  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /Marca la casilla/);
  assert.ok(html.includes('value="fan@correo.cl"'), 'no se pierde lo escrito');
  const bad = await form('/d/consent/download', { email: 'no-es-correo', consent: '1' }, '10.0.2.1');
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /correo no parece válido/);
  const list = await (await req('/api/fans')).json();
  assert.ok(!list.fans.some((f) => f.email === 'fan@correo.cl' || f.email === 'no-es-correo'));
});

test('con aceptación se guarda el fan, se une con quien comentó y no se duplica', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'fans' })).json();
  const res = await form('/d/fans/download', { email: ' Fan@Correo.CL ', instagram: '@Ana.DJ', soundcloud: 'https://soundcloud.com/anadj/likes', consent: '1' }, '10.0.3.1');
  assert.equal(res.status, 303);
  await form('/d/fans/download', { email: 'fan@correo.cl', consent: '1' }, '10.0.3.2');
  const { fans: rows } = await (await req('/api/fans')).json();
  const ana = rows.filter((f) => f.instagram === 'ana.dj');
  assert.equal(ana.length, 1, 'una sola fila por persona');
  assert.equal(ana[0].email, 'fan@correo.cl');
  assert.equal(ana[0].soundcloud, 'anadj');
  assert.equal(ana[0].comments, 2);
  assert.equal(ana[0].downloads.length, 2);
  assert.equal(ana[0].source, 'both');
  assert.ok(rows.some((f) => f.instagram === 'luis' && f.source === 'instagram'));
  assert.ok(!rows.some((f) => f.instagram === 'pedro'), 'un envío fallido no cuenta');
  const { stats } = (await (await req('/api/gates')).json()).gates.find((x) => x.id === g.id);
  assert.equal(stats.signups, 2);
  const saved = JSON.parse(await readFile(join(process.env.DATA_DIR, 'fans.json'), 'utf8')).fans[0];
  assert.match(saved.consentText, /Acepto que Doble S guarde estos datos/);
  // Borrar a un fan (si lo pide): queda solo como quien comentó.
  assert.equal((await json(`/api/fans/${ana[0].id}`, 'DELETE')).status, 200);
  const after = (await (await req('/api/fans')).json()).fans.find((f) => f.instagram === 'ana.dj');
  assert.equal(after.email, '');
  assert.equal(after.source, 'instagram');
});

test('máximo de registros por IP: la descarga sigue, pero no se guardan más', async () => {
  await json('/api/gates', 'POST', { ...VALID, slug: 'spam' });
  for (let i = 0; i < 12; i++) {
    const r = await form('/d/spam/download', { email: `bot${i}@spam.com`, consent: '1' }, '10.0.4.1');
    assert.equal(r.status, 303);
  }
  const { fans: rows } = await (await req('/api/fans')).json();
  assert.equal(rows.filter((f) => f.email.endsWith('@spam.com')).length, 10);
});

test('con APP_PASSWORD la administración pide sesión y la página pública no', async () => {
  process.env.APP_PASSWORD = 'secreta';
  try {
    assert.equal((await req('/api/gates')).status, 401);
    assert.equal((await req('/api/fans')).status, 401);
    assert.equal((await json('/api/gates', 'POST', VALID)).status, 401);
    assert.equal((await req('/d/fans')).status, 200);
  } finally {
    delete process.env.APP_PASSWORD;
  }
});

test('el {username} del botón del DM se reemplaza y se codifica', () => {
  const b = { title: 'Descargar', url: 'https://x.app/d/remix?ig={username}' };
  assert.equal(buttonFor(b, 'ana.dj').url, 'https://x.app/d/remix?ig=ana.dj');
  assert.equal(buttonFor(b, 'a&b=c').url, 'https://x.app/d/remix?ig=a%26b%3Dc');
  const plain = { title: 'Ver', url: 'https://x.app/' };
  assert.equal(buttonFor(plain, 'ana'), plain);
  assert.equal(buttonFor(null, 'ana'), null);
});

test('datos del tema desde SoundCloud (oEmbed simulado)', async () => {
  delete process.env.MOCK_META;
  try {
    const calls = [];
    const fake = async (url) => {
      calls.push(url);
      return { ok: true, status: 200, json: async () => ({ title: 'Polvos (Doble S Remix) by Doble S', author_name: 'Doble S', thumbnail_url: 'https://i1.sndcdn.com/artworks-abc-t300x300.jpg' }) };
    };
    const info = await soundcloudInfo('https://soundcloud.com/doblesmusic/polvos?si=1', fake);
    assert.equal(calls[0], 'https://soundcloud.com/oembed?format=json&url=https%3A%2F%2Fsoundcloud.com%2Fdoblesmusic%2Fpolvos');
    assert.deepEqual(info, { soundcloudUrl: 'https://soundcloud.com/doblesmusic/polvos', title: 'Polvos (Doble S Remix)', artist: 'Doble S', artworkUrl: 'https://i1.sndcdn.com/artworks-abc-t500x500.jpg' });
    await assert.rejects(soundcloudInfo('https://soundcloud.com/a/b', async () => ({ ok: false, status: 404 })), /no encontró/);
    await assert.rejects(soundcloudInfo('https://evil.com/a/b', fake), /soundcloud\.com/);
  } finally {
    process.env.MOCK_META = '1';
  }
});

// ---------- Conexión con SoundCloud ----------
const sc = await import('../src/soundcloud.js');
const statsOf = async (id) => (await (await req('/api/gates')).json()).gates.find((x) => x.id === id).stats;
const formMulti = (path, pairs, ip) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': ip }, body: new URLSearchParams([...pairs, ['email', `fan-${ip}@ejemplo.cl`], ['consent', '1']]).toString() });

test('SoundCloud simulado: hace lo elegido, cuenta lo hecho y vuelve a la descarga', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'sc-sim' })).json();
  const page = await (await req('/d/sc-sim')).text();
  assert.match(page, /Hacerlo con SoundCloud/);
  assert.ok(page.includes(`formaction="/${g.code}/soundcloud"`));
  // Comentar sin escribir nada: aviso, sin ir a SoundCloud.
  const empty = await formMulti('/d/sc-sim/soundcloud', [['do', 'like'], ['do', 'comment'], ['comment', '  ']], '10.0.5.1');
  assert.equal(empty.status, 400);
  assert.match(await empty.text(), /Escribe tu comentario/);
  const start = await formMulti('/d/sc-sim/soundcloud', [['do', 'like'], ['do', 'follow'], ['do', 'hack']], '10.0.5.1');
  assert.equal(start.status, 303);
  const back = await req(start.headers.get('location'));
  assert.equal(back.status, 303);
  const to = new URL(back.headers.get('location'), base);
  assert.equal(to.pathname, `/${g.code}`);
  assert.equal(to.searchParams.get('sc'), 'ok');
  assert.equal(to.searchParams.get('done'), 'follow,like', 'acciones raras se ignoran');
  const html = await (await req(`${to.pathname}${to.search}`)).text();
  assert.match(html, /Hecho en SoundCloud: seguir y like\./);
  assert.ok(!html.includes('sin conectar'), 'al volver ya no dice «sin conectar»');
  assert.ok(html.includes('data-start="last"'));
  const stats = await statsOf(g.id);
  assert.equal(stats.connected, 1);
  assert.equal(stats.likeDone, 1);
  assert.equal(stats.followDone, 1);
  assert.equal(stats.commentDone, 0);
  // Dejó su correo antes de conectar: su ficha queda con el usuario de SoundCloud.
  const fan = (await (await req('/api/fans')).json()).fans.find((f) => f.email === 'fan-10.0.5.1@ejemplo.cl');
  assert.equal(fan.soundcloud, 'fan-simulado');
  // El `state` es de un solo uso.
  assert.equal((await req(start.headers.get('location'))).status, 400);
  // Sin elegir nada: aviso, sin ir a SoundCloud.
  const none = await formMulti('/d/sc-sim/soundcloud', [], '10.0.5.1');
  assert.equal(none.status, 400);
  assert.match(await none.text(), /al menos una acción/);
});

test('SoundCloud real: PKCE, token de un uso y llamadas a la API', async () => {
  delete process.env.MOCK_META;
  process.env.SOUNDCLOUD_CLIENT_ID = 'cid';
  process.env.SOUNDCLOUD_CLIENT_SECRET = 'secret';
  const calls = [];
  sc._setFetch(async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', auth: opts.headers?.Authorization, body: opts.body && String(opts.body) });
    const ok = (data, status = 200) => ({ ok: true, status, json: async () => data });
    if (String(url).endsWith('/oauth/token')) return ok({ access_token: 'tok-1' });
    if (String(url).includes('/resolve?')) return ok({ kind: 'track', urn: 'soundcloud:tracks:42', user: { urn: 'soundcloud:users:7' } });
    if (String(url).endsWith('/me')) return ok({ permalink: 'Ana-DJ', username: 'Ana DJ' });
    if (String(url).includes('/reposts/')) return { ok: false, status: 429, json: async () => ({}) };
    return ok(null, 201);
  });
  try {
    const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'sc-real' })).json();
    const start = await formMulti('/d/sc-real/soundcloud', [['do', 'like'], ['do', 'repost'], ['do', 'comment'], ['comment', '¡Temazo!']], '10.0.6.1');
    const auth = new URL(start.headers.get('location'));
    assert.equal(auth.origin + auth.pathname, 'https://secure.soundcloud.com/authorize');
    assert.equal(auth.searchParams.get('client_id'), 'cid');
    assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(auth.searchParams.get('redirect_uri'), `${base}/soundcloud/callback`);
    const back = await req(`/soundcloud/callback?code=abc&state=${auth.searchParams.get('state')}`);
    const to = new URL(back.headers.get('location'), base);
    assert.equal(to.searchParams.get('done'), 'like,comment');
    assert.equal(to.searchParams.get('failed'), 'repost', 'una acción que falla no frena a las demás');
    const token = calls.find((c) => c.url.endsWith('/oauth/token'));
    assert.match(token.body, /code_verifier=/);
    assert.match(token.body, /code=abc/);
    assert.ok(calls.some((c) => c.method === 'POST' && c.url === 'https://api.soundcloud.com/likes/tracks/soundcloud:tracks:42' && c.auth === 'OAuth tok-1'));
    const comment = calls.find((c) => c.url.endsWith('/tracks/soundcloud:tracks:42/comments'));
    assert.deepEqual(JSON.parse(comment.body), { comment: { body: '¡Temazo!' } });
    assert.ok(calls.some((c) => c.url.endsWith('/sign-out')), 'se cierra la sesión del token');
    const fan = (await (await req('/api/fans')).json()).fans.find((f) => f.email === 'fan-10.0.6.1@ejemplo.cl');
    assert.equal(fan.soundcloud, 'ana-dj', 'el usuario de SoundCloud queda en la ficha del fan');
    const stats = await statsOf(g.id);
    assert.equal(stats.repostDone, 0);
    assert.equal(stats.commentDone, 1);
    // El fan cancela en SoundCloud.
    const again = await formMulti('/d/sc-real/soundcloud', [['do', 'like']], '10.0.6.1');
    const state = new URL(again.headers.get('location')).searchParams.get('state');
    const cancel = await req(`/soundcloud/callback?error=access_denied&state=${state}`);
    assert.match(cancel.headers.get('location'), /\?sc=cancelado$/);
  } finally {
    sc._setFetch();
    sc._reset();
    delete process.env.SOUNDCLOUD_CLIENT_ID;
    delete process.env.SOUNDCLOUD_CLIENT_SECRET;
    process.env.MOCK_META = '1';
  }
});

test('página que exige SoundCloud: sin conectar no hay descarga; con permiso sí', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'sc-gate', requireSoundcloud: true })).json();
  const page = await (await req('/d/sc-gate')).text();
  assert.match(page, /Conectar con SoundCloud/);
  assert.match(page, /para desbloquear la descarga/);
  assert.ok(!page.includes('type="submit">'), 'sin botón de descarga');
  assert.equal((await form('/d/sc-gate/download', {}, '10.0.7.1')).status, 400);
  assert.equal((await req('/d/sc-gate/download')).headers.get('location'), `/${g.code}`);
  assert.equal((await form('/d/sc-gate/download', { unlock: `${Date.now() + 1000}.falso` }, '10.0.7.1')).status, 400);
  assert.ok(!/<textarea name="comment"[^>]* required/.test(page), 'sin required: no debe bloquear «Continuar» ni «Descargar»');
  assert.equal((await formMulti('/d/sc-gate/soundcloud', [], '10.0.7.1')).status, 400, 'sin comentario no conecta');
  // Exige todos los pasos activos, aunque el formulario no mande ninguno.
  const start = await formMulti('/d/sc-gate/soundcloud', [['comment', '¡Temazo!']], '10.0.7.1');
  const to = new URL((await req(start.headers.get('location'))).headers.get('location'), base);
  assert.equal(to.searchParams.get('done'), 'follow,like,repost,comment');
  const unlocked = await (await req(`${to.pathname}${to.search}`)).text();
  assert.match(unlocked, /Tu descarga está lista/);
  assert.ok(!unlocked.includes('name="email"'), 'al volver no se pide de nuevo el correo (ya lo dejó antes de conectar)');
  const noEmail = await form('/d/sc-gate/download', { email: '', unlock: to.searchParams.get('unlock') }, '10.0.7.2');
  assert.equal(noEmail.status, 303, 'con el permiso, descargar no exige otra vez el correo');
  const ok = await form('/d/sc-gate/download', { unlock: to.searchParams.get('unlock') }, '10.0.7.1');
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), VALID.downloadUrl);
  // El permiso es de esta página.
  const other = await (await json('/api/gates', 'POST', { ...VALID, slug: 'sc-gate-2', requireSoundcloud: true })).json();
  assert.equal((await form(`/${other.code}/download`, { unlock: to.searchParams.get('unlock') }, '10.0.7.1')).status, 400);
  assert.ok(sc.checkUnlock(g.id, sc.unlockToken(g.id)));
  assert.ok(!sc.checkUnlock(g.id, sc.unlockToken(g.id, Date.now() - 2 * 60 * 60 * 1000)), 'vence en una hora');
});

// ---------- Archivo guardado en el servidor ----------
const files = await import('../src/gateFiles.js');
const WAV = Buffer.concat([Buffer.from('RIFF$\u0000\u0000\u0000WAVEfmt ', 'latin1'), Buffer.alloc(64, 1)]);
const upload = (body, name, type = 'audio/wav') => req(`/api/gates/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': type }, body });

test('formatos: se reconoce por los bytes, no por el nombre', () => {
  assert.equal(files.sniffAudio(WAV), 'wav');
  assert.equal(files.sniffAudio(Buffer.from('ID3\u0004xxxxxxxxxxxx', 'latin1')), 'mp3');
  assert.equal(files.sniffAudio(Buffer.from('fLaC\u0000xxxxxxxxxxx', 'latin1')), 'flac');
  assert.equal(files.sniffAudio(Buffer.from('PK\u0003\u0004xxxxxxxxxxxx', 'latin1')), 'zip');
  assert.equal(files.sniffAudio(Buffer.from('<html>xxxxxxxxxxx', 'latin1')), '');
  assert.equal(files.downloadName('../../etc/Mi "Remix".mp3', 'wav'), 'Mi Remix.wav');
  assert.equal(files.downloadName('', 'zip'), 'descarga.zip');
});

test('archivo propio: se sube, se descarga con permiso y se borra con la página', async () => {
  const up = await upload(WAV, 'Polvos (Doble S Remix).wav');
  assert.equal(up.status, 200);
  const saved = await up.json();
  assert.match(saved.file, /^[a-f0-9]{32}\.wav$/);
  assert.equal(saved.fileName, 'Polvos (Doble S Remix).wav');
  assert.equal(saved.fileSize, WAV.length);
  assert.equal((await upload(Buffer.from('<script>alert(1)</script>'), 'x.wav')).status, 415);
  assert.equal((await upload(Buffer.alloc(0), 'x.wav')).status, 400);

  const { downloadUrl, ...noLink } = VALID;
  assert.equal((await json('/api/gates', 'POST', { ...noLink, slug: 'sin-nada' })).status, 400, 'sin archivo ni enlace');
  assert.equal((await json('/api/gates', 'POST', { ...noLink, slug: 'falso', file: `${'0'.repeat(32)}.wav` })).status, 400, 'archivo que no existe');
  const g = await (await json('/api/gates', 'POST', { ...noLink, slug: 'propio', ...saved })).json();
  assert.equal(g.file, saved.file);

  const dl = await form('/d/propio/download', {}, '10.0.8.1');
  assert.equal(dl.status, 303);
  const to = dl.headers.get('location');
  assert.match(to, new RegExp(`^/${g.code}/file\\?t=`));
  const got = await req(to);
  assert.equal(got.status, 200);
  assert.match(got.headers.get('content-disposition'), /attachment; filename="Polvos \(Doble S Remix\)\.wav"/);
  assert.equal(got.headers.get('cache-control'), 'private, no-store');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(WAV));
  // Sin permiso, vencido o de otra página: vuelve a la página.
  assert.equal((await req(`/${g.code}/file`)).headers.get('location'), `/${g.code}`);
  assert.equal((await req(`/${g.code}/file?t=${files.fileToken(g.id, Date.now() - 2 * 60 * 60 * 1000)}`)).headers.get('location'), `/${g.code}`);
  assert.equal((await req(`/${g.code}/file?t=${files.fileToken('otra')}`)).status, 303);
  // Reemplazar el archivo borra el anterior; borrar la página borra el actual.
  const second = await (await upload(WAV, 'v2.wav')).json();
  await json(`/api/gates/${g.id}`, 'PUT', { ...noLink, slug: 'propio', ...second });
  assert.equal(await files.gateFileExists(saved.file), false);
  assert.equal(await files.gateFileExists(second.file), true);
  await json(`/api/gates/${g.id}`, 'DELETE');
  assert.equal(await files.gateFileExists(second.file), false);
});

test('archivo propio en una página que exige SoundCloud: primero desbloquear', async () => {
  const saved = await (await upload(WAV, 'lock.wav')).json();
  const { downloadUrl, ...noLink } = VALID;
  const g = await (await json('/api/gates', 'POST', { ...noLink, slug: 'propio-sc', requireSoundcloud: true, ...saved })).json();
  assert.equal((await req('/d/propio-sc/download')).headers.get('location'), `/${g.code}`);
  const ok = await form('/d/propio-sc/download', { unlock: sc.unlockToken(g.id) }, '10.0.9.1');
  assert.match(ok.headers.get('location'), new RegExp(`^/${g.code}/file\\?t=`));
});

// ---------- Archivos en Cloudflare R2 ----------
const r2 = await import('../src/r2.js');

test('firma S3: coincide con el ejemplo de la documentación de AWS', () => {
  const url = r2.presign({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', expires: 86400, now: new Date('2013-05-24T00:00:00Z') });
  assert.ok(url.endsWith('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'));
});

test('R2: sube directo, revisa el formato, descarga firmada y borra', async () => {
  Object.assign(process.env, { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'sec', R2_BUCKET: 'remixes' });
  const objects = new Map();
  const calls = [];
  r2._setFetch(async (url, opts = {}) => {
    const u = new URL(url);
    const method = opts.method || 'GET';
    calls.push(`${method} ${u.pathname}`);
    const key = u.pathname.replace('/remixes/', '');
    const body = objects.get(key);
    if (method === 'DELETE') { objects.delete(key); return { ok: true, status: 204 }; }
    if (!body) return { ok: false, status: 404 };
    if (method === 'HEAD') return { ok: true, status: 200 };
    return { ok: true, status: 206, headers: new Headers({ 'content-range': `bytes 0-15/${body.length}` }), arrayBuffer: async () => body.subarray(0, 16) };
  });
  try {
    assert.equal((await (await req('/api/gates')).json()).storage, 'r2');
    assert.equal((await json('/api/gates/files/r2', 'POST', { name: 'x.exe', size: 10 })).status, 415);
    assert.equal((await json('/api/gates/files/r2', 'POST', { name: 'x.wav', size: 10 * 1024 ** 3 })).status, 413);
    const start = await (await json('/api/gates/files/r2', 'POST', { name: 'Canción (Remix).wav', size: WAV.length })).json();
    const put = new URL(start.uploadUrl);
    assert.equal(put.host, 'acc.r2.cloudflarestorage.com');
    assert.equal(put.pathname, `/remixes/gate-files/${start.file}`);
    assert.ok(put.searchParams.get('X-Amz-Signature'));
    // Sin subir todavía: avisa del CORS.
    assert.match((await (await json('/api/gates/files/r2/confirm', 'POST', { file: start.file, name: 'a.wav' })).json()).error, /CORS/);
    // Algo que no es audio se rechaza y se borra.
    objects.set(`gate-files/${start.file}`, Buffer.from('<html>no es audio</html>'));
    assert.equal((await json('/api/gates/files/r2/confirm', 'POST', { file: start.file, name: 'a.wav' })).status, 415);
    assert.equal(objects.size, 0);
    objects.set(`gate-files/${start.file}`, WAV);
    const saved = await (await json('/api/gates/files/r2/confirm', 'POST', { file: start.file, name: 'Canción (Remix).wav' })).json();
    assert.deepEqual(saved, { file: start.file, fileName: 'Canción (Remix).wav', fileSize: WAV.length, fileStore: 'r2' });

    const { downloadUrl, ...noLink } = VALID;
    const g = await (await json('/api/gates', 'POST', { ...noLink, slug: 'en-r2', ...saved })).json();
    assert.equal(g.fileStore, 'r2');
    const to = (await form('/d/en-r2/download', {}, '10.0.10.1')).headers.get('location');
    const got = await req(to);
    assert.equal(got.status, 302);
    const dl = new URL(got.headers.get('location'));
    assert.equal(dl.pathname, `/remixes/gate-files/${start.file}`);
    assert.equal(dl.searchParams.get('X-Amz-Expires'), '900');
    assert.equal(dl.searchParams.get('response-content-disposition'), `attachment; filename="Canci_n (Remix).wav"; filename*=UTF-8''Canci%C3%B3n%20%28Remix%29.wav`);
    assert.equal((await req(`/${g.code}/file`)).headers.get('location'), `/${g.code}`, 'sin permiso no entrega el enlace de R2');
    await json(`/api/gates/${g.id}`, 'DELETE');
    assert.equal(objects.size, 0, 'borrar la página borra el archivo en R2');
  } finally {
    r2._setFetch();
    for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) delete process.env[k];
  }
});

test('la apariencia y las mediciones diarias sobreviven a una recarga y el color admite solo hexadecimales', async () => {
  const input = { title: 'Descarga', soundcloudUrl: 'https://soundcloud.com/demo/song', downloadUrl: 'https://example.org/a.mp3' };
  assert.equal(gates.sanitizeGateInput({ ...input, accent: '</style>' }).accent, '');
  const g = await gates.createGate({ ...input, accent: '#112233', buttonLabel: 'Descargar remix' });
  await gates.countStat(g.id, 'downloads');
  await gates.countStat(g.id, 'visits');
  gates._resetCache();
  const current = (await gates.listGates()).find((p) => p.id === g.id);
  assert.equal(current.buttonLabel, 'Descargar remix');
  assert.equal(current.accent, '#112233');
  assert.equal(Object.values(current.daily)[0].downloads, 1);
  assert.equal(current.stats.visits, 1);
});

test('Fans: continuar, conectar y solicitar el archivo son pasos distintos, incluso con reintentos', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'etapas', requireSoundcloud: true })).json();
  const ip = '10.0.12.1';
  const email = 'etapas@example.org';
  const fields = { email, consent: '1' };
  const row = async () => (await fans.listFans()).find((r) => r.email === email);
  const post = (action, values) => form('/d/etapas/' + action, values, ip);
  assert.equal((await post('signup', { email })).status, 400);
  assert.equal(await row(), undefined);
  const { attemptId } = await (await post('signup', fields)).json();
  assert.ok(attemptId);
  const values = { ...fields, attemptId, comment: 'Buena música' };
  assert.equal((await (await post('signup', values)).json()).attemptId, attemptId);
  assert.equal((await row()).activity[0].status, 'registered');
  assert.equal((await post('download', values)).status, 400);
  assert.equal((await row()).downloads.length, 0);
  const first = await post('soundcloud', values);
  const callback = new URL(first.headers.get('location'), base);
  await req('/soundcloud/callback?error=access_denied&state=' + callback.searchParams.get('state'));
  assert.equal((await row()).activity[0].status, 'error');
  assert.equal((await row()).downloads.length, 0);
  const retry = await post('soundcloud', values);
  const back = await req(retry.headers.get('location'));
  const unlock = new URL(back.headers.get('location'), base).searchParams.get('unlock');
  assert.equal((await row()).activity[0].status, 'connected');
  assert.equal((await row()).soundcloud, 'fan-simulado');
  assert.equal((await row()).downloads.length, 0);
  assert.equal((await statsOf(g.id)).downloads, 0);
  assert.equal((await statsOf(g.id)).signups, 1);
  fans._resetCache();
  for (let i = 0; i < 2; i++) {
    const result = await post('download', { email: '', unlock });
    assert.equal(result.headers.get('location'), VALID.downloadUrl);
  }
  const saved = await row();
  assert.equal(saved.activity.length, 1);
  assert.equal(saved.activity[0].status, 'requested');
  assert.ok(saved.activity[0].connectedAt);
  assert.equal(saved.downloads.length, 1);
  assert.equal(saved.downloads[0].gateId, g.id);
  assert.equal((await statsOf(g.id)).downloads, 1);
  assert.equal((await statsOf(g.id)).signups, 1);
});

test('Fans: la descarga directa se atribuye al registro del tema y del correo correctos', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'directa' })).json();
  const two = await (await json('/api/gates', 'POST', { ...VALID, slug: 'segunda' })).json();
  const ip = '10.0.12.2';
  const fields = { email: 'directa@example.org', consent: '1' };
  const { attemptId } = await (await form('/d/directa/signup', fields, ip)).json();
  await form('/d/segunda/signup', { ...fields, attemptId }, ip);
  await form('/d/directa/download', { ...fields, attemptId, email: 'otro@example.org' }, ip);
  const row = async () => (await fans.listFans()).find((r) => r.email === fields.email);
  assert.equal((await row()).downloads.length, 0);
  await form('/d/directa/download', { ...fields, attemptId }, ip);
  const fan = await row();
  assert.equal(fan.downloads.length, 1);
  assert.equal(fan.downloads[0].gateId, g.id);
  assert.equal(fan.activity.find((a) => a.gateId === two.id).status, 'registered');
  assert.equal(fan.activity.length, 2);
});

test('Fans: los antiguos registros conservan sus datos sin acreditar descargas', async () => {
  const file = join(process.env.DATA_DIR, 'fans.json');
  const data = JSON.parse(await readFile(file, 'utf8'));
  const at = '2026-12-21T20:00:00.000Z';
  data.fans.push({ id: 'historico', email: 'antes@example.org', soundcloud: 'artista', firstSeen: at, lastSeen: at,
    downloads: [{ gateId: 'g', title: 'Tema original', at }] });
  await writeFile(file, JSON.stringify(data));
  fans._resetCache();
  const old = (await fans.listFans()).find((r) => r.id === 'historico');
  assert.equal(old.soundcloud, 'artista');
  assert.equal(old.activity[0].title, 'Tema original');
  assert.equal(old.activity[0].status, 'legacy');
  assert.deepEqual(old.downloads, []);
});

test('el enlace del DM atribuye el registro y la solicitud solo al origen y página elegidos', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'origen' })).json();
  const url = buttonFor({ url: 'https://x.app/d/origen?ref={mediaId}' }, 'ana', 'reel-12').url;
  assert.equal(url, 'https://x.app/d/origen?ref=reel-12');
  const html = await (await req('/d/origen?ref=reel-12')).text();
  assert.match(html, /name="sourceMediaId" value="reel-12"/);
  const fields = { sourceMediaId: 'reel-12', consent: '1', email: 'origen@example.org' };
  const { attemptId } = await (await form('/d/origen/signup', fields, '10.9.1.11')).json();
  assert.ok(attemptId);
  await form('/d/origen/download', { ...fields, attemptId, sourceMediaId: 'otro' }, '10.9.1.11');
  const ids = new Set(['reel-12', 'otro']);
  assert.deepEqual([...(await fans.sourceCounts(g.id, ids))], [['reel-12', { registrations: 1, requests: 1 }]]);
  assert.equal((await fans.sourceCounts('otra', ids)).size, 0);
  assert.equal((await fans.sourceCounts(g.id, new Set(['otro']))).size, 0);
});
