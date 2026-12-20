import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'compare-')); // nada toca data/ real
const {
  parseUsername, discoveryMode, discoveryFields, fetchAccount, explainError, summarize,
  sanitizeStore, addSnapshots, followerChange, getCompare, addAccount, removeAccount, MAX_ACCOUNTS,
} = await import('../src/compare.js');

const NOW = Date.parse('2026-12-20T12:00:00Z');
const D = 24 * 3600 * 1000;
const ago = (d) => new Date(NOW - d * D).toISOString();

test('usuario: acepta @, enlaces y mayúsculas; rechaza lo que no es un usuario', () => {
  assert.equal(parseUsername('@DoblesMusic'), 'doblesmusic');
  assert.equal(parseUsername(' https://www.instagram.com/artbat/?hl=es '), 'artbat');
  assert.equal(parseUsername('instagram.com/dj.uno_2'), 'dj.uno_2');
  for (const bad of ['', 'a b', 'x'.repeat(31), '.punto', 'dos..puntos', 'fin.', 'usuario){followers}', 42, null]) {
    assert.equal(parseUsername(bad), '', String(bad));
  }
});

test('token: Instagram Login no sirve; Facebook pide IG_USER_ID', () => {
  assert.equal(discoveryMode({}).reason, 'no_token');
  const ig = discoveryMode({ IG_ACCESS_TOKEN: 'IGAAxyz', IG_USER_ID: '1784' });
  assert.equal(ig.ok, false);
  assert.equal(ig.reason, 'instagram_login');
  assert.match(ig.message, /EAA/);
  assert.equal(discoveryMode({ IG_ACCESS_TOKEN: 'EAAxyz' }).reason, 'missing_ig_user_id');
  assert.deepEqual(discoveryMode({ IG_ACCESS_TOKEN: 'EAAxyz', IG_USER_ID: '1784' }), { ok: true });
  assert.equal(discoveryMode({ MOCK_META: '1' }).ok, true);
  // Token aparte solo para comparar: el resto de la app sigue con el de Instagram.
  assert.deepEqual(discoveryMode({ IG_ACCESS_TOKEN: 'IGAAxyz', COMPARE_ACCESS_TOKEN: 'EAAxyz', COMPARE_IG_USER_ID: '99' }), { ok: true });
  assert.match(discoveryMode({ IG_ACCESS_TOKEN: 'IGAAxyz', COMPARE_ACCESS_TOKEN: 'EAAxyz' }).message, /COMPARE_IG_USER_ID/);
  assert.match(discoveryMode({ IG_ACCESS_TOKEN: 'IGAAxyz' }).message, /COMPARE_ACCESS_TOKEN/);
});

test('consulta con token aparte: usa COMPARE_* y no el token de la app', async () => {
  const f = fakeFetch(() => ({ body: { business_discovery: { username: 'a', followers_count: 1 } } }));
  try {
    await fetchAccount('a', { IG_ACCESS_TOKEN: 'IGAAapp', COMPARE_ACCESS_TOKEN: 'EAAsolo', COMPARE_IG_USER_ID: '99', META_BASE_URL: 'https://graph.example.test' });
    assert.equal(f.calls[0].url.pathname, '/v23.0/99');
    assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer EAAsolo');
  } finally {
    f.restore();
  }
});

// fetch falso: ninguna prueba llama a Meta de verdad.
function fakeFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: new URL(url), opts });
    const { status = 200, body } = handler(new URL(url), calls.length);
    return { ok: status < 400, status, json: async () => body };
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const env = { IG_ACCESS_TOKEN: 'EAAtest', IG_USER_ID: '1784', META_BASE_URL: 'https://graph.example.test' };

