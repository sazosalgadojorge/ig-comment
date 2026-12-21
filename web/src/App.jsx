import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Reposts from './Reposts.jsx';
import Downloads from './Downloads.jsx';
import AccountMetrics from './AccountMetrics.jsx';
import Compare from './Compare.jsx';
import Stories from './Stories.jsx';
import Publish from './Publish.jsx';
import Home from './Home.jsx';
import Settings from './Settings.jsx';
import { AppSidebar, BottomNav, SubNav } from './Nav.jsx';
import { SidebarProvider, SidebarInset, SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';
import { SCREENS, groupOf, screenFromHash, hashFor } from './nav.js';
import { Spinner, StatusBar } from './Flash.jsx';
import { matchesKeywords } from '../../server/src/keywords.js';
import { Panel } from '@/components/panel';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';

const DEFAULTS = {
  mode: 'dm', // 'reply': solo responde el comentario en público, sin DM
  templates: ['Hola {username}! Aquí está el enlace que pediste: https://'],
  publicOn: false,
  publicReplies: ['@{username} ¡te lo mandé por DM! 📩', '¡Listo! Revisa tus mensajes 📩⚡️', '@{username} te escribí por privado 🙌'],
  // Solo responder: lista propia, aparte de la respuesta que acompaña al DM.
  commentReplies: ['¡Gracias por comentar! 💪', '¡Se agradece! 🔥', '¡Gracias por el apoyo! 👊', '¡Gracias, de verdad! 🤝'],
  buttonOn: false,
  buttonTitle: 'Ver link',
  buttonUrl: 'https://',
  keywords: '',
  includeMedia: true,
  intervalMin: 2,
};
const MAX_VARIANTS = 10;

// Listas rápidas: un clic y quedan cargadas como variantes (después se pueden editar).
const REPLY_PRESETS = [
  ['Gracias', ['¡Gracias por comentar! 💪', '¡Se agradece! 🔥', '¡Gracias por el apoyo! 👊', '¡Gracias, de verdad! 🤝']],
  ['Con nombre', ['@{username} ¡gracias, crack! 💪', '@{username} ¡se agradece, hermano! 👊', '@{username} ¡gracias, máquina! 🔥', '@{username} ¡un abrazo, bro! 🤝']],
  ['Compa', ['¡Gracias, crack! 💪', '¡Grande, hermano! 👊', '¡Eso, máquina! 🔥', '¡Vamos con todo! 🚀']],
  ['Solo emojis', ['💪🔥', '👊', '🤝', '🔥🔥', '🚀']],
];
const DM_PUBLIC_PRESETS = [
  ['Revisa tu DM', ['@{username} ¡te lo mandé por DM! 📩', '¡Listo! Revisa tus mensajes 📩⚡️', '@{username} te escribí por privado 🙌']],
  ['Solicitudes', ['@{username} ¡te lo mandé! Si no lo ves, revisa tus solicitudes de mensaje 📩', '¡Enviado, {username}! Mira en solicitudes si no te aparece 👀']],
  ['Breve', ['@{username} ✅📩', '¡Enviado! 📩', '@{username} listo ⚡️']],
];

function Presets({ presets, list, onPick, disabled }) {
  const same = (p) => p.length === list.length && p.every((t, i) => t === list[i]);
  return (
    <div className="presets">
      <span className="muted">Listas rápidas:</span>
      {presets.map(([name, p]) => (
        <Button
          key={name}
          size="sm"
          variant="outline"
          className={cn('h-7 rounded-full px-3 text-xs', same(p) && 'border-primary bg-sidebar-accent text-sidebar-accent-foreground')}
          aria-pressed={same(p)}
          onClick={() => onPick(p)}
          disabled={disabled}
        >{name}</Button>
      ))}
    </div>
  );
}

// Reels guardados antes de separar las listas: en «Solo responder» usaban publicReplies.
const withLists = (cfg) => (cfg && !cfg.commentReplies && cfg.mode === 'reply' && cfg.publicReplies ? { ...cfg, commentReplies: cfg.publicReplies } : cfg);

// La configuración vive en el servidor (data/settings.json). Lo guardado antes en este navegador
// solo se usa como punto de partida si el servidor todavía no tiene nada.
function loadPrefs() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('ig-comment-prefs') || '{}') };
  } catch {
    return DEFAULTS;
  }
}

// El servidor calcula `eligible` y `replied` (server/src/comments.js). Solo responder: cualquier comentario aún sin respuesta.
const eligibleIn = (mode) => (c) => (mode === 'reply' ? !c.replied : c.eligible);

// Enlace web al comentario a partir del permalink de la publicación.
const commentUrl = (permalink, id) => (permalink ? `${permalink.replace(/\/?$/, '/')}c/${id}/` : '');

const fill = (t, username) => t.replaceAll('{username}', username || 'usuario');
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString() : '—');

