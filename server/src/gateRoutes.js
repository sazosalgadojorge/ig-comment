// Rutas de las páginas de descarga y de la lista de fans.
// Públicas: /:code y el alias anterior /d/:slug. Con sesión: /api/gates y /api/fans.
import express from 'express';
import { isAuthenticated } from './auth.js';
import { isMock } from './meta.js';
import { ACTIONS, listGates, getGateByLink, createGate, updateGate, deleteGate, countStat, soundcloudTrackUrl } from './gates.js';
import { addSignup, listFans, deleteFan } from './fans.js';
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

const field = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function sendPage(res, status, html, nonce) {
  res.status(status).set(pageHeaders(nonce)).send(html);
}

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
    // ?ig=usuario: lo agrega el botón del DM ({username}). Se ofrece para rellenar el campo de Instagram
    // cuando la persona deja sus datos; nunca se guarda si no lo envía y acepta.
    const ig = field(req.query.ig, 60).replace(/^@/, '');
    sendPage(res, 200, renderGatePage(gate, { nonce, base: publicBase(req), values: { igHint: /^[\w.]{1,30}$/.test(ig) ? `@${ig}` : '' } }), nonce);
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
    if (firstTime(req, `${gate.id}:download`)) await countStat(gate.id, 'downloads');
    res.redirect(303, gate.downloadUrl);
  }));

  pub.post(paths('/download'), parseForm, wrap(async (req, res) => {
    const gate = await openGate(req, res);
    if (!gate) return;
    const values = {
      email: field(req.body?.email, 254),
      instagram: field(req.body?.instagram, 60),
      soundcloud: field(req.body?.soundcloud, 120),
      consent: req.body?.consent === '1',
    };
    const filled = gate.askEmail && Boolean(values.email || values.instagram || values.soundcloud);
    const again = (error) => {
      const nonce = newNonce();
      sendPage(res, 400, renderGatePage(gate, { nonce, base: publicBase(req), values, error }), nonce);
    };
    if (filled && !values.consent) return again('Para guardar tus datos marca la casilla de aceptación, o deja los campos vacíos para descargar sin dejarlos.');
    if (filled && signupAllowed(req)) {
      try {
        const fan = await addSignup({ ...values, consentText: consentText(gate.artist), gate });
        if (fan) await countStat(gate.id, 'signups');
      } catch (e) {
        if (e.status === 400) return again(e.message);
        console.error(`No se pudo guardar un fan: ${e.message}`);
      }
    }
    if (firstTime(req, `${gate.id}:download`)) await countStat(gate.id, 'downloads');
    res.redirect(303, gate.downloadUrl);
  }));

  app.use(pub);

  // ---------- Administración ----------
  const admin = express.Router();
  // La sesión se revisa en cada ruta: un `use` aquí atraparía también /api/login y /api/session.
  const guard = (req, res, next) => (isAuthenticated(req) ? next() : res.status(401).json({ error: 'Inicia sesión', auth: true }));

  admin.get('/gates', guard, wrap(async (req, res) => res.json({ base: publicBase(req), gates: await listGates() })));
  admin.get('/gates/soundcloud-info', guard, wrap(async (req, res) => res.json(await soundcloudInfo(req.query.url))));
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