test('consulta: va a graph.facebook (o META_BASE_URL) con tu IG_USER_ID y el token en la cabecera', async () => {
  const f = fakeFetch(() => ({ body: { business_discovery: { username: 'artbat', followers_count: 10, media_count: 3 }, id: '1784' } }));
  try {
    const acc = await fetchAccount('artbat', env);
    assert.equal(acc.followers_count, 10);
    const { url, opts } = f.calls[0];
    assert.equal(url.origin + url.pathname, 'https://graph.example.test/v23.0/1784');
    assert.equal(url.searchParams.get('fields'), discoveryFields('artbat'));
    assert.match(url.searchParams.get('fields'), /business_discovery\.username\(artbat\)\{.*followers_count.*media\.limit\(25\)\{.*view_count/);
    assert.equal(opts.headers.Authorization, 'Bearer EAAtest');
    assert.equal(url.searchParams.get('access_token'), null); // el token no va en la URL
  } finally {
    f.restore();
  }
});

test('consulta: si Meta rechaza un campo, reintenta con lo mínimo; si no existe la cuenta, no reintenta', async () => {
  let f = fakeFetch((url, n) => (n === 1
    ? { status: 400, body: { error: { code: 100, message: 'Tried accessing nonexisting field (view_count)' } } }
    : { body: { business_discovery: { username: 'x', followers_count: 5 } } }));
  try {
    assert.equal((await fetchAccount('x', env)).followers_count, 5);
    assert.equal(f.calls.length, 2);
    assert.doesNotMatch(f.calls[1].url.searchParams.get('fields'), /view_count/);
  } finally {
    f.restore();
  }
  f = fakeFetch(() => ({ status: 400, body: { error: { code: 110, message: 'Invalid user id' } } }));
  try {
    await assert.rejects(fetchAccount('nadie', env), (e) => e.code === 110);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
  }
});

test('errores de Meta en palabras de la app', () => {
  assert.match(explainError({ code: 110 }, 'nadie').message, /No encontré @nadie.*profesional/);
  assert.equal(explainError({ code: 190 }, 'x').status, 401);
  assert.match(explainError({ code: 10, message: 'x' }, 'x').message, /instagram_manage_insights/);
  assert.equal(explainError({ code: 4 }, 'x').status, 429);
});

test('resumen: promedios, vistas solo de reels, interacción y publicaciones del mes', () => {
  const s = summarize({
    username: 'artbat', followers_count: 1000, media_count: 400,
    media: { data: [
      { timestamp: ago(1), media_product_type: 'REELS', like_count: 30, comments_count: 2, view_count: 900 },
      { timestamp: ago(10), media_product_type: 'FEED', like_count: 10, comments_count: 4, view_count: 5000 },
      { timestamp: ago(40), media_product_type: 'REELS', like_count: 20, comments_count: 0, view_count: 300 },
    ] },
  }, NOW);
  assert.equal(s.followers, 1000);
  assert.equal(s.mediaCount, 400);
  assert.equal(s.postsLast30, 2);
  assert.equal(s.avgLikes, 20);
  assert.equal(s.avgComments, 2);
  assert.equal(s.avgViews, 600); // la publicación FEED no cuenta
  assert.equal(s.engagement, 2.2); // (20 + 2) / 1000
  assert.equal(s.likesHidden, false);

  const hidden = summarize({ followers_count: 100, media: { data: [{ timestamp: ago(1), comments_count: 3 }] } }, NOW);
  assert.equal(hidden.likesHidden, true);
  assert.equal(hidden.engagement, null); // sin me gusta no se puede comparar
  assert.equal(summarize({ followers_count: 0 }, NOW).engagement, null);
});

test('historial: una foto por día; el cambio usa la de hace N días o la más vieja', () => {
  let store = { accounts: [], snapshots: {} };
  store = addSnapshots(store, [{ username: 'a', followers: 100 }], NOW - 10 * D);
  store = addSnapshots(store, [{ username: 'a', followers: 120 }], NOW - 3 * D);
  store = addSnapshots(store, [{ username: 'a', followers: 130 }], NOW);
  store = addSnapshots(store, [{ username: 'a', followers: 131 }], NOW + 1000); // mismo día: reemplaza
  assert.equal(store.snapshots.a.length, 3);
  assert.deepEqual(followerChange(store.snapshots.a, 7, NOW), { since: '2026-12-10', diff: 31 });
  assert.deepEqual(followerChange(store.snapshots.a, 30, NOW), { since: '2026-12-10', diff: 31 });
  assert.equal(followerChange([{ date: '2026-12-20', followers: 5 }], 7, NOW), null);
});

test('guardado: limpia usuarios, campos y fechas raras', () => {
  const s = sanitizeStore({
    accounts: ['@A', 'a', 'mal usuario', ...Array.from({ length: 30 }, (_, i) => `u${i}`)],
    snapshots: { a: [{ date: '2026-12-01', followers: 5, raro: 'x' }, { date: 'ayer', followers: 1 }], 'no valido!': [] },
  });
  assert.equal(s.accounts[0], 'a');
  assert.equal(s.accounts.length, MAX_ACCOUNTS);
  assert.deepEqual(s.snapshots, { a: [{ date: '2026-12-01', followers: 5 }] });
});

test('lista (simulado): agregar, comparar con la tuya, guardar foto y quitar', async () => {
  process.env.MOCK_META = '1';
  try {
    assert.deepEqual(await addAccount('@Otro_DJ'), { username: 'otro_dj' });
    await assert.rejects(addAccount('otro_dj'), /ya está/);
    await assert.rejects(addAccount('mal usuario'), (e) => e.status === 400);
    await assert.rejects(addAccount('noexiste_dj'), (e) => e.status === 404 && /No encontré/.test(e.message));
    await assert.rejects(addAccount('@Cuenta_Demo'), (e) => e.status === 409 && /tu cuenta/.test(e.message));

    const c = await getCompare();
    assert.equal(c.mode.ok, true);
    assert.equal(c.own.username, 'cuenta_demo');
    assert.equal(c.own.own, true);
    assert.deepEqual(c.accounts.map((a) => a.username), ['otro_dj']);
    assert.ok(c.accounts[0].followers > 0);
    // Los datos simulados nunca dan números negativos.
    for (const k of ['avgLikes', 'avgComments', 'avgViews', 'engagement']) assert.ok(!(c.accounts[0][k] < 0), k);
    assert.equal(c.history.otro_dj.length, 1);

    await removeAccount('otro_dj');
    const after = await getCompare();
    assert.equal(after.accounts.length, 0);
    assert.equal(after.history.otro_dj, undefined);
  } finally {
    delete process.env.MOCK_META;
  }
});

test('lista con token de Instagram Login: se guarda sin consultar y avisa', async () => {
  const saved = { token: process.env.IG_ACCESS_TOKEN, id: process.env.IG_USER_ID };
  process.env.IG_ACCESS_TOKEN = 'IGAAtest';
  delete process.env.IG_USER_ID;
  const f = fakeFetch(() => { throw new Error('no debería llamar a Meta'); });
  try {
    await addAccount('artbat');
    const c = await getCompare();
    assert.equal(c.mode.reason, 'instagram_login');
    assert.deepEqual(c.accounts, [{ username: 'artbat' }]);
    assert.equal(f.calls.length, 0);
    await removeAccount('artbat');
  } finally {
    f.restore();
    if (saved.token === undefined) delete process.env.IG_ACCESS_TOKEN; else process.env.IG_ACCESS_TOKEN = saved.token;
    if (saved.id !== undefined) process.env.IG_USER_ID = saved.id;
  }
});