function toCsv(rows) {
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // evita que Excel lo interprete como fórmula
    return `"${s.replaceAll('"', '""')}"`;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

function download(name, text, type = 'text/csv;charset=utf-8') {
  // BOM al inicio del CSV para que Excel lea bien las tildes.
  const url = URL.createObjectURL(new Blob(type.startsWith('text/csv') ? ['\ufeff', text] : [text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function reason(c, matches, mode) {
  if (mode === 'reply') return c.replied ? 'Ya respondido' : matches ? '' : 'No coincide con el filtro';
  if (c.manual === 'user') return 'Marcado: se lo mandaste a mano';
  if (c.manual === 'meta') return 'Ya tenía respuesta privada (desde Instagram)';
  if (c.alreadySent) return 'Ya enviado';
  if (c.userAlreadySent) return 'Usuario ya recibió';
  if (c.expired) return 'Más de 7 días';
  if (c.duplicateUser) return 'Comentario repetido del usuario';
  if (!matches) return 'No coincide con el filtro';
  return '';
}

const STATUS = { 'dry-run': 'simulado', sent: 'enviado', replied: 'respondido', failed: 'falló', skipped: 'omitido' };
const FORMAT = { button: 'con botón', text: 'texto', 'text-fallback': 'texto (Meta rechazó el botón)' };

function Results({ results }) {
  if (!results?.length) return null;
  return (
    <ul className="results">
      {results.slice(0, 50).map((r, i) => (
        <li key={`${r.commentId}-${i}`} className={r.status}>
          <strong>@{r.username || '?'}</strong> · {STATUS[r.status] || r.status}
          {r.format && r.format !== 'text' && ` · ${FORMAT[r.format]}`}
          {r.publicReply && ` · respuesta pública ${r.publicReply === 'sent' ? 'publicada' : 'falló'}`}
          {r.error && <> · {r.error}</>}
          {r.message && <div className="msg">DM: {r.message}</div>}
          {r.reply && <div className="msg">Pública: {r.reply}</div>}
        </li>
      ))}
    </ul>
  );
}

const TYPES = { VIDEO: 'Reel', IMAGE: 'Foto', CAROUSEL_ALBUM: 'Carrusel' };

// Un servidor sin desplegar todavía devuelve un solo automático (o null) en vez de la lista.
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

// Pantalla de inicio: reels con automático (primero los activos) y los configurados, con acciones rápidas.
// Usa la ficha guardada de cada reel, así no hace falta pedirle el listado a Meta al entrar.
function ReelsPanel({ ids, reels, autos, mediaById, stopping, disabled, onOpen, onStop, onForget, onThumbError }) {
  if (!ids.length) return null;
  const isRunning = (id) => autos.some((a) => a.mediaId === id && a.status === 'running');
  const groups = [['Automáticos activos', ids.filter(isRunning)], ['Otros reels configurados', ids.filter((id) => !isRunning(id))]];
  return (
    <Panel id="reels">
      <h2>Tus reels</h2>
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <div key={title} className="reel-group">
          <h3>{title}</h3>
          <ul className="reels">
            {list.map((id) => (
              <ReelItem key={id} id={id} m={mediaById(id)} configured={Boolean(reels[id])} a={autos.find((x) => x.mediaId === id)}
                stopping={stopping} disabled={disabled} onOpen={onOpen} onStop={onStop} onForget={onForget} onThumbError={onThumbError} />
            ))}
          </ul>
        </div>
      ))}
    </Panel>
  );
}

function ReelItem({ id, m, configured, a, stopping, disabled, onOpen, onStop, onForget, onThumbError }) {
  const [broken, setBroken] = useState(''); // las miniaturas de Instagram vencen con el tiempo
  const [cls, label] = a?.status === 'running'
    ? (a.dryRun ? ['on', 'Automático en prueba'] : ['live', 'Automático activo'])
    : a?.status === 'error' ? ['error', 'Detenido por error'] : ['', 'Automático apagado'];
  const src = m && thumbOf(m);
  return (
    <li className="reel">
      {src && broken !== src
        ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => { setBroken(src); onThumbError(); }} />
        : <span className="reel-thumb" />}
      <div className="reel-info">
        <strong className="reel-caption" title={m?.caption || undefined}>{m ? (m.caption || '(sin texto)').slice(0, 70) : `Publicación ${id}`}</strong>
        <span className="muted mono">
          <span className={`status-dot ${cls}`} /> {label}
          {a?.mode === 'reply' && ' · solo respuestas'}
          {a && <> · {a.dryRun ? 'simulados' : a.mode === 'reply' ? 'respondidos' : 'enviados'}: {a.sent}{a.failed ? ` · fallidos: ${a.failed}` : ''}</>}
          {a?.status === 'running' && a.nextCheck && <> · próxima {time(a.nextCheck)}</>}
          {!configured && ' · sin configuración guardada'}
        </span>
        {a?.status === 'error' && a.error && <span className="reel-error" title={a.error}>{a.error}</span>}
        {a?.status === 'running' && a.lastError && <span className="reel-error" title={a.lastError}>{a.lastError}</span>}
      </div>
      <div className="reel-actions">
        <Button variant="outline" onClick={() => onOpen(id)} disabled={disabled}>Configurar</Button>
        {a?.status === 'running'
          ? <Button variant={a.dryRun ? 'outline' : 'destructive'} onClick={() => onStop(id)} disabled={Boolean(stopping)}>{stopping === id ? 'Deteniendo…' : 'Detener'}</Button>
          : configured && <Button
          variant="link"
          onClick={() => onForget(id)}
          className="h-auto p-0 text-xs">Olvidar</Button>}
      </div>
    </li>
  );
}

// Panel lateral (abajo en el celular) que se cierra con Esc, con la ✕ o con un clic afuera.
function Drawer({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // que no se desplace la página de fondo
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);
  return (
    <div className="drawer-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="drawer-head">
          <h2>{title}</h2>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar"><X /></Button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

// Selector visual de publicaciones: portada, vista previa del reel al pasar el mouse y datos para reconocerlo.
function PostPicker({ media, reels, autos, disabled, onPick, onMore, loadingMore }) {
  const [q, setQ] = useState('');
  if (!media.length) return <p className="muted">No hay publicaciones.</p>;
  const needle = q.trim().toLowerCase();
  const list = needle ? media.filter((m) => (m.caption || '').toLowerCase().includes(needle)) : media;
  return (
    <div className="picker">
      <Input type="text" className="picker-search" autoFocus placeholder="Buscar por texto de la publicación…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!list.length && <p className="muted">Ninguna publicación contiene «{q}».</p>}
      <ul className="posts">
        {list.map((m) => (
          <PostCard key={m.id} m={m} disabled={disabled} onPick={onPick}
            state={autos.some((a) => a.mediaId === m.id && a.status === 'running') ? 'running' : reels[m.id] ? 'configured' : ''} />
        ))}
      </ul>
      {onMore && (
        <div className="picker-more">
          <Button variant="outline" onClick={onMore} disabled={loadingMore}>{loadingMore ? 'Cargando…' : 'Ver más publicaciones'}</Button>
          {needle && <span className="muted small">La búsqueda solo revisa las publicaciones ya cargadas.</span>}
        </div>
      )}
    </div>
  );
}

function PostCard({ m, state, disabled, onPick }) {
  const [broken, setBroken] = useState(false);
  const [preview, setPreview] = useState(false);
  const src = thumbOf(m);
  const video = m.media_type === 'VIDEO' && m.media_url;
  return (
    <li className="post">
      <button className="post-open" disabled={disabled} onClick={() => onPick(m.id)}
        onMouseEnter={() => video && setPreview(true)} onMouseLeave={() => setPreview(false)}
        title={m.caption || undefined}>
        <span className="post-media">
          {preview
            ? <video src={m.media_url} poster={src || undefined} autoPlay muted loop playsInline />
            : src && !broken
              ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
              : <span className="post-empty">{TYPES[m.media_type] || m.media_type}</span>}
          <span className="post-type">{TYPES[m.media_type] || m.media_type}</span>
          {state && <span className={`post-state ${state}`}>{state === 'running' ? '● Activo' : '✓ Configurado'}</span>}
        </span>
        <span className="post-body">
          <span className="post-caption">{m.caption || <em>(sin texto)</em>}</span>
          <span className="muted mono">{new Date(m.timestamp).toLocaleDateString()} · {m.comments_count ?? '?'} comentarios</span>
        </span>
      </button>
      {m.permalink && <a className="post-link" href={m.permalink} target="_blank" rel="noreferrer">Ver en Instagram ↗</a>}
    </li>
  );
}

// Miniatura de la publicación: en reels es `thumbnail_url`; `media_url` de un video es el mp4, no sirve como imagen.
const thumbOf = (m) => m.thumbnail_url || (m.media_type !== 'VIDEO' ? m.media_url : null);

function MediaCard({ m }) {
  const [broken, setBroken] = useState(false);
  const src = thumbOf(m);
  return (
    <div className="media-card">
      {src && !broken
        ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        : <div className="media-thumb-empty">{TYPES[m.media_type] || m.media_type}</div>}
      <div className="media-info">
        <p className="muted">
          {TYPES[m.media_type] || m.media_type} · {new Date(m.timestamp).toLocaleString()} · {m.comments_count ?? '?'} comentarios
        </p>
        <p className="caption">{m.caption || <em>(sin texto)</em>}</p>
        {m.permalink && (
          <Button variant="outline" asChild><a href={m.permalink} target="_blank" rel="noreferrer">Ver en Instagram ↗</a></Button>
        )}
      </div>
    </div>
  );
}

function Variants({ list, onChange, disabled, multiline, maxLength }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="variants">
      {list.map((t, i) => (
        <div key={i} className="variant">
          {multiline
            ? <Textarea rows={3} maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} />
            : <Input type="text" maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} />}
          {list.length > 1 && (
            <Button
              variant="outline"
              title="Quitar variante"
              onClick={() => onChange(list.filter((_, j) => j !== i))}
              disabled={disabled}>✕</Button>
          )}
        </div>
      ))}
      {list.length < MAX_VARIANTS && (
        <Button
          variant="outline"
          onClick={() => onChange([...list, ''])}
          disabled={disabled}>+ Agregar variante</Button>
      )}
    </div>
  );
}

