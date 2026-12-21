import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Reposts from './Reposts.jsx';
import Downloads from './Downloads.jsx';
import Compare from './Compare.jsx';
import Stories from './Stories.jsx';
import Publish from './Publish.jsx';
import Home from './Home.jsx';
import Settings from './Settings.jsx';
import { AppSidebar, BottomNav, SubNav } from './Nav.jsx';
import { SidebarProvider, SidebarInset, SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { X, ArrowLeft, Plus, Info, AlertCircle, MoreHorizontal } from 'lucide-react';
import { SCREENS, groupOf, screenFromHash, hashFor } from './nav.js';
import { Spinner, StatusBar } from './Flash.jsx';
import { matchesKeywords } from '../../server/src/keywords.js';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useConfirm } from '@/components/confirm';
import { ErrorAlert, Notice } from '@/components/notice';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';

// Las métricas llevan los gráficos (recharts): se cargan aparte, al abrir esa pantalla.
const AccountMetrics = lazy(() => import('./AccountMetrics.jsx'));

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
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">Listas rápidas:</span>
      {presets.map(([name, p]) => (
        <Button key={name} size="sm" variant={same(p) ? 'secondary' : 'outline'} aria-pressed={same(p)} onClick={() => onPick(p)} disabled={disabled}>{name}</Button>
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
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Usuario</TableHead>
          <TableHead>Estado</TableHead>
          <TableHead>Detalle</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {results.slice(0, 50).map((r, i) => (
          <TableRow key={`${r.commentId}-${i}`}>
            <TableCell className="font-medium">@{r.username || '?'}</TableCell>
            <TableCell>
              <Badge variant={r.status === 'failed' ? 'destructive' : r.status === 'skipped' ? 'outline' : 'secondary'}>{STATUS[r.status] || r.status}</Badge>
            </TableCell>
            <TableCell className="whitespace-normal text-muted-foreground">
              {[r.format && r.format !== 'text' && FORMAT[r.format],
                r.publicReply && `respuesta pública ${r.publicReply === 'sent' ? 'publicada' : 'falló'}`,
                r.error].filter(Boolean).join(' · ')}
              {r.message && <div className="text-foreground">DM: {r.message}</div>}
              {r.reply && <div className="text-foreground">Pública: {r.reply}</div>}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const TYPES = { VIDEO: 'Reel', IMAGE: 'Foto', CAROUSEL_ALBUM: 'Carrusel' };

// Un servidor sin desplegar todavía devuelve un solo automático (o null) en vez de la lista.
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

// Selector de publicaciones en un panel lateral (abajo en el celular): portada, vista previa del reel al pasar el mouse y datos para reconocerlo.
function PostPicker({ media, reels, autos, disabled, onPick, onMore, loadingMore }) {
  const [q, setQ] = useState('');
  if (!media.length) return <p className="m-0 text-sm text-muted-foreground">No hay publicaciones.</p>;
  const needle = q.trim().toLowerCase();
  const list = needle ? media.filter((m) => (m.caption || '').toLowerCase().includes(needle)) : media;
  return (
    <div className="grid gap-4">
      <Input type="search" autoFocus placeholder="Buscar por texto de la publicación…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar publicación" />
      {!list.length && <p className="m-0 text-sm text-muted-foreground">Ninguna publicación contiene «{q}».</p>}
      <div className="grid grid-cols-2 gap-3">
        {list.map((m) => (
          <PostCard key={m.id} m={m} disabled={disabled} onPick={onPick}
            state={autos.some((a) => a.mediaId === m.id && a.status === 'running') ? 'running' : reels[m.id] ? 'configured' : ''} />
        ))}
      </div>
      {onMore && (
        <div className="grid gap-2">
          <Button variant="outline" onClick={onMore} disabled={loadingMore}>{loadingMore ? 'Cargando…' : 'Ver más publicaciones'}</Button>
          {needle && <p className="m-0 text-sm text-muted-foreground">La búsqueda solo revisa las publicaciones ya cargadas.</p>}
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
    <Card className="gap-0 overflow-hidden py-0">
      <button type="button" data-slot="post-open" className="relative block aspect-square w-full bg-muted text-left disabled:opacity-50" disabled={disabled} onClick={() => onPick(m.id)}
        onMouseEnter={() => video && setPreview(true)} onMouseLeave={() => setPreview(false)} title={m.caption || undefined} aria-label={`Elegir: ${(m.caption || 'sin texto').slice(0, 60)}`}>
        {preview
          ? <video className="size-full object-cover" src={m.media_url} poster={src || undefined} autoPlay muted loop playsInline />
          : src && !broken
            ? <img className="size-full object-cover" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
            : <span className="grid size-full place-items-center text-sm text-muted-foreground">{TYPES[m.media_type] || m.media_type}</span>}
        <span className="absolute top-2 left-2 flex gap-1">
          <Badge variant="secondary">{TYPES[m.media_type] || m.media_type}</Badge>
          {state && <Badge variant={state === 'running' ? 'destructive' : 'secondary'}>{state === 'running' ? 'Activo' : 'Configurado'}</Badge>}
        </span>
      </button>
      <div className="grid gap-1 p-3">
        <p className="m-0 line-clamp-2 text-sm">{m.caption || <span className="text-muted-foreground">(sin texto)</span>}</p>
        <p className="m-0 text-xs text-muted-foreground">{new Date(m.timestamp).toLocaleDateString()} · {m.comments_count ?? '?'} comentarios</p>
        {m.permalink && <a className="text-xs text-muted-foreground hover:underline" href={m.permalink} target="_blank" rel="noreferrer">Ver en Instagram</a>}
      </div>
    </Card>
  );
}

// Miniatura de la publicación: en reels es `thumbnail_url`; `media_url` de un video es el mp4, no sirve como imagen.
const thumbOf = (m) => m.thumbnail_url || (m.media_type !== 'VIDEO' ? m.media_url : null);

// Estado del automático de un reel, como etiqueta: roja si envía de verdad.
function AutoBadge({ a }) {
  if (a?.status === 'running') return a.dryRun ? <Badge variant="secondary">En prueba</Badge> : <Badge variant="destructive">Activo</Badge>;
  if (a?.status === 'error') return <Badge variant="destructive">Detenido por error</Badge>;
  return <Badge variant="outline">Apagado</Badge>;
}

// Miniatura; si Instagram ya venció el enlace, nada (el texto basta para reconocerlo).
function Thumb({ m, onError }) {
  const [broken, setBroken] = useState(''); // las miniaturas de Instagram vencen con el tiempo
  const src = m && thumbOf(m);
  if (!src || broken === src) return <div className="size-10 shrink-0 rounded-md bg-muted" />;
  return <img src={src} alt="" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded-md object-cover" onError={() => { setBroken(src); onError?.(); }} />;
}

// Pantalla de inicio: tabla con los reels con automático (primero los activos) y los configurados.
// Usa la ficha guardada de cada reel, así no hace falta pedirle el listado a Meta al entrar.
function ReelsTable({ ids, reels, autos, mediaById, stopping, disabled, onOpen, onStop, onForget, onThumbError }) {
  if (!ids.length) return null;
  const autoOf = (id) => autos.find((a) => a.mediaId === id);
  const running = (id) => autoOf(id)?.status === 'running';
  const sorted = [...ids.filter(running), ...ids.filter((id) => !running(id))];
  return (
    <Card id="reels" className="my-4">
      <CardHeader>
        <CardTitle>Tus reels</CardTitle>
        <CardDescription>Los que tienen configuración guardada o envío automático.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reel</TableHead>
              <TableHead>Automático</TableHead>
              <TableHead className="hidden md:table-cell">Enviados</TableHead>
              <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((id) => {
              const m = mediaById(id);
              const a = autoOf(id);
              const err = a?.status === 'error' ? a.error : a?.status === 'running' ? a.lastError : '';
              return (
                <TableRow key={id}>
                  <TableCell className="max-w-0 w-full">
                    <div className="flex items-center gap-3">
                      <Thumb m={m} onError={onThumbError} />
                      <div className="min-w-0">
                        <div className="truncate font-medium" title={m?.caption || undefined}>{m ? m.caption || '(sin texto)' : `Publicación ${id}`}</div>
                        {err
                          ? <div className="truncate text-xs text-destructive" title={err}>{err}</div>
                          : <div className="truncate text-xs text-muted-foreground">
                              {!reels[id] ? 'Sin configuración guardada' : a?.mode === 'reply' ? 'Solo responder' : 'DM'}
                              {a?.status === 'running' && a.nextCheck && ` · próxima revisión ${time(a.nextCheck)}`}
                            </div>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell><AutoBadge a={a} /></TableCell>
                  <TableCell className="hidden md:table-cell">{a ? `${a.sent}${a.failed ? ` (${a.failed} fallidos)` : ''}` : '—'}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      {a?.status === 'running' && (
                        <Button size="sm" variant={a.dryRun ? 'outline' : 'destructive'} onClick={() => onStop(id)} disabled={Boolean(stopping)}>
                          {stopping === id ? 'Deteniendo…' : 'Detener'}
                        </Button>
                      )}
                      {a?.status !== 'running' && reels[id] && (
                        <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => onForget(id)}>Olvidar</Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => onOpen(id)} disabled={disabled}>Abrir</Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

// Mientras cargan los comentarios.
function CommentsSkeleton({ hint }) {
  return (
    <Card className="mt-4" aria-busy="true">
      <CardHeader>
        <CardTitle>Cargando comentarios</CardTitle>
        <CardDescription>{hint}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full" />)}
      </CardContent>
    </Card>
  );
}

// Cabecera del reel abierto: texto, estado y enlaces.
function ReelHeader({ m, id, auto, configured, loading, disabled, onChange, onSaveAsIs }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="line-clamp-2">{m ? m.caption || '(sin texto)' : `Publicación ${id}`}</CardTitle>
        <CardDescription>
          {m && <>{TYPES[m.media_type] || m.media_type} · {new Date(m.timestamp).toLocaleDateString()} · {m.comments_count ?? '?'} comentarios</>}
        </CardDescription>
        <CardAction><AutoBadge a={auto} /></CardAction>
      </CardHeader>
      {!loading && !configured && (
        <CardContent>
          <Alert>
            <Info />
            <AlertTitle>Reel nuevo</AlertTitle>
            <AlertDescription>Parte con la configuración de tu último reel y se guarda sola al cambiar algo.</AlertDescription>
          </Alert>
        </CardContent>
      )}
      <CardFooter className="flex-wrap gap-2">
        {m?.permalink && (
          <Button variant="outline" size="sm" asChild><a href={m.permalink} target="_blank" rel="noreferrer">Ver en Instagram</a></Button>
        )}
        <Button variant="outline" size="sm" onClick={onChange} disabled={disabled}>Cambiar publicación</Button>
        {!loading && !configured && <Button variant="outline" size="sm" onClick={onSaveAsIs}>Guardar así</Button>}
      </CardFooter>
    </Card>
  );
}

// Interruptor con su etiqueta y una línea de ayuda.
function SwitchRow({ id, checked, onChange, disabled, label, hint }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

// Lo que va a recibir la primera persona elegida (o «usuario»), con la primera variante.
function MessagePreview({ replyOnly, prefs, sample }) {
  const block = (label, text) => (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <p className="m-0 whitespace-pre-wrap break-words rounded-md border p-3 text-sm">{text || <span className="text-muted-foreground">Vacío</span>}</p>
    </div>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vista previa</CardTitle>
        <CardDescription>Con el nombre de @{sample || 'usuario'}.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {replyOnly ? block('Respuesta pública', fill(prefs.commentReplies[0] || '', sample)) : (
          <>
            {block('DM', fill(prefs.templates[0] || '', sample))}
            {prefs.buttonOn && <Button variant="outline" size="sm" disabled>{prefs.buttonTitle || 'Botón'}</Button>}
            {prefs.publicOn && block('Respuesta pública', fill(prefs.publicReplies[0] || '', sample))}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Variants({ list, onChange, disabled, multiline, maxLength }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="grid gap-2">
      {list.map((t, i) => (
        <div key={i} className="flex items-start gap-2">
          {multiline
            ? <Textarea rows={3} maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} aria-label={`Variante ${i + 1}`} />
            : <Input type="text" maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} aria-label={`Variante ${i + 1}`} />}
          {list.length > 1 && (
            <Button variant="ghost" size="icon" aria-label="Quitar variante" title="Quitar variante"
              onClick={() => onChange(list.filter((_, j) => j !== i))} disabled={disabled}><X /></Button>
          )}
        </div>
      ))}
      {list.length < MAX_VARIANTS && (
        <div><Button variant="outline" size="sm" onClick={() => onChange([...list, ''])} disabled={disabled}><Plus />Agregar variante</Button></div>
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
  const isMobile = useIsMobile();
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
    // Si el reel ya tuvo automático, abre en Enviar, donde están los botones para activarlo o detenerlo.
    setStep(autos.some((a) => a.mediaId === id) ? 'enviar' : 'mensaje');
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
      <div data-slot="page" className="mx-auto w-full max-w-6xl px-4 pt-6 pb-36 md:px-8 md:pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-2">
        <div className="flex min-w-0 items-end gap-2">
          <SidebarTrigger className="mb-1 hidden text-muted-foreground md:inline-flex" aria-label={mini ? 'Mostrar el menú completo' : 'Achicar el menú'} />
          <div className="min-w-0">
            {group && <p className="text-sm text-muted-foreground">{group.label}</p>}
            <h1 className="m-0 text-2xl font-semibold tracking-tight">{SCREENS[screen]}</h1>
            {screen === 'dms' && view === 'reel' && saveState && (
              <p className={cn('m-0 text-xs text-muted-foreground', saveState === 'error' && 'text-destructive')}>{{ saving: 'Guardando…', saved: 'Configuración guardada', error: 'No se pudo guardar la configuración' }[saveState]}</p>
            )}
          </div>
        </div>
        {screen === 'dms' && <Button onClick={choosePost} disabled={running}><Plus />Configurar reel</Button>}
      </header>
      <SubNav screen={screen} go={go} />

      <div className="my-4 grid gap-3 empty:hidden">
      {status?.mock && <Notice title="Modo simulación">No se llama a Meta ni se envía nada.</Notice>}
      {/* En el Inicio y en la lista de reels sobra: ahí ya está cada automático activo con su botón Detener. */}
      {liveAutos.length > 0 && screen !== 'inicio' && !(screen === 'dms' && view === 'home') && (
        <Notice variant="destructive" title="Envío automático activo (envía de verdad)">
          <p className="m-0">En {liveAutos.length === 1
            ? `«${(mediaById(liveAutos[0].mediaId)?.caption || liveAutos[0].mediaId).slice(0, 40)}»`
            : `${liveAutos.length} reels`}.</p>
          <Button variant="destructive" size="sm" className="mt-2" onClick={stopAll} disabled={Boolean(stopping)}>
            {stopping === 'all' ? 'Deteniendo…' : liveAutos.length > 1 || activeAutos.length > 1 ? 'Detener todos' : 'Detener automático'}
          </Button>
        </Notice>
      )}
      {running && (
        <Notice title={`Enviando${job.dryRun ? ' (simulación)' : ''}: ${job.done}/${job.total}`}>
          <Button variant="outline" size="sm" className="mt-2" onClick={cancelJob} disabled={job.cancelRequested}>{job.cancelRequested ? 'Deteniendo…' : 'Detener envío'}</Button>
        </Notice>
      )}
      <ErrorAlert>{error}</ErrorAlert>
      {notice && (
        <Notice title={notice}>
          <Button variant="link" className="h-auto p-0" onClick={() => setNotice('')}>Cerrar</Button>
        </Notice>
      )}
      </div>

      {screen === 'inicio' && (booting
        ? <Spinner />
        : <Home me={me} autos={autos} mediaById={mediaById} schedule={schedule} stopping={stopping} onStopAll={stopAll} go={go} />)}
      {screen === 'historias' && <Stories part="replies" />}
      {screen === 'publicar' && <Publish me={me} part="new" />}
      {screen === 'programadas' && <Publish me={me} part="scheduled" />}
      {screen === 'resubir' && <Reposts part="repost" />}
      {screen === 'descargas' && <Downloads part="pages" />}
      {screen === 'cuenta' && <Suspense fallback={<Spinner />}><AccountMetrics /></Suspense>}
      {screen === 'publicaciones' && (
        <>
          <p className="mt-4 mb-0 text-sm text-muted-foreground">Lo que lograron tus resubidas y tus historias.</p>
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
        <Sheet open onOpenChange={(open) => !open && setPicking(false)}>
          <SheetContent side={isMobile ? 'bottom' : 'right'} className="max-h-[90svh] w-full overflow-y-auto sm:max-w-lg">
            <SheetHeader>
              <SheetTitle>Elegir una publicación</SheetTitle>
              <SheetDescription>El reel cuyos comentarios quieres responder.</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-4">
              {mediaState === 'loading'
                ? <Spinner hint="tus publicaciones" />
                : <PostPicker media={media} reels={reels} autos={autos} disabled={running} onPick={openReel}
                    onMore={mediaAfter ? loadMoreMedia : null} loadingMore={mediaState === 'more'} />}
            </div>
          </SheetContent>
        </Sheet>
      )}

      {view === 'home' && (
        <>
          {booting && (
            <Card className="my-4" aria-busy="true">
              <CardHeader><Skeleton className="h-5 w-32" /></CardHeader>
              <CardContent className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</CardContent>
            </Card>
          )}
          {!booting && !Object.keys(reels).length && !autos.length && (
            <Card className="my-4">
              <CardHeader>
                <CardTitle>Todavía no configuras ningún reel</CardTitle>
                <CardDescription>Elige un reel y escribe el mensaje. FlashReply le manda un DM a cada persona que comenta.</CardDescription>
              </CardHeader>
              <CardFooter><Button onClick={choosePost} disabled={running}>Configurar reel</Button></CardFooter>
            </Card>
          )}
          <ReelsTable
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
      <Button variant="ghost" size="sm" className="mb-2" onClick={() => setView('home')}><ArrowLeft />Tus reels</Button>
      <ReelHeader m={mediaById(mediaId)} id={mediaId} auto={auto} configured={configured} loading={loading} disabled={running}
        onChange={choosePost} onSaveAsIs={() => { edited.current = true; saveReel(mediaId, prefs); }} />
      {loading && (
        <CommentsSkeleton hint={`${mediaById(mediaId)?.comments_count ?? ''} comentarios${mediaById(mediaId)?.comments_count > 300 ? ', puede tardar unos segundos' : ''}`} />
      )}

      {mediaId && !loading && (
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <Tabs value={step} onValueChange={setStep} className="min-w-0">
          <TabsList>
            <TabsTrigger value="mensaje">Mensaje</TabsTrigger>
            <TabsTrigger value="comentarios">Comentarios ({chosen.length})</TabsTrigger>
            <TabsTrigger value="enviar">Enviar</TabsTrigger>
          </TabsList>

          <TabsContent value="mensaje" className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Qué hacer con cada comentario</CardTitle>
                {autoRunning && <CardDescription>Para cambiarlo, detén el automático.</CardDescription>}
              </CardHeader>
              <CardContent>
                <RadioGroup value={prefs.mode} onValueChange={setMode} disabled={running || autoRunning}>
                  <div className="flex items-center gap-3">
                    <RadioGroupItem id="mode-dm" value="dm" />
                    <Label htmlFor="mode-dm">Mandar DM con el enlace</Label>
                  </div>
                  <div className="flex items-center gap-3">
                    <RadioGroupItem id="mode-reply" value="reply" />
                    <Label htmlFor="mode-reply">Solo responder el comentario en público, sin DM</Label>
                  </div>
                </RadioGroup>
              </CardContent>
            </Card>

            {replyOnly ? (
              <Card>
                <CardHeader>
                  <CardTitle>Respuesta en el comentario</CardTitle>
                  <CardDescription>Cada comentario recibe una variante al azar. {'{username}'} pone el nombre. Queda visible para todos y cada comentario se responde una vez.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <Presets presets={REPLY_PRESETS} list={prefs.commentReplies} onPick={setPref('commentReplies')} disabled={running} />
                  <Variants list={prefs.commentReplies} onChange={setPref('commentReplies')} disabled={running} maxLength={300} />
                </CardContent>
              </Card>
            ) : (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>Mensaje privado (DM)</CardTitle>
                    <CardDescription>Cada persona recibe una variante al azar. {'{username}'} pone el nombre. Meta permite un solo mensaje por comentario: el enlace va aquí.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-6">
                    <Variants list={prefs.templates} onChange={setPref('templates')} disabled={running} multiline maxLength={prefs.buttonOn ? 640 : 1000} />
                    <SwitchRow id="button-on" checked={prefs.buttonOn} onChange={setPref('buttonOn')} disabled={running}
                      label="Mandar el enlace como botón" hint="Pruébalo primero con «Enviar solo 1» y míralo en el celular." />
                    {prefs.buttonOn && (
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="grid gap-2">
                          <Label htmlFor="button-title">Texto del botón ({prefs.buttonTitle.length}/20)</Label>
                          <Input id="button-title" type="text" maxLength={20} value={prefs.buttonTitle} onChange={(e) => setPref('buttonTitle')(e.target.value)} disabled={running} />
                        </div>
                        <div className="grid gap-2">
                          <Label htmlFor="button-url">Enlace</Label>
                          <Input id="button-url" type="text" value={prefs.buttonUrl} placeholder="https://" onChange={(e) => setPref('buttonUrl')(e.target.value)} disabled={running} />
                        </div>
                        <p className="m-0 text-sm text-muted-foreground sm:col-span-2">
                          Meta no documenta botones en DMs y en Instagram web no se ven. Si Meta rechaza el botón, se manda como texto con el enlace al final.
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="grid gap-6">
                    <SwitchRow id="public-on" checked={prefs.publicOn} onChange={setPref('publicOn')} disabled={running}
                      label="Responder también en público" hint="Solo si el DM salió bien. Queda visible para todos." />
                    {prefs.publicOn && (
                      <div className="grid gap-4">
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
              <Button onClick={() => setStep('comentarios')}>Siguiente</Button>
            </div>
          </TabsContent>

          <TabsContent value="comentarios" className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Comentarios</CardTitle>
                <CardDescription>
                  {stats.matching} pasan el filtro de {stats.total} cargados · {chosen.length} elegidos
                  {stats.expired > 0 && !replyOnly && ` · ${stats.expired} con más de 7 días`}
                  {stats.manual > 0 && ` · ${stats.manual} marcados a mano`}
                </CardDescription>
                <CardAction>
                  <Button variant="outline" size="sm" onClick={() => loadComments(mediaId, reels, fallback, { fresh: true })} disabled={running || reloading}>
                    {reloading ? 'Recargando…' : 'Recargar'}
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-4">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="grid gap-2">
                    <Label htmlFor="keywords">Palabras clave</Label>
                    <Input id="keywords" type="text" value={prefs.keywords} placeholder="link, info, quiero (vacío = todos)" onChange={(e) => setPref('keywords')(e.target.value)} />
                  </div>
                  <div className="flex h-9 items-center gap-2">
                    <Switch id="include-media" checked={prefs.includeMedia} onCheckedChange={setPref('includeMedia')} />
                    <Label htmlFor="include-media">Incluir GIF/sticker</Label>
                  </div>
                </div>
                {comments.length > 0 && stats.matching === 0 && (
                  <Alert>
                    <Info />
                    <AlertTitle>{stats.eligible === 0 ? 'No queda nadie' : 'Ningún comentario pasa el filtro'}</AlertTitle>
                    <AlertDescription>
                      {stats.eligible === 0
                        ? (replyOnly ? 'Todos los comentarios ya tienen respuesta.' : 'Todos ya recibieron o no se les puede enviar.')
                        : 'Prueba otras palabras clave o deja el filtro vacío.'}
                    </AlertDescription>
                  </Alert>
                )}
                {comments.length ? (
                  <div className="max-h-[60vh] overflow-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10">
                            <Checkbox aria-label="Elegir todos los que se pueden"
                              checked={chosen.length > 0 && chosen.length === stats.matching ? true : chosen.length > 0 ? 'indeterminate' : false}
                              disabled={running || !stats.matching}
                              onCheckedChange={(v) => setSelected(new Set(v ? comments.filter(sendable).map((c) => c.id) : []))} />
                          </TableHead>
                          <TableHead>Usuario</TableHead>
                          <TableHead>Comentario</TableHead>
                          <TableHead className="hidden md:table-cell">Fecha</TableHead>
                          {!replyOnly && <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {comments.map((c) => {
                          const m = matches(c);
                          const ok = isEligible(c) && m;
                          const why = reason(c, m, prefs.mode);
                          const on = selected.has(c.id) && ok;
                          return (
                            <TableRow key={c.id} data-state={on ? 'selected' : undefined} className={cn(!ok && 'text-muted-foreground')}>
                              <TableCell>
                                <Checkbox disabled={!ok || running} checked={on} onCheckedChange={() => toggle(c.id)} aria-label={`Elegir a @${c.username || '?'}`} />
                              </TableCell>
                              <TableCell className="font-medium">@{c.username || '?'}</TableCell>
                              <TableCell className="whitespace-normal md:min-w-48">
                                {c.mediaOnly ? 'GIF/sticker' : c.noText ? '(sin texto)' : c.text}
                                {why && <div className="text-xs text-muted-foreground">{why}</div>}
                              </TableCell>
                              <TableCell className="hidden md:table-cell">{new Date(c.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</TableCell>
                              {!replyOnly && (
                                <TableCell className="text-right">
                                  {(c.manual || isEligible(c)) && (
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="icon" className="size-8" disabled={running} aria-label={`Acciones para @${c.username || '?'}`}><MoreHorizontal /></Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end">
                                        <DropdownMenuItem onSelect={() => markManual(c, !c.manual)}>{c.manual ? 'Desmarcar' : 'Ya se lo mandé'}</DropdownMenuItem>
                                        {permalink && (
                                          <DropdownMenuItem asChild><a href={commentUrl(permalink, c.id)} target="_blank" rel="noreferrer">Ver en Instagram</a></DropdownMenuItem>
                                        )}
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  )}
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <Alert>
                    <Info />
                    <AlertTitle>Esta publicación no tiene comentarios todavía</AlertTitle>
                    <AlertDescription>Cuando alguien comente, toca Recargar.</AlertDescription>
                  </Alert>
                )}
                {!replyOnly && comments.length > 0 && (
                  <p className="m-0 text-sm text-muted-foreground">¿Le mandaste el enlace a alguien a mano? Márcalo con «Ya se lo mandé» en el menú de su fila para que no le llegue otro.</p>
                )}
              </CardContent>
            </Card>
            <div className="flex justify-between gap-2">
              <Button variant="outline" onClick={() => setStep('mensaje')}>Anterior</Button>
              <Button onClick={() => setStep('enviar')}>Siguiente</Button>
            </div>
          </TabsContent>

          <TabsContent value="enviar" className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>{replyOnly ? 'Responder ahora' : 'Enviar ahora'}</CardTitle>
                <CardDescription>
                  {chosen.length} {chosen.length === 1 ? 'comentario elegido' : 'comentarios elegidos'} · {replyOnly
                    ? 'respuesta pública'
                    : `DM${prefs.buttonOn ? ' con botón' : ''}${prefs.publicOn ? ' y respuesta pública' : ''}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6">
                {(!hasMessage || !chosen.length) && (
                  <Alert>
                    <Info />
                    <AlertTitle>{!hasMessage ? 'Falta escribir el mensaje' : 'No hay comentarios elegidos'}</AlertTitle>
                    <AlertDescription>
                      <Button variant="link" className="h-auto p-0" onClick={() => setStep(!hasMessage ? 'mensaje' : 'comentarios')}>
                        {!hasMessage ? 'Ir a Mensaje' : 'Ir a Comentarios'}
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
                <SwitchRow id="dry-run" checked={dryRun} onChange={setDryRun} disabled={running} label="Modo prueba"
                  hint={dryRun ? 'Simula el envío, no manda nada.' : `Apagado: ${replyOnly ? 'las respuestas se publican' : 'los mensajes se envían'} de verdad.`} />
              </CardContent>
              <CardFooter className="flex-wrap gap-2">
                <Button variant="outline" disabled={running || !chosen.length || !hasMessage} onClick={() => start(1)}>{verb} solo 1</Button>
                <Button variant={dryRun ? 'default' : 'destructive'} disabled={running || !chosen.length || !hasMessage} onClick={() => start()}>
                  {verb} a {chosen.length}
                </Button>
                {running && <Button variant="outline" onClick={cancelJob}>Detener envío</Button>}
              </CardFooter>
            </Card>

            <Card id="auto">
              <CardHeader>
                <CardTitle>{replyOnly ? 'Respuesta automática' : 'Envío automático'}</CardTitle>
                <CardDescription>
                  Revisa este reel cada cierto tiempo y {replyOnly ? 'responde' : 'le escribe'} solo a los comentarios nuevos que pasen el filtro. Respeta el Modo prueba. Cada reel tiene el suyo.
                </CardDescription>
                <CardAction><AutoBadge a={auto} /></CardAction>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2">
                  <Label htmlFor="interval">Revisar cada</Label>
                  <Select value={String(prefs.intervalMin)} onValueChange={(v) => setPref('intervalMin')(Number(v))} disabled={autoRunning}>
                    <SelectTrigger id="interval" className="w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[1, 2, 5, 10].map((n) => <SelectItem key={n} value={String(n)}>{n} min</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {autoRunning && <p className="m-0 text-sm text-muted-foreground">Para cambiar el modo, el mensaje o el filtro, detenlo y vuelve a activarlo.</p>}
                </div>
              </CardContent>
              <CardFooter>
                {autoRunning
                  ? <Button variant={auto.dryRun ? 'outline' : 'destructive'} onClick={() => stopAuto(mediaId)} disabled={Boolean(stopping)}>{stopping === mediaId ? 'Deteniendo…' : 'Detener automático'}</Button>
                  : <Button variant={dryRun ? 'default' : 'destructive'} onClick={startAuto} disabled={!hasMessage}>{dryRun ? 'Activar en modo prueba' : 'Activar (envío real)'}</Button>}
              </CardFooter>
            </Card>
            <div className="flex justify-start">
              <Button variant="outline" onClick={() => setStep('comentarios')}>Anterior</Button>
            </div>
          </TabsContent>
        </Tabs>

        <aside className="hidden lg:sticky lg:top-4 lg:block">
          <MessagePreview replyOnly={replyOnly} prefs={prefs} sample={sample} />
        </aside>
      </div>
      )}

      {job && (
        <Card className="my-4">
          <CardHeader>
            <CardTitle>Progreso {job.dryRun && '(simulación)'}</CardTitle>
            <CardDescription>
              {job.done}/{job.total} · {{ running: 'enviando', finished: 'terminado', cancelled: 'detenido', error: 'con error' }[job.status] || job.status}
              {' · '}{job.dryRun ? 'Simulados' : job.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {job.sent}
              {job.publicReplies && job.mode !== 'reply' && !job.dryRun && <> · públicas: {job.publicSent}</>} · fallidos: {job.failed + job.publicFailed} · omitidos: {job.skipped}
            </CardDescription>
            {running && (
              <CardAction>
                <Button variant="outline" size="sm" onClick={cancelJob} disabled={job.cancelRequested}>{job.cancelRequested ? 'Deteniendo…' : 'Detener envío'}</Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="grid gap-4">
            <Progress value={job.total ? (job.done / job.total) * 100 : 0} />
            {job.error && <Alert variant="destructive"><AlertCircle /><AlertTitle>{job.error}</AlertTitle></Alert>}
            <Results results={job.results} />
          </CardContent>
        </Card>
      )}

      {auto && (
        <Card className="my-4">
          <CardHeader>
            <CardTitle>Automático de este reel{auto.mode === 'reply' && ' · solo responder'}</CardTitle>
            <CardDescription>
              Desde {time(auto.startedAt)} · {auto.checks} revisiones · última {time(auto.lastCheck)}
              {autoRunning && <> · próxima {time(auto.nextCheck)}</>}
              {auto.keywords?.length ? <> · palabras: {auto.keywords.join(', ')}</> : <> · sin palabras clave</>}
              {!auto.includeMedia && ' · sin GIF/sticker'}
              {' · '}{auto.dryRun ? 'Simulados' : auto.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {auto.sent}
              {auto.publicReplies?.length > 0 && auto.mode !== 'reply' && !auto.dryRun && <> · públicas: {auto.publicSent}</>} · fallidos: {auto.failed + auto.publicFailed} · omitidos: {auto.skipped}
            </CardDescription>
            <CardAction><AutoBadge a={auto} /></CardAction>
          </CardHeader>
          <CardContent className="grid gap-4">
            {auto.error && <Alert variant="destructive"><AlertCircle /><AlertTitle>{auto.error}</AlertTitle></Alert>}
            {auto.lastError && !auto.error && (
              <Alert variant={auto.lastError.startsWith('Meta limitó') ? 'default' : 'destructive'}>
                <AlertCircle />
                <AlertTitle>{auto.lastError.startsWith('Meta limitó') ? auto.lastError : `Última revisión falló: ${auto.lastError}. Se reintenta en la próxima.`}</AlertTitle>
              </Alert>
            )}
            <Results results={auto.recent} />
          </CardContent>
          {/* El botón para volver a activarlo queda en el mismo lugar donde estaba «Detener», para no tener que buscarlo arriba. */}
          <CardFooter className="flex-wrap gap-2">
            {autoRunning
              ? <Button variant={auto.dryRun ? 'outline' : 'destructive'} onClick={() => stopAuto(mediaId)} disabled={Boolean(stopping)}>{stopping === mediaId ? 'Deteniendo…' : 'Detener automático'}</Button>
              : <Button variant={dryRun ? 'default' : 'destructive'} onClick={startAuto} disabled={!hasMessage}>{dryRun ? 'Activar de nuevo en modo prueba' : 'Activar de nuevo (envío real)'}</Button>}
            {!autoRunning && !hasMessage && <span className="text-sm text-muted-foreground">Falta escribir el mensaje en el paso Mensaje.</span>}
          </CardFooter>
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
