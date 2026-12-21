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
import { X, ArrowLeft, ArrowRight, ExternalLink, MessageCircle, RefreshCw } from 'lucide-react';
import { SCREENS, groupOf, screenFromHash, hashFor } from './nav.js';
import { Spinner, StatusBar } from './Flash.jsx';
import { matchesKeywords } from '../../server/src/keywords.js';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useConfirm } from '@/components/confirm';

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

// Estado del automático de un reel, como etiqueta: rojo si envía de verdad, gris en prueba.
function AutoBadge({ a }) {
  if (a?.status === 'running') {
    return a.dryRun
      ? <Badge variant="secondary">Automático en prueba</Badge>
      : <Badge variant="destructive">Automático activo</Badge>;
  }
  if (a?.status === 'error') return <Badge variant="outline" className="border-destructive/50 text-destructive">Detenido por error</Badge>;
  return <Badge variant="outline" className="text-muted-foreground">Automático apagado</Badge>;
}

// Miniatura cuadrada; si Instagram ya venció el enlace, un recuadro con el tipo de publicación.
function Thumb({ m, className, onError }) {
  const [broken, setBroken] = useState(''); // las miniaturas de Instagram vencen con el tiempo
  const src = m && thumbOf(m);
  if (src && broken !== src) {
    return <img src={src} alt="" referrerPolicy="no-referrer" className={cn('shrink-0 rounded-md object-cover', className)}
      onError={() => { setBroken(src); onError?.(); }} />;
  }
  return <span className={cn('grid shrink-0 place-items-center rounded-md bg-muted text-[0.65rem] text-muted-foreground', className)}>{m ? TYPES[m.media_type] || '' : ''}</span>;
}