export default function App({ onLogout }) {
  const [status, setStatus] = useState(null);
  const [me, setMe] = useState(null);
  const [media, setMedia] = useState([]);
  const [mediaId, setMediaId] = useState('');
  const [comments, setComments] = useState([]);
  const currentMedia = useRef('');
  const [selected, setSelected] = useState(new Set());
  const [prefs, setPrefs] = useState(loadPrefs);
  const [dryRun, setDryRun] = useState(true);
  const [job, setJob] = useState(null);
  const [autos, setAutos] = useState([]);
  const [reels, setReels] = useState({}); // configuración guardada de cada reel
  const [fallback, setFallback] = useState(null); // configuración vieja (una sola para todos), si existe
  const [configured, setConfigured] = useState(false); // el reel abierto ya tiene configuración guardada
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [screen, setScreen] = useState(() => screenFromHash(window.location.hash));
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('nav-mini') === '1'; } catch { return false; } });
  const [view, setView] = useState('home'); // 'home': tus reels · 'reel': el reel abierto
  const [picking, setPicking] = useState(false); // selector de publicaciones en el inicio
  const [mediaState, setMediaState] = useState('');
  const [mediaAfter, setMediaAfter] = useState(null); // cursor de Meta para «Ver más publicaciones»
  const [booting, setBooting] = useState(true);
  const [schedule, setSchedule] = useState(null); // resubida automática diaria, para la barra de estado // listado de publicaciones: '' sin pedir, 'loading', 'ready'
  const timer = useRef(null);

  // La pantalla sigue a la dirección (#/publicar), así funcionan Atrás y recargar.
  useEffect(() => {
    const onHash = () => setScreen(screenFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const settingsReady = useRef(false);

  const edited = useRef(false); // solo se guarda lo que cambias tú, no lo que se carga al abrir un reel
  const setPref = (k) => (v) => {
    edited.current = true;
    setPrefs((p) => ({ ...p, [k]: v }));
  };

  // Configuración con la que abre un reel: la suya si ya la tiene; si es nuevo, la del último reel
  // que configuraste (o la vieja única), para no empezar de cero.
  function prefsFor(id, all = reels, base = fallback) {
    if (all[id]) return { ...DEFAULTS, ...withLists(all[id]) };
    const latest = Object.values(all).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    return { ...DEFAULTS, ...(withLists(base) || {}), ...(withLists(latest) || {}) };
  }

  useEffect(() => {
    (async () => {
      try {
        // Al entrar solo lo liviano (cuenta, configuración, automáticos); publicaciones y comentarios, al abrir un reel.
        // Si el servidor aún no tiene /bootstrap, se pide por partes pero en paralelo.
        const boot = await api.bootstrap().catch(async () => {
          const [status, me, settings, automations] = await Promise.all([
            api.status(), api.me(), api.settings().catch(() => ({ reels: {} })), api.automation().catch(() => []),
          ]);
          return { status, me, settings, automations };
        });
        const saved = boot.settings || { reels: {} };
        setReels(saved.reels || {});
        setFallback(saved.defaults || null);
        setPrefs(prefsFor('', saved.reels || {}, saved.defaults));
        setStatus(boot.status);
        setMe(boot.me);
        setAutos(asList(boot.automations));
        if (boot.media) { // servidor anterior: todavía manda el listado al entrar
          setMedia(boot.media);
          setMediaState('ready');
        }
        if (boot.error) setError(boot.error);
      } catch (e) {
        setError(e.message);
      } finally {
        setBooting(false);
        settingsReady.current = true; // recién ahora se guarda, para no pisar lo guardado con los valores por defecto
      }
    })();
    return () => clearInterval(timer.current);
  }, []);

  // La barra de estado y el Inicio muestran la próxima resubida; se relee al cambiar de pantalla (se edita en Resubir reels).
  useEffect(() => { api.repostSchedule().then(setSchedule).catch(() => {}); }, [screen]);

  // Guarda la configuración del reel abierto poco después de cada cambio tuyo.
  useEffect(() => {
    if (!settingsReady.current || !edited.current || !mediaId) return;
    setSaveState('saving');
    const id = mediaId;
    const t = setTimeout(() => saveReel(id, prefs), 600);
    return () => clearTimeout(t);
  }, [prefs, mediaId]);

  async function saveReel(id, config) {
    setSaveState('saving');
    const { media: _old, ...rest } = config;
    try {
      const s = await api.saveReel(id, { ...rest, media: mediaById(id) }); // con su ficha, para listarlo al entrar
      setReels(s.reels);
      if (currentMedia.current === id) setConfigured(true);
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }

  async function forgetReel(id) {
    if (!window.confirm('¿Olvidar la configuración guardada de este reel? Los envíos ya hechos no se borran.')) return;
    setError('');
    try {
      const s = await api.forgetReel(id);
      setReels(s.reels);
      if (currentMedia.current === id) setConfigured(false);
    } catch (e) {
      setError(e.message);
    }
  }

  // Estado del envío automático: cada 3 s mientras corre, cada 15 s si no.
  useEffect(() => {
    let alive = true;
    let t;
    const poll = async () => {
      try {
        const list = asList(await api.automation());
        if (alive) setAutos(list);
        t = setTimeout(poll, list.some((a) => a.status === 'running') ? 3000 : 15000);
      } catch {
        t = setTimeout(poll, 15000);
      }
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);

  async function loadComments(id, all = reels, base = fallback, { fresh = false } = {}) {
    const same = id === currentMedia.current;
    if (!same) {
      edited.current = false;
      setPrefs(prefsFor(id, all, base));
      setConfigured(Boolean(all[id]));
      setSaveState('');
      if (id) api.setLastMedia(id).catch(() => {});
    }
    currentMedia.current = id;
    setMediaId(id);
    if (!same) {
      // Al recargar el mismo reel la lista sigue a la vista mientras llega la nueva.
      setComments([]);
      setSelected(new Set());
      setJob(null);
    }
    if (!id) return;
    if (!same) setLoading(true);
    setReloading(true);
    setError('');
    try {
      const { comments: list } = await api.comments(id, { fresh });
      if (currentMedia.current !== id) return; // cambiaste de publicación mientras cargaba
      setComments(list);
      setSelected(new Set(list.filter(eligibleIn(prefsFor(id, all, base).mode)).map((c) => c.id)));
    } catch (e) {
      setError(e.message);
    } finally {
      if (currentMedia.current === id) {
        setLoading(false);
        setReloading(false);
      }
    }
  }

  // Listado de publicaciones: se pide solo para elegir una nueva.
  async function loadMedia() {
    if (mediaState) return;
    setMediaState('loading');
    try {
      const page = await api.mediaPage();
      // Un servidor sin desplegar todavía no conoce /media-page: se usa el listado de siempre (sin «Ver más»).
      const items = Array.isArray(page?.items) ? page.items : await api.media();
      setMedia(Array.isArray(items) ? items : []);
      setMediaAfter(Array.isArray(page?.items) ? page.after : null);
      setMediaState('ready');
    } catch (e) {
      setMediaState('');
      setError(e.message);
    }
  }

  async function loadMoreMedia() {
    if (!mediaAfter || mediaState !== 'ready') return;
    setMediaState('more');
    try {
      const page = await api.mediaPage(mediaAfter);
      const items = Array.isArray(page?.items) ? page.items : [];
      setMedia((prev) => [...prev, ...items.filter((m) => !prev.some((p) => p.id === m.id))]);
      setMediaAfter(page?.after || null);
    } catch (e) {
      setError(e.message);
    } finally {
      setMediaState('ready');
    }
  }

  function openReel(id) {
    if (!id) return;
    setView('reel');
    setPicking(false);
    loadComments(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function choosePost() {
    setPicking(true);
    loadMedia();
  }

  // "Ya se lo mandé" / "Desmarcar": solo cambia el registro, no llama a Meta. La fila cambia al instante
  // y después se reemplaza por la lista que devuelve el servidor (que también recalcula a otros del mismo usuario).
  async function markManual(c, done) {
    setError('');
    const id = mediaId;
    const before = comments;
    setComments((list) => list.map((x) => (x.id === c.id ? { ...x, manual: done ? 'user' : null, eligible: done ? false : x.eligible } : x)));
    setSelected((prev) => {
      const next = new Set(prev);
      done ? next.delete(c.id) : next.add(c.id);
      return next;
    });
    try {
      const r = done
        ? await api.markManual({ commentId: c.id, username: c.username, mediaId: id })
        : await api.unmarkManual(c.id, id);
      const list = r.comments || (await api.comments(id)).comments; // servidor viejo: sin lista en la respuesta
      if (currentMedia.current === id) setComments(list);
    } catch (e) {
      if (currentMedia.current === id) setComments(before);
      setError(e.message);
    }
  }

  const replyOnly = prefs.mode === 'reply';
  const isEligible = eligibleIn(prefs.mode);
  // Al cambiar de modo cambian los comentarios disponibles: se vuelve a seleccionar todo lo disponible.
  function setMode(mode) {
    setPref('mode')(mode);
    setSelected(new Set(comments.filter(eligibleIn(mode)).map((c) => c.id)));
  }
  const matches = (c) => matchesKeywords(c, prefs.keywords, prefs.includeMedia);
  const sendable = (c) => isEligible(c) && matches(c);

  const stats = useMemo(() => ({
    total: comments.length,
    eligible: comments.filter(isEligible).length,
    matching: comments.filter((c) => isEligible(c) && matchesKeywords(c, prefs.keywords, prefs.includeMedia)).length,
    expired: comments.filter((c) => c.expired).length,
    noText: comments.filter((c) => c.noText).length,
    mediaOnly: comments.filter((c) => c.mediaOnly).length,
    manual: comments.filter((c) => c.manual).length,
  }), [comments, prefs.keywords, prefs.includeMedia, prefs.mode]);

  // Del listado si ya se pidió; si no, la ficha guardada con la configuración del reel.
  const mediaById = (id) => media.find((m) => m.id === id) || reels[id]?.media;
  const permalink = mediaById(mediaId)?.permalink;
  const chosen = comments.filter((c) => selected.has(c.id) && sendable(c));
  const button = prefs.buttonOn ? { title: prefs.buttonTitle, url: prefs.buttonUrl } : null;
  const messages = replyOnly
    ? { mode: 'reply', publicReplies: prefs.commentReplies }
    : { mode: 'dm', templates: prefs.templates, publicReplies: prefs.publicOn ? prefs.publicReplies : [], button };
  const hasMessage = (replyOnly ? prefs.commentReplies : prefs.templates).some((t) => t.trim());
  const verb = dryRun ? 'Simular' : replyOnly ? 'Responder' : 'Enviar';

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function exportLog() {
    setError('');
    try {
      const log = await api.log();
      const rows = Object.entries(log)
        .map(([commentId, e]) => [e.at, commentId, e.username, e.status, e.error, e.source, e.format, e.publicReply, e.publicError, e.mediaId])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      download(
        `envios-${new Date().toISOString().slice(0, 10)}.csv`,
        toCsv([['fecha', 'comment_id', 'usuario', 'estado', 'error', 'origen', 'formato', 'respuesta_publica', 'error_publica', 'media_id'], ...rows]),
      );
    } catch (e) {
      setError(e.message);
    }
  }

  // Respaldo del registro (para pasarlo de la Mac a Railway o guardarlo). Importar solo agrega lo que falta.
  async function backupLog() {
    try {
      download(`respaldo-registro-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await api.log(), null, 2), 'application/json');
    } catch (e) {
      setError(e.message);
    }
  }

  async function importLog(file) {
    if (!file) return;
    setError('');
    try {
      const { added, skipped } = await api.importLog(JSON.parse(await file.text()));
      setNotice(`Respaldo importado: ${added} agregados, ${skipped} ya estaban o no eran válidos.`);
      if (mediaId && view === 'reel') loadComments(mediaId);
    } catch (e) {
      setError(e instanceof SyntaxError ? 'El archivo no es un respaldo válido (JSON)' : e.message);
    }
  }

  const publicNote = prefs.publicOn ? ' y una respuesta pública debajo de cada comentario' : '';

  async function start(limit) {
    const items = (limit ? chosen.slice(0, limit) : chosen).map(({ id, username, timestamp }) => ({ id, username, timestamp }));
    if (!items.length) return;
    if (!dryRun && replyOnly && !window.confirm(`Se publicará una respuesta pública en ${items.length} comentario(s), visible para todos. No se manda ningún DM. ¿Continuar?`)) return;
    if (!dryRun && !replyOnly && !window.confirm(`Se enviará un DM real a ${items.length} persona(s)${publicNote}. Esto no se puede deshacer.\n\nSi a alguien ya le mandaste el enlace a mano, cancela y márcalo con «Ya se lo mandé».\n\n¿Continuar?`)) return;
    setError('');
    if (!configured) saveReel(mediaId, prefs); // al usarlo, el reel queda configurado
    try {
      const { id } = await api.startJob({ items, mediaId, ...messages, dryRun });
      clearInterval(timer.current);
      timer.current = setInterval(async () => {
        try {
          const j = await api.job(id);
          setJob(j);
          if (j.status !== 'running') {
            clearInterval(timer.current);
            if (!j.dryRun) loadComments(mediaId);
          }
        } catch (e) {
          clearInterval(timer.current);
          setError(e.message);
        }
      }, 1000);
    } catch (e) {
      setError(e.message);
    }
  }

  async function startAuto() {
    if (!dryRun && replyOnly && !window.confirm(`El automático responderá en público cada comentario nuevo que cumpla el filtro, cada ${prefs.intervalMin} min, hasta que lo detengas. No manda DMs. ¿Activar?`)) return;
    if (!dryRun && !replyOnly && !window.confirm(`El envío automático mandará DMs reales${publicNote} a cada comentario nuevo que cumpla el filtro, cada ${prefs.intervalMin} min, hasta que lo detengas. ¿Activar?`)) return;
    setError('');
    try {
      await saveReel(mediaId, prefs);
      await api.startAutomation({
        mediaId, keywords: prefs.keywords, includeMedia: prefs.includeMedia, intervalMin: prefs.intervalMin, ...messages, dryRun,
      });
      setAutos(asList(await api.automation()));
    } catch (e) {
      setError(e.message);
    }
  }

  const [stopping, setStopping] = useState(null); // mediaId que se está deteniendo, o 'all'
  async function stopAuto(id = mediaId) {
    setStopping(id || 'all');
    try {
      await api.stopAutomation(id);
      setAutos(asList(await api.automation()));
    } catch (e) {
      setError(e.message);
    } finally {
      setStopping(null);
    }
  }

  async function stopAll() {
    if (activeAutos.length > 1 && !window.confirm(`¿Detener los ${activeAutos.length} automáticos activos?`)) return;
    stopAuto('');
  }

  async function cancelJob() {
    try {
      await api.cancelJob(job.id);
    } catch (e) {
      setError(e.message);
    }
  }

  const running = job?.status === 'running';
  const auto = autos.find((a) => a.mediaId === mediaId) || null; // el del reel abierto
  const autoRunning = auto?.status === 'running';
  const activeAutos = autos.filter((a) => a.status === 'running');
  const liveAutos = activeAutos.filter((a) => !a.dryRun);
  const sample = chosen[0]?.username;
  const group = groupOf(screen);

  // Ir a otra pantalla. «Comentarios y DMs» desde el menú vuelve a la lista de reels si ya estabas ahí.
  function go(id, { pick = false } = {}) {
    if (id === 'dms' && screen === 'dms') setView('home');
    setScreen(id);
    if (window.location.hash !== hashFor(id)) window.history.pushState(null, '', hashFor(id));
    window.scrollTo(0, 0);
    if (pick) choosePost();
  }

  // Barra lateral abierta o achicada a íconos: se recuerda en este navegador.
  function setSidebarOpen(open) {
    setMini(!open);
    try { localStorage.setItem('nav-mini', open ? '0' : '1'); } catch {}
  }

  return (
    <SidebarProvider open={!mini} onOpenChange={setSidebarOpen}>
      <AppSidebar
        screen={screen} go={go}
        active={activeAutos.length} live={liveAutos.length} stopping={stopping} onStopAll={stopAll}
      />
      <SidebarInset>
      <div className="page">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-2">
        <div className="flex min-w-0 items-end gap-2">
          <SidebarTrigger className="mb-1 hidden text-muted-foreground md:inline-flex" aria-label={mini ? 'Mostrar el menú completo' : 'Achicar el menú'} />
          <div className="min-w-0">
            {group && <p className="text-sm text-muted-foreground">{group.label}</p>}
            <h1 className="m-0 font-serif text-[1.6rem] leading-tight font-medium md:text-[2rem]">{SCREENS[screen]}</h1>
            {screen === 'dms' && view === 'reel' && saveState && (
              <p className={`save ${saveState} m-0`}>{{ saving: 'guardando…', saved: 'configuración guardada', error: 'no se pudo guardar la configuración' }[saveState]}</p>
            )}
          </div>
        </div>
        {screen === 'dms' && <Button onClick={choosePost} disabled={running}>+ Configurar reel</Button>}
      </header>
      <SubNav screen={screen} go={go} />

      {status?.mock && <p className="banner">Modo simulación: no se llama a Meta ni se envía nada.</p>}
      {/* En el Inicio y en la lista de reels sobra: ahí ya está cada automático activo con su botón Detener. */}
      {liveAutos.length > 0 && screen !== 'inicio' && !(screen === 'dms' && view === 'home') && (
        <div className="banner banner-action live">
          <span>
            Envío automático ACTIVO (envía de verdad) en {liveAutos.length === 1
              ? `«${(mediaById(liveAutos[0].mediaId)?.caption || liveAutos[0].mediaId).slice(0, 40)}»`
              : `${liveAutos.length} reels`}.
          </span>
          <Button variant="destructive" onClick={stopAll} disabled={Boolean(stopping)}>
            {stopping === 'all' ? 'Deteniendo…' : liveAutos.length > 1 || activeAutos.length > 1 ? 'Detener todos' : 'Detener automático'}
          </Button>
        </div>
      )}
      {running && (
        <div className="banner banner-action">
          <span>Enviando {job.dryRun ? '(simulación)' : ''}: {job.done}/{job.total}.</span>
          <Button variant="outline" onClick={cancelJob} disabled={job.cancelRequested}>{job.cancelRequested ? 'Deteniendo…' : 'Detener envío'}</Button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {notice && (
        <div className="banner banner-action">
          <span>{notice}</span>
          <Button
            variant="link"
            onClick={() => setNotice('')}
            className="h-auto p-0 text-xs">Cerrar</Button>
        </div>
      )}

      {screen === 'inicio' && (booting
        ? <Spinner />
        : <Home me={me} autos={autos} mediaById={mediaById} schedule={schedule} stopping={stopping} onStopAll={stopAll} go={go} />)}
      {screen === 'historias' && <Stories part="replies" />}
      {screen === 'publicar' && <Publish me={me} part="new" />}
      {screen === 'programadas' && <Publish me={me} part="scheduled" />}
      {screen === 'resubir' && <Reposts part="repost" />}
      {screen === 'descargas' && <Downloads part="pages" />}
      {screen === 'cuenta' && <AccountMetrics />}
      {screen === 'publicaciones' && (
        <>
          <p className="muted">Lo que lograron tus resubidas y tus historias.</p>
          <Reposts part="metrics" />
          <Stories part="metrics" />
        </>
      )}
      {screen === 'comparar' && <Compare />}
      {screen === 'fans' && <Downloads part="fans" />}
      {screen === 'ajustes' && (
        <Settings me={me} status={status} onExport={exportLog} onBackup={backupLog} onImport={importLog} onLogout={onLogout} />
      )}

      {screen === 'dms' && (
      <>
      {picking && (
        <Drawer title="Elegir una publicación" onClose={() => setPicking(false)}>
          {mediaState === 'loading'
            ? <Spinner hint="tus publicaciones" />
            : <PostPicker media={media} reels={reels} autos={autos} disabled={running} onPick={openReel}
                onMore={mediaAfter ? loadMoreMedia : null} loadingMore={mediaState === 'more'} />}
        </Drawer>
      )}

      {view === 'home' && (
        <>
          {booting && <Spinner />}
          {!booting && !Object.keys(reels).length && !autos.length && (
            <Panel>
              <h2>Todavía no configuras ningún reel</h2>
              <p className="muted">Elige un reel, escribe el mensaje y FlashReply le manda un DM a cada persona que comenta.</p>
              <Button onClick={choosePost} disabled={running}>+ Configurar reel</Button>
            </Panel>
          )}
          <ReelsPanel
            ids={[...new Set([...activeAutos.map((a) => a.mediaId), ...Object.keys(reels), ...autos.map((a) => a.mediaId)])]}
            reels={reels}
            autos={autos}
            mediaById={mediaById}
            stopping={stopping}
            disabled={running}
            onOpen={openReel}
            onStop={stopAuto}
            onForget={forgetReel}
            onThumbError={loadMedia}
          />
        </>
      )}

      {view === 'reel' && (
      <>
      <div className="actions">
        <Button
          variant="link"
          onClick={() => setView('home')}
          className="h-auto p-0 text-xs">← Volver a tus reels</Button>
      </div>
      <div className={`layout ${mediaId && !loading ? 'split' : ''}`}>
      <div className="col">
      <Panel>
        <div className="section-head">
          <h2>1. Publicación</h2>
          <Button variant="outline" onClick={choosePost} disabled={running}>Cambiar publicación</Button>
        </div>
        {mediaById(mediaId) && <MediaCard key={mediaId} m={mediaById(mediaId)} />}
        {mediaId && !loading && !configured && (
          <div className="banner banner-action">
            <span>
              <strong>Reel sin configurar.</strong> Parte con la configuración de tu último reel: ajusta el filtro y el mensaje
              y se guarda solo, o guárdala así como está.
            </span>
            <Button
              variant="outline"
              onClick={() => { edited.current = true; saveReel(mediaId, prefs); }}>Guardar así</Button>
          </div>
        )}
        {mediaId && !loading && configured && (
          <p className="muted">✓ Este reel tiene su propia configuración; los cambios se guardan solos y solo afectan a este reel.</p>
        )}
        {loading && (
          <Spinner hint={`${mediaById(mediaId)?.comments_count ?? ''} comentarios${mediaById(mediaId)?.comments_count > 300 ? ', puede tardar unos segundos' : ''}`} />
        )}
      </Panel>

      {mediaId && !loading && (
          <Panel className="comments">
            <h2>2. Comentarios y filtro</h2>
            <div className="filters">
              <label>
                Palabras clave <span className="muted">(separadas por coma; vacío = todos)</span>
                <Input type="text" value={prefs.keywords} placeholder="link, info, quiero" onChange={(e) => setPref('keywords')(e.target.value)} />
              </label>
              <label className="check">
                <input type="checkbox" checked={prefs.includeMedia} onChange={(e) => setPref('includeMedia')(e.target.checked)} />
                Incluir GIF/sticker (comentarios sin texto)
              </label>
            </div>
            <div className="chips mono">
              <span className="chip">{stats.total} cargados</span>
              <span className="chip">{stats.eligible} {replyOnly ? 'sin responder' : 'enviables'}</span>
              <span className="chip strong">{stats.matching} pasan el filtro</span>
              {stats.expired > 0 && !replyOnly && <span className="chip">{stats.expired} con más de 7 días</span>}
              {stats.noText > 0 && <span className="chip">{stats.noText} sin texto ({stats.mediaOnly} GIF/sticker)</span>}
              {stats.manual > 0 && <span className="chip">{stats.manual} marcados a mano</span>}
            </div>
            {!replyOnly && (
              <p className="muted">
                ¿Le mandaste el enlace a alguien por fuera de la app? Márcalo con «Ya se lo mandé» para que no le llegue otro.
              </p>
            )}
            <div className="actions">
              <Button
                variant="outline"
                onClick={() => setSelected(new Set(comments.filter(sendable).map((c) => c.id)))}>Seleccionar {replyOnly ? 'sin responder' : 'enviables'}</Button>
              <Button variant="outline" onClick={() => setSelected(new Set())}>Quitar selección</Button>
              <Button
                variant="outline"
                onClick={() => loadComments(mediaId, reels, fallback, { fresh: true })}
                disabled={running || reloading}>{reloading ? 'Recargando…' : 'Recargar'}</Button>
            </div>
            <div className="table">
              {comments.map((c) => {
                const m = matches(c);
                const ok = isEligible(c) && m;
                return (
                  <label key={c.id} className={`row ${ok ? '' : 'disabled'}`}>
                    <input type="checkbox" disabled={!ok || running} checked={selected.has(c.id) && ok} onChange={() => toggle(c.id)} />
                    <span className="user">@{c.username || '?'}</span>
                    <span className="text">
                      {c.mediaOnly ? <span className="kind" title="Meta no envía el texto de los comentarios con GIF o sticker">GIF/sticker</span>
                        : c.noText ? <em>(sin texto)</em> : c.text}
                    </span>
                    <span className="date">
                      {permalink ? (
                        <a href={commentUrl(permalink, c.id)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                          {new Date(c.timestamp).toLocaleString()} ↗
                        </a>
                      ) : new Date(c.timestamp).toLocaleString()}
                    </span>
                    <span className="tag">{reason(c, m, prefs.mode)}</span>
                    <span className="row-action">
                      {replyOnly ? null : c.manual ? (
                        <Button
                          variant="link"
                          onClick={(e) => { e.preventDefault(); markManual(c, false); }}
                          disabled={running}
                          className="h-auto p-0 text-xs">Desmarcar</Button>
                      ) : isEligible(c) ? (
                        <Button
                          variant="link"
                          onClick={(e) => { e.preventDefault(); markManual(c, true); }}
                          disabled={running}
                          className="h-auto p-0 text-xs">Ya se lo mandé</Button>
                      ) : null}
                    </span>
                  </label>
                );
              })}
              {!comments.length && <p className="muted pad">Esta publicación no tiene comentarios todavía.</p>}
            </div>
          </Panel>
      )}
      </div>

      {mediaId && !loading && (
        <div className="col">
          <Panel>
            <h2>3. Qué hacer con cada comentario</h2>
            <div className="mode-pick">
              {[['dm', 'Mandar DM', 'Mensaje privado con el enlace y, si quieres, una respuesta pública.'],
                ['reply', 'Solo responder el comentario', 'Una respuesta pública debajo del comentario. Sin DM.']].map(([value, label, hint]) => (
                <label key={value} className={`check ${prefs.mode === value ? 'active' : ''}`}>
                  <input type="radio" name="mode" checked={prefs.mode === value} onChange={() => setMode(value)} disabled={running || autoRunning} />
                  <span><strong>{label}</strong> <span className="muted">· {hint}</span></span>
                </label>
              ))}
            </div>
          </Panel>

          {replyOnly ? (
          <Panel>
            <h2>4. Respuesta en el comentario</h2>
            <p className="muted">Si pones varias variantes, cada comentario recibe una al azar. Usa {'{username}'} para el nombre.</p>
            <Presets presets={REPLY_PRESETS} list={prefs.commentReplies} onPick={setPref('commentReplies')} disabled={running} />
            <Variants list={prefs.commentReplies} onChange={setPref('commentReplies')} disabled={running} maxLength={300} />
            <p className="muted">
              Queda visible para todos. No tiene el límite de 7 días de los DMs y cada comentario se responde una sola vez.
              Vista previa: <em>{fill(prefs.commentReplies[0] || '', sample)}</em>
            </p>
          </Panel>
          ) : (
          <>
          <Panel>
            <h2>4. Mensaje privado (DM)</h2>
            <p className="muted">Si pones varias variantes, a cada persona le llega una al azar. Usa {'{username}'} para el nombre.</p>
            <Variants list={prefs.templates} onChange={setPref('templates')} disabled={running} multiline maxLength={prefs.buttonOn ? 640 : 1000} />
            <label className="check">
              <input type="checkbox" checked={prefs.buttonOn} onChange={(e) => setPref('buttonOn')(e.target.checked)} disabled={running} />
              Enviar el enlace como botón (estilo ManyChat)
            </label>
            {prefs.buttonOn && (
              <div className="button-fields">
                <label>
                  Texto del botón <span className="muted">({prefs.buttonTitle.length}/20)</span>
                  <Input type="text" maxLength={20} value={prefs.buttonTitle} onChange={(e) => setPref('buttonTitle')(e.target.value)} disabled={running} />
                </label>
                <label>
                  Enlace
                  <Input type="text" value={prefs.buttonUrl} placeholder="https://" onChange={(e) => setPref('buttonUrl')(e.target.value)} disabled={running} />
                </label>
              </div>
            )}
            <div className="bubble">
              <div className="bubble-text">{fill(prefs.templates[0] || '', sample)}</div>
              {prefs.buttonOn && <div className="bubble-button">{prefs.buttonTitle || 'Botón'}</div>}
            </div>
            {prefs.buttonOn ? (
              <p className="muted">
                Meta no documenta botones en respuestas privadas: prueba primero con <strong>Enviar solo 1</strong> y míralo en el celular
                (en Instagram web los botones no se ven). Si Meta rechaza el botón, se manda como texto con el enlace al final.
              </p>
            ) : (
              <p className="muted">Meta permite un solo mensaje por comentario: el enlace tiene que ir aquí.</p>
            )}
          </Panel>

          <Panel>
            <h2>5. Respuesta pública en el comentario</h2>
            <label className="check">
              <input type="checkbox" checked={prefs.publicOn} onChange={(e) => setPref('publicOn')(e.target.checked)} disabled={running} />
              Responder también en público después de mandar el DM
            </label>
            {prefs.publicOn && (
              <>
                <p className="muted">Se guarda aparte de «Solo responder». Si pones varias variantes, cada comentario recibe una al azar.</p>
                <Presets presets={DM_PUBLIC_PRESETS} list={prefs.publicReplies} onPick={setPref('publicReplies')} disabled={running} />
                <Variants list={prefs.publicReplies} onChange={setPref('publicReplies')} disabled={running} maxLength={300} />
                <p className="muted">
                  Queda visible para todos. Solo se publica si el DM salió bien. Vista previa: <em>{fill(prefs.publicReplies[0] || '', sample)}</em>
                </p>
              </>
            )}
          </Panel>
          </>
          )}

          <Panel>
            <h2>{replyOnly ? 5 : 6}. {replyOnly ? 'Responder' : 'Enviar'}</h2>
            <label className={`check mode ${dryRun ? '' : 'live'}`}>
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} disabled={running} />
              {dryRun ? 'Modo prueba: simula el envío, no manda nada' : `Modo prueba desactivado: ${replyOnly ? 'las respuestas se publican' : 'los mensajes se envían'} de verdad`}
            </label>
            <div className="actions">
              <Button
                variant="outline"
                disabled={running || !chosen.length || !hasMessage}
                onClick={() => start(1)}>{verb} solo 1</Button>
              <Button variant={dryRun ? 'default' : 'destructive'} disabled={running || !chosen.length || !hasMessage} onClick={() => start()}>
                {verb} a {chosen.length}
              </Button>
              {running && <Button variant="outline" onClick={cancelJob}>Detener envío</Button>}
            </div>
          </Panel>

          <Panel id="auto">
            <h2>{replyOnly ? 6 : 7}. {replyOnly ? 'Respuesta automática' : 'Envío automático'} {autoRunning ? '· activo' : '· apagado'}</h2>
            <p className="muted">
              Revisa esta publicación cada cierto tiempo y responde solo a los comentarios <strong>nuevos</strong> (desde que lo activas) que pasen el filtro,
              {replyOnly ? ' con la respuesta pública de arriba (sin DM).' : ' con el mensaje y la respuesta pública de arriba.'} Respeta el Modo prueba. Cada reel tiene el suyo: puedes tener varios activos a la vez.
            </p>
            <div className="actions">
              <label className="check">
                Revisar cada
                <select value={prefs.intervalMin} onChange={(e) => setPref('intervalMin')(Number(e.target.value))} disabled={autoRunning}>
                  {[1, 2, 5, 10].map((n) => <option key={n} value={n}>{n} min</option>)}
                </select>
              </label>
              {autoRunning
                ? <Button variant={auto.dryRun ? 'outline' : 'destructive'} onClick={() => stopAuto(mediaId)} disabled={Boolean(stopping)}>{stopping === mediaId ? 'Deteniendo…' : 'Detener automático'}</Button>
                : <Button onClick={startAuto} disabled={!hasMessage}>{dryRun ? 'Activar en modo prueba' : 'Activar (envío real)'}</Button>}
            </div>
            {autoRunning && <p className="muted">Para cambiar el modo, el mensaje o el filtro, detenlo y vuelve a activarlo.</p>}
          </Panel>
        </div>
      )}
      </div>

      {mediaId && !loading && (
        <>
          {chosen.length > 0 && !running && (
            <div className="sendbar" role="region" aria-label="Enviar selección">
              <span>
                <strong>{chosen.length}</strong> seleccionados{replyOnly && ' · solo responder'} · {dryRun ? 'modo prueba' : <strong className="live-text">envío real</strong>}
              </span>
              <Button variant={dryRun ? 'default' : 'destructive'} disabled={!hasMessage} onClick={() => start()}>
                {verb} a {chosen.length}
              </Button>
            </div>
          )}
        </>
      )}

      {job && (
        <Panel>
          <div className="section-head">
            <h2>Progreso {job.dryRun && '(simulación)'}</h2>
            {running && <Button variant="outline" onClick={cancelJob} disabled={job.cancelRequested}>{job.cancelRequested ? 'Deteniendo…' : 'Detener envío'}</Button>}
          </div>
          <progress value={job.done} max={job.total} />
          <p>
            {job.done}/{job.total} · {job.dryRun ? 'simulados' : job.mode === 'reply' ? 'respondidos' : 'enviados'}: {job.sent}
            {job.publicReplies && job.mode !== 'reply' && !job.dryRun && <> · públicas: {job.publicSent}</>} · fallidos: {job.failed + job.publicFailed} · omitidos: {job.skipped} · estado: {job.status}
          </p>
          {job.error && <p className="error">{job.error}</p>}
          <Results results={job.results} />
        </Panel>
      )}

      {auto && (
        <Panel>
          <div className="section-head">
            <h2>Automático {auto.mode === 'reply' && '· solo responder '}{auto.dryRun && '(modo prueba)'}: {{ running: 'activo', stopped: 'detenido', error: 'detenido por error' }[auto.status]}</h2>
            {autoRunning && (
              <Button variant={auto.dryRun ? 'outline' : 'destructive'} onClick={() => stopAuto(mediaId)} disabled={Boolean(stopping)}>{stopping === mediaId ? 'Deteniendo…' : 'Detener automático'}</Button>
            )}
          </div>
          <p className="muted">
            Desde {time(auto.startedAt)} · {auto.checks} revisiones · última {time(auto.lastCheck)}
            {autoRunning && <> · próxima {time(auto.nextCheck)}</>}
            {auto.keywords?.length ? <> · palabras: {auto.keywords.join(', ')}</> : <> · sin palabras clave</>}
            {!auto.includeMedia && ' · sin GIF/sticker'}
          </p>
          <p>
            {auto.dryRun ? 'Simulados' : auto.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {auto.sent}
            {auto.publicReplies?.length > 0 && auto.mode !== 'reply' && !auto.dryRun && <> · públicas: {auto.publicSent}</>} · fallidos: {auto.failed + auto.publicFailed} · omitidos: {auto.skipped}
          </p>
          {auto.error && <p className="error">{auto.error}</p>}
          {auto.lastError && !auto.error && (
            auto.lastError.startsWith('Meta limitó')
              ? <p className="banner">{auto.lastError}</p>
              : <p className="error">Última revisión falló: {auto.lastError}. Se reintenta en la próxima.</p>
          )}
          <Results results={auto.recent} />
        </Panel>
      )}
      </>
      )}
      </>
      )}
      </div>
      {me && <StatusBar autos={autos} schedule={schedule} dryRun={dryRun} />}
      </SidebarInset>
      <BottomNav screen={screen} go={go} />
    </SidebarProvider>
  );
}
