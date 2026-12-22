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
const form = (path, fields, ip = '10.0.0.1') =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': ip }, body: new URLSearchParams(fields).toString() });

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
    assert.ok(html.includes('data-hint="@ana.dj"'));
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
  assert.match(html, /data-skip>Continuar sin dejar datos/);
  assert.ok(html.includes('id="back"'));
  assert.ok(html.includes('href="https://soundcloud.com/doblesmusic"'), 'seguir abre el perfil');
  assert.ok(html.includes('data-hint="@ana.dj"'), 'el usuario del DM queda listo para el campo de Instagram');
  assert.ok(!/name="instagram"[^>]*value="@/.test(html), 'pero el campo empieza vacío');
  assert.ok(!/name="consent"[^>]*required/.test(html), 'y descargar sin datos no pide la casilla');
  assert.ok(html.includes('w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fdoblesmusic%2Fpolvos-remix'));
  assert.ok(!html.includes(VALID.downloadUrl), 'el enlace del archivo no aparece en la página');
  // Sin pasos: solo la descarga, sin numerar.
  await json(`/api/gates/${g.id}`, 'PUT', { ...VALID, slug: 'xss', steps: { comment: false, like: false, repost: false, follow: false }, askEmail: false, showPlayer: false });
  const plain = await (await req('/d/xss')).text();
  assert.ok(!/data-action="(comment|like|repost|follow)"/.test(plain));
  assert.ok(!plain.includes('name="email"'));
  assert.ok(!plain.includes('w.soundcloud.com'));
  assert.equal(plain.match(/<section data-step>/g).length, 1);
  assert.ok(!plain.includes('data-skip>'));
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

test('descargar sin dejar datos lleva al archivo y no guarda a nadie', async () => {
  const g = await (await json('/api/gates', 'POST', { ...VALID, slug: 'sin-datos' })).json();
  const res = await form('/d/sin-datos/download', {}, '10.0.1.1');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), VALID.downloadUrl);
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
  assert.match(html, /marca la casilla/);
  assert.ok(html.includes('value="fan@correo.cl"'), 'no se pierde lo escrito');
  const bad = await form('/d/consent/download', { email: 'no-es-correo', consent: '1' }, '10.0.2.1');
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /correo no parece válido/);
  const list = await (await req('/api/fans')).json();
  assert.ok(!list.fans.some((f) => f.email));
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
