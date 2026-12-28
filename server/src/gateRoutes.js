// Rutas de las páginas de descarga y de la lista de fans.
// Públicas: /:code y el alias anterior /d/:slug, y el regreso desde SoundCloud. Con sesión: /api/gates y /api/fans.
import express from 'express';
import { isAuthenticated } from './auth.js';
import { isMock } from './meta.js';
import { ACTIONS, listGates, getGateByLink, createGate, updateGate, deleteGate, countStat, soundcloudTrackUrl } from './gates.js';
import * as sc from './soundcloud.js';
import { saveGateFile, gateFilePath, cleanupGateFiles, fileToken, checkFileToken, storage, startR2Upload, finishR2Upload, r2DownloadUrl } from './gateFiles.js';
import { addSignup, listFans, deleteFan, matchesSignup, updateAttempt } from './fans.js';
import { renderGatePage, renderGone, pageHeaders, newNonce, consentText } from './gatePage.js';

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => res.status(e.status && e.status < 600 ? e.status : 500).json({ error: e.message }));

// Visitas y clics se cuentan una vez por persona (IP) cada 30 min, para que recargar no infle los números.
// Las IP solo viven en memoria, no se guardan.
const SEEN_MS = 30 * 60 * 1000;
const seen = new Map();
function firstTime(req, key) {
  const now = Date.now();
  if (seen.size > 20000) for (const [k, t] of seen) if (now - t > SEEN_MS) seen.delete(k);
  const k = `${req.ip}|${key}`;
  const last = seen.get(k);
  if (last && now - last < SEEN_MS) return false;
  seen.set(k, now);
  return true;
}

// Máximo de registros por IP, para que nadie llene la lista con basura. La descarga sigue igual.
const SIGNUP_WINDOW_MS = 10 * 60 * 1000;
const SIGNUP_MAX = 10;
const signups = new Map();
function signupAllowed(req) {
  const now = Date.now();
  const recent = (signups.get(req.ip) || []).filter((t) => now - t < SIGNUP_WINDOW_MS);
  if (recent.length >= SIGNUP_MAX) return false;
  signups.set(req.ip, [...recent, now]);
  return true;
}

export function publicBase(req) {
  for (const value of [process.env.GATE_PUBLIC_URL, process.env.PUBLIC_URL]) {
    const base = (value || '').trim().replace(/\/$/, '');
    if (/^https?:\/\/[^\s/]+$/.test(base)) return base;
  }
  return `${req.protocol}://${req.get('host')}`;
}

const sourceId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v) ? v : '';
const field = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function sendPage(res, status, html, nonce) {
  res.status(status).set(pageHeaders(nonce)).send(html);
}

// Pasos que la página tiene activos. Con la API, «Seguir» funciona también con enlaces cortos.
const activeSteps = (gate) => ACTIONS.filter((a) => gate.steps?.[a]);
// La página exige conectar SoundCloud y este fan todavía no lo hizo. Sin credenciales no se exige nada.
const isLocked = (gate, unlock) => gate.requireSoundcloud && sc.isConfigured() && !sc.checkUnlock(gate.id, unlock);
// El permiso firmado del regreso desde SoundCloud también prueba que el fan ya pasó por el paso del correo
// (para conectar se exige igual que para descargar): con él no se vuelve a pedir.
const unlockOf = (req) => field(req.body?.unlock ?? req.query.unlock, 100);
const emailDone = (req, gate) => sc.checkUnlock(gate.id, unlockOf(req));
const pageOptions = (req, gate) => ({ base: publicBase(req), soundcloud: sc.isConfigured(), locked: isLocked(gate, unlockOf(req)), emailDone: emailDone(req, gate) });
// Adónde lleva «Descargar»: el archivo del servidor (con permiso de una hora) o el enlace externo.
const destination = (gate) => (gate.file ? `/${gate.code}/file?t=${encodeURIComponent(fileToken(gate.id))}` : gate.downloadUrl);
const actionList = (v) => String(v || '').split(',').filter((a) => ACTIONS.includes(a));

async function openGate(req, res) {
  const gate = await getGateByLink(req.params);
  if (!gate || !gate.enabled) {
    const nonce = newNonce();
    sendPage(res, 404, renderGone({ nonce }), nonce);
    return null;
  }
  return gate;
}