// Pantalla de inicio: reels con automático (primero los activos) y los configurados, con acciones rápidas.
// Usa la ficha guardada de cada reel, así no hace falta pedirle el listado a Meta al entrar.
function ReelsPanel({ ids, reels, autos, mediaById, stopping, disabled, onOpen, onStop, onForget, onThumbError }) {
  if (!ids.length) return null;
  const isRunning = (id) => autos.some((a) => a.mediaId === id && a.status === 'running');
  const groups = [['Automáticos activos', ids.filter(isRunning)], ['Otros reels configurados', ids.filter((id) => !isRunning(id))]];
  return (
    <div id="reels" className="my-4 grid gap-5">
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <section data-slot="reel-group" key={title} className="grid gap-2">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">{title} · {list.length}</h2>
          <ul data-slot="reel-list" className="grid gap-2">
            {list.map((id) => (
              <ReelItem key={id} id={id} m={mediaById(id)} configured={Boolean(reels[id])} a={autos.find((x) => x.mediaId === id)}
                stopping={stopping} disabled={disabled} onOpen={onOpen} onStop={onStop} onForget={onForget} onThumbError={onThumbError} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ReelItem({ id, m, configured, a, stopping, disabled, onOpen, onStop, onForget, onThumbError }) {
  const err = a?.status === 'error' ? a.error : a?.status === 'running' ? a.lastError : '';
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-xs">
      <Thumb m={m} className="size-14" onError={onThumbError} />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <strong className="truncate text-sm font-medium" title={m?.caption || undefined}>
          {m ? (m.caption || '(sin texto)').slice(0, 90) : `Publicación ${id}`}
        </strong>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <AutoBadge a={a} />
          {a?.mode === 'reply' && <Badge variant="outline">Solo respuestas</Badge>}
          {a && <span>{a.dryRun ? 'Simulados' : a.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {a.sent}{a.failed ? ` · fallidos: ${a.failed}` : ''}</span>}
          {a?.status === 'running' && a.nextCheck && <span>· próxima {time(a.nextCheck)}</span>}
          {!configured && <span>· sin configuración guardada</span>}
        </div>
        {err && <span className="truncate text-xs text-destructive" title={err}>{err}</span>}
      </div>
      <div className="ml-auto flex items-center gap-2">
        {a?.status !== 'running' && configured && (
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onForget(id)}>Olvidar</Button>
        )}
        {a?.status === 'running' && (
          <Button size="sm" variant={a.dryRun ? 'outline' : 'destructive'} onClick={() => onStop(id)} disabled={Boolean(stopping)}>
            {stopping === id ? 'Deteniendo…' : 'Detener'}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => onOpen(id)} disabled={disabled}>Abrir</Button>
      </div>
    </li>
  );
}

// Mientras cargan los comentarios: la forma de la pantalla, en gris.
function CommentsSkeleton({ hint }) {
  return (
    <div className="mt-4 grid gap-3" aria-busy="true">
      <p className="m-0 text-sm text-muted-foreground">Cargando {hint}…</p>
      <Skeleton className="h-9 w-full max-w-md" />
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-start gap-3 rounded-lg border p-3">
          <Skeleton className="size-4" />
          <div className="grid flex-1 gap-2"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3.5 w-3/4" /></div>
        </div>
      ))}
    </div>
  );
}

// Cabecera del reel abierto: miniatura, texto, estado y enlaces.
function ReelHeader({ m, id, auto, configured, loading, disabled, onChange, onSaveAsIs }) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="flex gap-4 px-4">
        <Thumb m={m} className="size-20" />
        <div className="grid min-w-0 flex-1 content-start gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <AutoBadge a={auto} />
            {!loading && configured && <Badge variant="outline">Configuración propia</Badge>}
          </div>
          <p className="m-0 line-clamp-2 text-sm" title={m?.caption || undefined}>{m ? m.caption || <em>(sin texto)</em> : `Publicación ${id}`}</p>
          {m && (
            <p className="m-0 text-xs text-muted-foreground">
              {TYPES[m.media_type] || m.media_type} · {new Date(m.timestamp).toLocaleDateString()} · {m.comments_count ?? '?'} comentarios
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {m?.permalink && (
              <Button variant="outline" size="sm" asChild><a href={m.permalink} target="_blank" rel="noreferrer">Ver en Instagram <ExternalLink /></a></Button>
            )}
            <Button variant="ghost" size="sm" onClick={onChange} disabled={disabled}>Cambiar publicación</Button>
          </div>
        </div>
      </CardContent>
      {!loading && !configured && (
        <CardContent className="px-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
            <span><strong className="font-medium">Reel nuevo.</strong> Parte con la configuración de tu último reel y se guarda sola al cambiar algo.</span>
            <Button size="sm" variant="outline" onClick={onSaveAsIs}>Guardar así</Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// Interruptor con su etiqueta y una línea de ayuda.
function SwitchRow({ id, checked, onChange, disabled, label, hint }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="m-0 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

function PublicReply({ text }) {
  return (
    <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
      <span className="text-xs text-muted-foreground">Respuesta pública</span>
      <p className="m-0 mt-0.5 break-words">{text || <em className="text-muted-foreground">vacía</em>}</p>
    </div>
  );
}

// Lo que va a recibir la primera persona elegida (o «usuario»), con la primera variante.
function MessagePreview({ replyOnly, prefs, sample }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Vista previa</CardTitle>
        <CardDescription>{replyOnly ? 'Así se ve debajo del comentario.' : `Así le llega a @${sample || 'usuario'}.`}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4">
        {replyOnly ? <PublicReply text={fill(prefs.commentReplies[0] || '', sample)} /> : (
          <>
            <div className="bubble m-0 max-w-full">
              <div className="bubble-text">{fill(prefs.templates[0] || '', sample) || <em className="text-muted-foreground">Escribe el mensaje</em>}</div>
              {prefs.buttonOn && <div className="bubble-button">{prefs.buttonTitle || 'Botón'}</div>}
            </div>
            {prefs.publicOn && <PublicReply text={fill(prefs.publicReplies[0] || '', sample)} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// Aviso cuando a un paso le falta algo, con el botón para ir a resolverlo.
function Missing({ children, action, onAction }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm">
      <span className="text-muted-foreground">{children}</span>
      <Button size="sm" variant="outline" onClick={onAction}>{action}</Button>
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
  const [step, setStep] = useState('mensaje'); // pestaña del reel abierto: 'mensaje', 'comentarios' o 'enviar'
  const [confirm, confirmDialog] = useConfirm(); // pregunta antes de lo que no se puede deshacer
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
    if (!(await confirm({ title: '¿Olvidar este reel?', description: 'Se borra la configuración guardada de este reel. Los envíos ya hechos no se borran.', confirmLabel: 'Olvidar', destructive: true }))) return;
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
    setStep('mensaje');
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
    if (!dryRun && replyOnly && !(await confirm({
      title: `¿Responder ${items.length} comentario(s) en público?`,
      description: `Se publicará una respuesta pública en ${items.length} comentario(s), visible para todos. No se manda ningún DM.`,
      confirmLabel: `Responder a ${items.length}`, destructive: true,
    }))) return;
    if (!dryRun && !replyOnly && !(await confirm({
      title: `¿Enviar ${items.length} DM real(es)?`,
      description: `Se enviará un DM real a ${items.length} persona(s)${publicNote}. Esto no se puede deshacer.\n\nSi a alguien ya le mandaste el enlace a mano, cancela y márcalo con «Ya se lo mandé».`,
      confirmLabel: `Enviar a ${items.length}`, destructive: true,
    }))) return;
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
    if (!dryRun && replyOnly && !(await confirm({
      title: '¿Activar la respuesta automática real?',
      description: `El automático responderá en público cada comentario nuevo que cumpla el filtro, cada ${prefs.intervalMin} min, hasta que lo detengas. No manda DMs.`,
      confirmLabel: 'Activar', destructive: true,
    }))) return;
    if (!dryRun && !replyOnly && !(await confirm({
      title: '¿Activar el envío automático real?',
      description: `El envío automático mandará DMs reales${publicNote} a cada comentario nuevo que cumpla el filtro, cada ${prefs.intervalMin} min, hasta que lo detengas.`,
      confirmLabel: 'Activar', destructive: true,
    }))) return;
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
    if (activeAutos.length > 1 && !(await confirm({ title: `¿Detener los ${activeAutos.length} automáticos activos?`, description: 'Dejan de revisar comentarios nuevos hasta que los vuelvas a activar.', confirmLabel: 'Detener todos', destructive: true }))) return;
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
          {booting && (
            <div className="my-4 grid gap-2" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl border p-3">
                  <Skeleton className="size-14" />
                  <div className="grid flex-1 gap-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
                </div>
              ))}
            </div>
          )}
          {!booting && !Object.keys(reels).length && !autos.length && (
            <Card className="my-4 items-center gap-3 px-6 py-10 text-center">
              <MessageCircle className="size-8 text-muted-foreground" />
              <CardTitle>Todavía no configuras ningún reel</CardTitle>
              <CardDescription className="max-w-sm">Elige un reel y escribe el mensaje. FlashReply le manda un DM a cada persona que comenta.</CardDescription>
              <Button onClick={choosePost} disabled={running}>+ Configurar reel</Button>
            </Card>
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
      <Button variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground" onClick={() => setView('home')}><ArrowLeft />Tus reels</Button>
      <ReelHeader m={mediaById(mediaId)} id={mediaId} auto={auto} configured={configured} loading={loading} disabled={running}
        onChange={choosePost} onSaveAsIs={() => { edited.current = true; saveReel(mediaId, prefs); }} />
      {loading && (
        <CommentsSkeleton hint={`${mediaById(mediaId)?.comments_count ?? ''} comentarios${mediaById(mediaId)?.comments_count > 300 ? ', puede tardar unos segundos' : ''}`} />
      )}

      {mediaId && !loading && (
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <Tabs value={step} onValueChange={setStep} className="min-w-0 gap-4">
          <TabsList className="h-10 w-full">
            <TabsTrigger value="mensaje">1. Mensaje</TabsTrigger>
            <TabsTrigger value="comentarios">
              2. Comentarios <Badge variant="secondary" className="h-5 min-w-5 px-1.5 tabular-nums">{chosen.length}</Badge>
            </TabsTrigger>
            <TabsTrigger value="enviar">3. Enviar</TabsTrigger>
          </TabsList>

          <TabsContent value="mensaje" className="grid gap-4">
            <Card className="gap-4 py-5">
              <CardHeader className="px-5"><CardTitle>Qué hacer con cada comentario</CardTitle></CardHeader>
              <CardContent className="px-5">
                <RadioGroup value={prefs.mode} onValueChange={setMode} disabled={running || autoRunning} className="sm:grid-cols-2">
                  {[['dm', 'Mandar DM', 'Mensaje privado con el enlace.'],
                    ['reply', 'Solo responder', 'Respuesta pública, sin DM.']].map(([value, label, hint]) => (
                    <Label key={value} htmlFor={`mode-${value}`}
                      className="cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                      <RadioGroupItem id={`mode-${value}`} value={value} className="mt-0.5" />
                      <span className="grid gap-0.5"><span className="font-medium">{label}</span><span className="text-xs text-muted-foreground">{hint}</span></span>
                    </Label>
                  ))}
                </RadioGroup>
                {autoRunning && <p className="m-0 mt-2 text-xs text-muted-foreground">Para cambiarlo, detén el automático.</p>}
              </CardContent>
            </Card>

            {replyOnly ? (
              <Card className="gap-4 py-5">
                <CardHeader className="px-5">
                  <CardTitle>Respuesta en el comentario</CardTitle>
                  <CardDescription>Cada comentario recibe una variante al azar. {'{username}'} pone el nombre.</CardDescription>
                </CardHeader>
                <CardContent className="px-5">
                  <Presets presets={REPLY_PRESETS} list={prefs.commentReplies} onPick={setPref('commentReplies')} disabled={running} />
                  <Variants list={prefs.commentReplies} onChange={setPref('commentReplies')} disabled={running} maxLength={300} />
                  <p className="m-0 text-xs text-muted-foreground">Visible para todos. Sin el límite de 7 días; cada comentario se responde una vez.</p>
                </CardContent>
              </Card>
            ) : (
              <>
                <Card className="gap-4 py-5">
                  <CardHeader className="px-5">
                    <CardTitle>Mensaje privado (DM)</CardTitle>
                    <CardDescription>Cada persona recibe una variante al azar. {'{username}'} pone el nombre.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-4 px-5">
                    <div>
                      <Variants list={prefs.templates} onChange={setPref('templates')} disabled={running} multiline maxLength={prefs.buttonOn ? 640 : 1000} />
                      {!prefs.buttonOn && <p className="m-0 text-xs text-muted-foreground">Meta permite un solo mensaje por comentario: el enlace va aquí.</p>}
                    </div>
                    <Separator />
                    <SwitchRow id="button-on" checked={prefs.buttonOn} onChange={setPref('buttonOn')} disabled={running}
                      label="Mandar el enlace como botón" hint="Estilo ManyChat. Pruébalo primero con «Enviar solo 1» y míralo en el celular." />
                    {prefs.buttonOn && (
                      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
                        <div className="grid gap-1.5">
                          <Label htmlFor="button-title">Texto del botón <span className="font-normal text-muted-foreground">{prefs.buttonTitle.length}/20</span></Label>
                          <Input id="button-title" type="text" maxLength={20} value={prefs.buttonTitle} onChange={(e) => setPref('buttonTitle')(e.target.value)} disabled={running} />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="button-url">Enlace</Label>
                          <Input id="button-url" type="text" value={prefs.buttonUrl} placeholder="https://" onChange={(e) => setPref('buttonUrl')(e.target.value)} disabled={running} />
                        </div>
                        <p className="m-0 text-xs text-muted-foreground sm:col-span-2">
                          Meta no documenta botones en DMs y en Instagram web no se ven. Si Meta rechaza el botón, se manda como texto con el enlace al final.
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="gap-4 py-5">
                  <CardContent className="grid gap-4 px-5">
                    <SwitchRow id="public-on" checked={prefs.publicOn} onChange={setPref('publicOn')} disabled={running}
                      label="Responder también en público" hint="Solo si el DM salió bien. Queda visible para todos." />
                    {prefs.publicOn && (
                      <div>
                        <Presets presets={DM_PUBLIC_PRESETS} list={prefs.publicReplies} onPick={setPref('publicReplies')} disabled={running} />
                        <Variants list={prefs.publicReplies} onChange={setPref('publicReplies')} disabled={running} maxLength={300} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}

            <div className="lg:hidden"><MessagePreview replyOnly={replyOnly} prefs={prefs} sample={sample} /></div>
            <div className="flex justify-end">
              <Button onClick={() => setStep('comentarios')}>Siguiente: comentarios <ArrowRight /></Button>
            </div>
          </TabsContent>

          <TabsContent value="comentarios" className="grid gap-4">
            <Card className="gap-4 py-5">
              <CardHeader className="px-5">
                <CardTitle>Comentarios</CardTitle>
                <CardDescription>Se envía a los que marques y pasen el filtro.</CardDescription>
                <CardAction>
                  <Button variant="ghost" size="sm" onClick={() => loadComments(mediaId, reels, fallback, { fresh: true })} disabled={running || reloading}>
                    <RefreshCw className={cn(reloading && 'animate-spin')} />{reloading ? 'Recargando…' : 'Recargar'}
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-4 px-5">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="grid gap-1.5">
                    <Label htmlFor="keywords">Palabras clave <span className="font-normal text-muted-foreground">separadas por coma; vacío = todos</span></Label>
                    <Input id="keywords" type="text" value={prefs.keywords} placeholder="link, info, quiero" onChange={(e) => setPref('keywords')(e.target.value)} />
                  </div>
                  <div className="flex h-9 items-center gap-2">
                    <Switch id="include-media" checked={prefs.includeMedia} onCheckedChange={setPref('includeMedia')} />
                    <Label htmlFor="include-media" className="font-normal">Incluir GIF/sticker</Label>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge>{stats.matching} pasan el filtro</Badge>
                  <Badge variant="secondary">{stats.eligible} {replyOnly ? 'sin responder' : 'enviables'}</Badge>
                  <Badge variant="outline">{stats.total} cargados</Badge>
                  {stats.expired > 0 && !replyOnly && <Badge variant="outline">{stats.expired} con más de 7 días</Badge>}
                  {stats.noText > 0 && <Badge variant="outline">{stats.noText} sin texto ({stats.mediaOnly} GIF/sticker)</Badge>}
                  {stats.manual > 0 && <Badge variant="outline">{stats.manual} marcados a mano</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSelected(new Set(comments.filter(sendable).map((c) => c.id)))}>
                    Elegir {replyOnly ? 'sin responder' : 'enviables'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Quitar selección</Button>
                  <span className="ml-auto text-sm text-muted-foreground">{chosen.length} elegidos</span>
                </div>
                {!replyOnly && comments.length > 0 && (
                  <p className="m-0 text-xs text-muted-foreground">¿Le mandaste el enlace a alguien a mano? Márcalo con «Ya se lo mandé» y no le llega otro.</p>
                )}
                {comments.length > 0 && stats.matching === 0 && (
                  <p className="m-0 rounded-lg bg-muted px-3 py-2 text-sm">
                    {stats.eligible === 0
                      ? (replyOnly ? 'Todos los comentarios ya tienen respuesta.' : 'No queda nadie a quien enviarle: todos ya recibieron o no se pueden enviar.')
                      : 'Ningún comentario pasa el filtro. Prueba otras palabras clave o deja el filtro vacío.'}
                  </p>
                )}
                {comments.length ? (
                  <ul data-slot="comment-list" className="max-h-[60vh] divide-y overflow-y-auto rounded-lg border">
                    {comments.map((c) => {
                      const m = matches(c);
                      const ok = isEligible(c) && m;
                      const why = reason(c, m, prefs.mode);
                      return (
                        <li key={c.id}>
                          <label className={cn('flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-muted/50', !ok && 'cursor-default opacity-55')}>
                            <Checkbox className="mt-0.5" disabled={!ok || running} checked={selected.has(c.id) && ok} onCheckedChange={() => toggle(c.id)}
                              aria-label={`Elegir a @${c.username || '?'}`} />
                            <span className="grid min-w-0 flex-1 gap-0.5">
                              <span className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-medium">@{c.username || '?'}</span>
                                <span className="text-xs text-muted-foreground">
                                  {permalink ? (
                                    <a href={commentUrl(permalink, c.id)} target="_blank" rel="noreferrer" className="hover:underline" onClick={(e) => e.stopPropagation()}>
                                      {new Date(c.timestamp).toLocaleString()} ↗
                                    </a>
                                  ) : new Date(c.timestamp).toLocaleString()}
                                </span>
                              </span>
                              <span className="break-words">
                                {c.mediaOnly ? <Badge variant="outline" title="Meta no envía el texto de los comentarios con GIF o sticker">GIF/sticker</Badge>
                                  : c.noText ? <em className="text-muted-foreground">(sin texto)</em> : c.text}
                              </span>
                              {why && <span className="text-xs text-muted-foreground">{why}</span>}
                            </span>
                            {!replyOnly && (c.manual || isEligible(c)) && (
                              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs" disabled={running}
                                onClick={(e) => { e.preventDefault(); markManual(c, !c.manual); }}>
                                {c.manual ? 'Desmarcar' : 'Ya se lo mandé'}
                              </Button>
                            )}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="grid justify-items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center">
                    <MessageCircle className="size-6 text-muted-foreground" />
                    <p className="m-0 text-sm">Esta publicación no tiene comentarios todavía.</p>
                    <p className="m-0 text-xs text-muted-foreground">Cuando alguien comente, toca Recargar.</p>
                  </div>
                )}
              </CardContent>
            </Card>
            <div className="flex justify-between gap-2">
              <Button variant="ghost" onClick={() => setStep('mensaje')}><ArrowLeft />Mensaje</Button>
              <Button onClick={() => setStep('enviar')}>Siguiente: enviar <ArrowRight /></Button>
            </div>
          </TabsContent>

          <TabsContent value="enviar" className="grid gap-4">
            <Card className="gap-4 py-5">
              <CardHeader className="px-5">
                <CardTitle>{replyOnly ? 'Responder ahora' : 'Enviar ahora'}</CardTitle>
                <CardDescription>
                  {chosen.length} {chosen.length === 1 ? 'comentario elegido' : 'comentarios elegidos'} · {replyOnly
                    ? 'respuesta pública'
                    : `DM${prefs.buttonOn ? ' con botón' : ''}${prefs.publicOn ? ' y respuesta pública' : ''}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 px-5">
                {!hasMessage && <Missing action="Ir al paso 1" onAction={() => setStep('mensaje')}>Falta escribir el mensaje.</Missing>}
                {!chosen.length && <Missing action="Ir al paso 2" onAction={() => setStep('comentarios')}>No hay comentarios elegidos.</Missing>}
                <div className={cn('rounded-lg border p-3', !dryRun && 'border-destructive/50 bg-destructive/5')}>
                  <SwitchRow id="dry-run" checked={dryRun} onChange={setDryRun} disabled={running} label="Modo prueba"
                    hint={dryRun ? 'Simula el envío, no manda nada.' : `Apagado: ${replyOnly ? 'las respuestas se publican' : 'los mensajes se envían'} de verdad.`} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={running || !chosen.length || !hasMessage} onClick={() => start(1)}>{verb} solo 1</Button>
                  <Button variant={dryRun ? 'default' : 'destructive'} disabled={running || !chosen.length || !hasMessage} onClick={() => start()}>
                    {verb} a {chosen.length}
                  </Button>
                  {running && <Button variant="outline" onClick={cancelJob}>Detener envío</Button>}
                </div>
              </CardContent>
            </Card>

            <Card id="auto" className="gap-4 py-5">
              <CardHeader className="px-5">
                <CardTitle>{replyOnly ? 'Respuesta automática' : 'Envío automático'}</CardTitle>
                <CardDescription>
                  Revisa este reel cada cierto tiempo y {replyOnly ? 'responde' : 'le escribe'} solo a los comentarios nuevos que pasen el filtro. Respeta el Modo prueba.
                </CardDescription>
                <CardAction><AutoBadge a={auto} /></CardAction>
              </CardHeader>
              <CardContent className="grid gap-3 px-5">
                <div className="flex flex-wrap items-center gap-3">
                  <Label htmlFor="interval" className="font-normal">Revisar cada</Label>
                  <Select value={String(prefs.intervalMin)} onValueChange={(v) => setPref('intervalMin')(Number(v))} disabled={autoRunning}>
                    <SelectTrigger id="interval" className="w-28"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[1, 2, 5, 10].map((n) => <SelectItem key={n} value={String(n)}>{n} min</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {autoRunning
                    ? <Button variant={auto.dryRun ? 'outline' : 'destructive'} onClick={() => stopAuto(mediaId)} disabled={Boolean(stopping)}>{stopping === mediaId ? 'Deteniendo…' : 'Detener automático'}</Button>
                    : <Button variant={dryRun ? 'default' : 'destructive'} onClick={startAuto} disabled={!hasMessage}>{dryRun ? 'Activar en modo prueba' : 'Activar (envío real)'}</Button>}
                </div>
                {autoRunning && <p className="m-0 text-xs text-muted-foreground">Para cambiar el modo, el mensaje o el filtro, detenlo y vuelve a activarlo.</p>}
                <p className="m-0 text-xs text-muted-foreground">Cada reel tiene el suyo: puedes tener varios activos a la vez.</p>
              </CardContent>
            </Card>
            <div className="flex justify-start">
              <Button variant="ghost" onClick={() => setStep('comentarios')}><ArrowLeft />Comentarios</Button>
            </div>
          </TabsContent>
        </Tabs>

        <aside className="hidden lg:sticky lg:top-4 lg:block">
          <MessagePreview replyOnly={replyOnly} prefs={prefs} sample={sample} />
        </aside>
      </div>
      )}

      {mediaId && !loading && chosen.length > 0 && !running && step !== 'enviar' && (
        <div className="sendbar" role="region" aria-label="Enviar selección">
          <span>
            <strong>{chosen.length}</strong> seleccionados{replyOnly && ' · solo responder'} · {dryRun ? 'modo prueba' : <strong className="live-text">envío real</strong>}
          </span>
          <Button variant={dryRun ? 'default' : 'destructive'} disabled={!hasMessage} onClick={() => start()}>
            {verb} a {chosen.length}
          </Button>
        </div>
      )}

      {job && (
        <Card className="my-4 gap-3 py-5">
          <CardHeader className="px-5">
            <CardTitle>Progreso {job.dryRun && '(simulación)'}</CardTitle>
            <CardDescription>{job.done}/{job.total} · {{ running: 'enviando', finished: 'terminado', cancelled: 'detenido', error: 'con error' }[job.status] || job.status}</CardDescription>
            {running && (
              <CardAction>
                <Button variant="outline" size="sm" onClick={cancelJob} disabled={job.cancelRequested}>{job.cancelRequested ? 'Deteniendo…' : 'Detener envío'}</Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="grid gap-3 px-5">
            <Progress value={job.total ? (job.done / job.total) * 100 : 0} />
            <p className="m-0 text-sm">
              {job.dryRun ? 'Simulados' : job.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {job.sent}
              {job.publicReplies && job.mode !== 'reply' && !job.dryRun && <> · públicas: {job.publicSent}</>} · fallidos: {job.failed + job.publicFailed} · omitidos: {job.skipped}
            </p>
            {job.error && <p className="error m-0">{job.error}</p>}
            <Results results={job.results} />
          </CardContent>
        </Card>
      )}

      {auto && (
        <Card className="my-4 gap-3 py-5">
          <CardHeader className="px-5">
            <CardTitle>Automático de este reel{auto.mode === 'reply' && ' · solo responder'}</CardTitle>
            <CardDescription>
              Desde {time(auto.startedAt)} · {auto.checks} revisiones · última {time(auto.lastCheck)}
              {autoRunning && <> · próxima {time(auto.nextCheck)}</>}
              {auto.keywords?.length ? <> · palabras: {auto.keywords.join(', ')}</> : <> · sin palabras clave</>}
              {!auto.includeMedia && ' · sin GIF/sticker'}
            </CardDescription>
            <CardAction><AutoBadge a={auto} /></CardAction>
          </CardHeader>
          <CardContent className="grid gap-3 px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 text-sm">
                {auto.dryRun ? 'Simulados' : auto.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {auto.sent}
                {auto.publicReplies?.length > 0 && auto.mode !== 'reply' && !auto.dryRun && <> · públicas: {auto.publicSent}</>} · fallidos: {auto.failed + auto.publicFailed} · omitidos: {auto.skipped}
              </p>
              {autoRunning && (
                <Button size="sm" variant={auto.dryRun ? 'outline' : 'destructive'} onClick={() => stopAuto(mediaId)} disabled={Boolean(stopping)}>{stopping === mediaId ? 'Deteniendo…' : 'Detener automático'}</Button>
              )}
            </div>
            {auto.error && <p className="error m-0">{auto.error}</p>}
            {auto.lastError && !auto.error && (
              auto.lastError.startsWith('Meta limitó')
                ? <p className="banner m-0">{auto.lastError}</p>
                : <p className="error m-0">Última revisión falló: {auto.lastError}. Se reintenta en la próxima.</p>
            )}
            <Results results={auto.recent} />
          </CardContent>
        </Card>
      )}
      </>
      )}
      </>
      )}
      </div>
      {me && <StatusBar autos={autos} schedule={schedule} dryRun={dryRun} />}
      </SidebarInset>
      <BottomNav screen={screen} go={go} />
      {confirmDialog}
    </SidebarProvider>
  );
}