// Datos de un tema (título, carátula, artista) desde el oEmbed público de SoundCloud. No necesita credenciales.
export async function soundcloudInfo(url, fetchImpl = globalThis.fetch) {
  const track = soundcloudTrackUrl(url);
  if (isMock()) {
    return { soundcloudUrl: track, title: 'Polvos Que No Se Olvidan (Doble S Remix)', artist: 'Doble S', artworkUrl: 'https://placehold.co/500x500/b85a3c/fff.png?text=Remix' };
  }
  const res = await fetchImpl(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(track)}`, { signal: AbortSignal.timeout(8000) });
  if (res.status === 404) throw Object.assign(new Error('SoundCloud no encontró ese tema. ¿Es público?'), { status: 404 });
  if (!res.ok) throw Object.assign(new Error(`SoundCloud respondió ${res.status}`), { status: 502 });
  const data = await res.json();
  const https = (v) => (typeof v === 'string' && v.startsWith('https://') ? v.slice(0, 2000) : '');
  const author = typeof data.author_name === 'string' ? data.author_name.slice(0, 80) : '';
  let title = typeof data.title === 'string' ? data.title.slice(0, 200) : '';
  // oEmbed devuelve «Tema by Artista»: se quita el «by Artista» del final.
  if (author && title.endsWith(` by ${author}`)) title = title.slice(0, -(author.length + 4));
  return { soundcloudUrl: track, title: title.slice(0, 120), artist: author, artworkUrl: https(data.thumbnail_url).replace(/-t\d+x\d+\./, '-t500x500.') };
}

export function mountGates(app) {
  // ---------- Públicas ----------
  const pub = express.Router();
  // Solo los códigos hexadecimales de 12 caracteres ocupan rutas en la raíz.
  const paths = (suffix = '') => [`/:code([a-f0-9]{12})${suffix}`, `/d/:slug${suffix}`];
  const parseForm = express.urlencoded({ extended: false, limit: '8kb' });

  pub.get(paths(), wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    if (firstTime(req, `${gate.id}:visit`)) countStat(gate.id, 'visits').catch(() => {});
    const nonce = newNonce();
    // ?sc=…: regreso desde SoundCloud (ver /soundcloud/callback). Solo cambia lo que se muestra;
    // la descarga se desbloquea con el permiso firmado de ?unlock=.
    const status = ['ok', 'cancelado', 'error'].includes(req.query.sc) ? req.query.sc : '';
    const opts = pageOptions(req, gate);
    const result = status && { status, done: actionList(req.query.done), failed: actionList(req.query.failed), unlock: opts.emailDone ? unlockOf(req) : '' };
    sendPage(res, 200, renderGatePage(gate, { nonce, ...opts, result, values: { sourceMediaId: sourceId(req.query.ref) } }), nonce);
  }));

  pub.post(paths('/click/:action'), wrap(async (req, res) => {
    const gate = await getGateByLink(req.params);
    if (!gate || !gate.enabled || !ACTIONS.includes(req.params.action)) return res.sendStatus(404);
    if (firstTime(req, `${gate.id}:${req.params.action}`)) await countStat(gate.id, req.params.action);
    res.sendStatus(204);
  }));

  // Sin formulario (o sin JavaScript): cuenta y redirige.
  pub.get(paths('/download'), wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    // Sin formulario no hay correo: si la página lo pide, se vuelve a ella.
    if (gate.askEmail || isLocked(gate, req.query.unlock)) return res.redirect(303, `/${gate.code}`);
    if (firstTime(req, `${gate.id}:download`)) await countStat(gate.id, 'downloads');
    res.redirect(303, destination(gate));
  }));

  // El archivo guardado en el servidor. Sin permiso vigente (enlace compartido o vencido) vuelve a la página.
  pub.get(paths('/file'), wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    if (!gate.file || !checkFileToken(gate.id, req.query.t)) return res.redirect(303, `/${gate.code}`);
    if (gate.fileStore === 'r2') return res.set('Cache-Control', 'no-store').redirect(302, r2DownloadUrl(gate.file, gate.fileName));
    const file = gateFilePath(gate.file);
    if (!file) return res.redirect(303, `/${gate.code}`);
    res.download(file, gate.fileName, { headers: { 'Cache-Control': 'private, no-store' } }, (e) => {
      if (e && !res.headersSent) {
        const nonce = newNonce();
        sendPage(res, 404, renderGone({ nonce, title: 'El archivo no está disponible' }), nonce);
      }
    });
  }));

  // Los errores al guardar la actividad no deben impedir que se entregue el archivo.
  async function track(gate, attemptId, status, profile) {
    if (!attemptId) return;
    await updateAttempt(gate.id, attemptId, status, profile).catch((e) => console.error('Actividad de fans:', e.message));
  }

  // Tanto la página guiada como la versión sin JavaScript pasan por la misma validación.
  async function saveSignup(req, gate, values) {
    // Si la página pide el correo, es obligatorio para descargar (y para conectar SoundCloud).
    const unlock = sc.readUnlock(gate.id, unlockOf(req));
    if (unlock) return unlock;
    if (gate.askEmail && !values.email) return { error: 'Escribe tu correo y acepta la casilla para continuar.' };
    const filled = gate.askEmail && Boolean(values.email || values.instagram || values.soundcloud);
    if (filled && !values.consent) return { error: 'Marca la casilla de aceptación para continuar.' };
    if (filled && values.attemptId && await matchesSignup(gate.id, values.attemptId, values.email)) {
      return { attemptId: values.attemptId };
    }
    if (filled && signupAllowed(req)) {
      try {
        const attemptId = await addSignup({ ...values, consentText: consentText(gate.artist, values.sourceMediaId), gate });
        if (attemptId) await countStat(gate.id, 'signups');
        return { attemptId };
      } catch (e) {
        if (e.status === 400) return { error: e.message };
        console.error(`No se pudo guardar un fan: ${e.message}`);
      }
    }
    return {};
  }

  function formValues(req) {
    return {
      sourceMediaId: sourceId(req.body?.sourceMediaId),
      attemptId: field(req.body?.attemptId, 24),
      email: field(req.body?.email, 254),
      instagram: field(req.body?.instagram, 60),
      soundcloud: field(req.body?.soundcloud, 120),
      consent: req.body?.consent === '1',
      comment: field(req.body?.comment, sc.MAX_COMMENT),
    };
  }

  function renderAgain(req, res, gate, values, error) {
    const nonce = newNonce();
    const opts = pageOptions(req, gate);
    // Si ya había desbloqueado, el permiso se conserva al volver a mostrar la página.
    const result = opts.emailDone ? { status: '', done: [], failed: [], unlock: unlockOf(req) } : null;
    sendPage(res, 400, renderGatePage(gate, { nonce, ...opts, result, values, error }), nonce);
  }

  pub.post(paths('/signup'), parseForm, wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    const { error, attemptId } = await saveSignup(req, gate, formValues(req));
    res.set('Cache-Control', 'no-store');
    if (error) return res.status(400).json({ error });
    res.json({ attemptId: attemptId || '' });
  }));

  pub.post(paths('/download'), parseForm, wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    const values = formValues(req);
    if (isLocked(gate, req.body?.unlock)) return renderAgain(req, res, gate, values, 'Conecta tu cuenta de SoundCloud para desbloquear la descarga.');
    const { error, attemptId } = await saveSignup(req, gate, values);
    if (error) return renderAgain(req, res, gate, values, error);
    if (firstTime(req, `${gate.id}:download`)) await countStat(gate.id, 'downloads');
    await track(gate, attemptId, 'requested');
    res.redirect(303, destination(gate));
  }));

  // «Hacerlo con SoundCloud»: guarda los datos (si los dejó) y manda al fan a autorizar la app.
  pub.post(paths('/soundcloud'), parseForm, wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    const values = formValues(req);
    if (!sc.isConfigured()) return renderAgain(req, res, gate, values, 'La conexión con SoundCloud no está disponible. Usa los enlaces para abrir SoundCloud.');
    const { error, attemptId } = await saveSignup(req, gate, values);
    if (error) return renderAgain(req, res, gate, values, error);
    // Si la página lo exige, se hacen todos los pasos activos (como en Droploud); si no, los que eligió.
    const actions = gate.requireSoundcloud ? activeSteps(gate) : sc.pickActions(req.body?.do, activeSteps(gate));
    if (!actions.length && !gate.requireSoundcloud) return renderAgain(req, res, gate, values, 'Elige al menos una acción para hacer en SoundCloud.');
    if (actions.includes('comment') && !values.comment) return renderAgain(req, res, gate, values, 'Escribe tu comentario para conectar SoundCloud.');
    try {
      res.redirect(303, sc.startConnect({ gate, actions, comment: values.comment, attemptId, base: publicBase(req) }));
    } catch (e) {
      await track(gate, attemptId, 'error');
      renderAgain(req, res, gate, values, e.message);
    }
  }));

  // Regreso desde SoundCloud (la «Redirect URI» de la app). Hace las acciones con el token del fan,
  // lo descarta y vuelve a la página con el resultado y, si salió bien, el permiso de descarga.
  pub.get('/soundcloud/callback', wrap(async (req, res) => {
    const entry = sc.takeState(req.query.state);
    const gate = entry && (await getGateByLink({ code: entry.code }));
    if (!gate || !gate.enabled) {
      const nonce = newNonce();
      return sendPage(res, 400, renderGone({ nonce, title: 'La conexión con SoundCloud venció' }), nonce);
    }
    if (req.query.error || !req.query.code) {
      await track(gate, entry.attemptId, 'error');
      return res.redirect(303, `/${gate.code}?sc=cancelado`);
    }
    let result;
    try {
      result = await sc.supportTrack(req.query.code, entry, gate);
    } catch (e) {
      await track(gate, entry.attemptId, 'error');
      console.error(`SoundCloud (${gate.slug}): ${e.message}`);
      return res.redirect(303, `/${gate.code}?sc=error`);
    }
    await countStat(gate.id, 'connected');
    await track(gate, entry.attemptId, 'connected', result.profile?.permalink);
    for (const a of result.done) await countStat(gate.id, `${a}Done`);
    const q = new URLSearchParams({ sc: 'ok', done: result.done.join(','), failed: result.failed.join(','), unlock: sc.unlockToken(gate.id, Date.now(), entry.attemptId) });
    res.redirect(303, `/${gate.code}?${q}`);
  }));

  app.use(pub);

  // ---------- Administración ----------
  const admin = express.Router();
  // La sesión se revisa en cada ruta: un `use` aquí atraparía también /api/login y /api/session.
  const guard = (req, res, next) => (isAuthenticated(req) ? next() : res.status(401).json({ error: 'Inicia sesión', auth: true }));

  admin.get('/gates', guard, wrap(async (req, res) => res.json({
    base: publicBase(req),
    storage: storage(),
    soundcloud: { configured: sc.isConfigured(), simulated: sc.isSimulated(), redirectUri: sc.redirectUri(publicBase(req)) },
    gates: await listGates(),
  })));
  admin.get('/gates/soundcloud-info', guard, wrap(async (req, res) => res.json(await soundcloudInfo(req.query.url))));
  // Sube el archivo tal cual (sin formulario): ?name=<nombre original>. Después va en `file` al guardar.
  admin.post('/gates/files', guard, wrap(async (req, res) => {
    const saved = await saveGateFile(req, { name: field(req.query.name, 200) });
    res.json(saved);
    listGates()
      .then((gates) => cleanupGateFiles(new Set([saved.file, ...gates.map((g) => g.file).filter(Boolean)])))
      .catch(() => {});
  }));
  // Con R2: el navegador pide un enlace, sube directo y después confirma para que se revise el archivo.
  admin.post('/gates/files/r2', guard, wrap(async (req, res) => res.json(startR2Upload({ name: req.body?.name, size: req.body?.size }))));
  admin.post('/gates/files/r2/confirm', guard, wrap(async (req, res) => res.json(await finishR2Upload({ file: req.body?.file, name: field(req.body?.name, 200) }))));
  admin.post('/gates', guard, wrap(async (req, res) => res.json(await createGate(req.body))));
  admin.put('/gates/:id', guard, wrap(async (req, res) => res.json(await updateGate(req.params.id, req.body))));
  admin.delete('/gates/:id', guard, wrap(async (req, res) => {
    await deleteGate(req.params.id);
    res.json({ ok: true });
  }));

  admin.get('/fans', guard, wrap(async (req, res) => res.json({ fans: await listFans() })));
  admin.delete('/fans/:id', guard, wrap(async (req, res) => {
    await deleteFan(req.params.id);
    res.json({ ok: true });
  }));

  app.use('/api', admin);
}
