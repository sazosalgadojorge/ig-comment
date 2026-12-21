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
import { ActionsMenu, FlowStep } from '@/components/workspace';
import { MessagePreview } from '@/components/MessagePreview';
import { X, ArrowLeft, Plus, Info, AlertCircle, Zap, Send, Clock3, ExternalLink, MessageCircle, MessagesSquare, Clapperboard, ChevronDown, Trash2, Square, Check, FlaskConical } from 'lucide-react';
import { SCREENS, screenFromHash, hashFor } from './nav.js';
import { Spinner, StatusBar } from './Flash.jsx';
import { audience, draftMessages, testedRule } from './reelDelivery.js';
import { matchesKeywords } from '../../server/src/keywords.js';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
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
      <span className="text-xs text-muted-foreground">Plantillas</span>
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
            auto={autos.find((a) => a.mediaId === m.id && a.status === 'running')} configured={Boolean(reels[m.id])} />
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

function PostCard({ m, auto, configured, disabled, onPick }) {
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
          {auto ? <AutoBadge a={auto} /> : configured && <Badge variant="secondary">Configurado</Badge>}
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

function AutoBadge({ a }) {
  if (a?.status === 'error') return <Badge variant="destructive">Error</Badge>;
  if (a?.status !== 'running') return <span className="text-xs text-muted-foreground">Inactivo</span>;
  return (
    <Badge variant="secondary" className="gap-1.5">
      <span className={cn('size-1.5 rounded-full', a.dryRun ? 'bg-muted-foreground' : 'bg-emerald-500')} />
      {a.dryRun ? 'En prueba' : 'Activo'}
    </Badge>
  );
}

// Miniatura; si Instagram ya venció el enlace, nada (el texto basta para reconocerlo).
function Thumb({ m, onError }) {
  const [broken, setBroken] = useState(''); // las miniaturas de Instagram vencen con el tiempo
  const src = m && thumbOf(m);
  if (!src || broken === src) return <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><Clapperboard className="size-4" /></div>;
  return <img src={src} alt="" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded-md object-cover" onError={() => { setBroken(src); onError?.(); }} />;
}

// Pantalla de inicio: tabla con los reels con automático (primero los activos) y los configurados.
// Usa la ficha guardada de cada reel, así no hace falta pedirle el listado a Meta al entrar.
function ReelsTable({ ids, reels, autos, mediaById, stopping, disabled, onConfigure, onOpen, onStop, onStopAll, onForget, onThumbError }) {
  if (!ids.length) return null;
  const autoOf = (id) => autos.find((a) => a.mediaId === id);
  const running = (id) => autoOf(id)?.status === 'running';
  const active = ids.filter(running);
  const sorted = [...active, ...ids.filter((id) => !running(id))];
  return (
    <section id="reels" aria-labelledby="reels-title" className="@container/reels my-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="reels-title" className="flex items-center gap-2 font-semibold">
          Tus reels
          <Badge variant="secondary" className="min-w-6 tabular-nums">{ids.length}</Badge>
        </h2>
        <div className="flex items-center gap-2">
          {active.length > 1 && (
            <ActionsMenu label="Acciones de todos los reels" disabled={Boolean(stopping)}>
              <DropdownMenuItem onSelect={onStopAll}><Square />Detener todos</DropdownMenuItem>
            </ActionsMenu>
          )}
          <Button size="sm" onClick={onConfigure} disabled={disabled}><Plus />Configurar reel</Button>
        </div>
      </div>
      <Table aria-labelledby="reels-title" className="max-sm:block sm:table-fixed">
        <TableHeader className="max-sm:sr-only">
          <TableRow>
            <TableHead>
              <span className="flex items-center gap-2"><Clapperboard aria-hidden="true" />Publicación</span>
            </TableHead>
            <TableHead className="w-28 @3xl/reels:w-[16%]">
              <span className="flex items-center gap-2"><Zap aria-hidden="true" />Automático</span>
            </TableHead>
            <TableHead className="hidden w-[20%] @3xl/reels:table-cell">
              <span className="flex items-center gap-2"><Clock3 aria-hidden="true" />Próxima revisión</span>
            </TableHead>
            <TableHead className="hidden w-32 @2xl/reels:table-cell @3xl/reels:w-[16%]">
              <span className="flex items-center justify-end gap-2"><MessagesSquare aria-hidden="true" />Respuestas</span>
            </TableHead>
            <TableHead className="w-28 text-right @3xl/reels:w-32">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="max-sm:block">
          {sorted.map((id) => {
            const m = mediaById(id);
            const a = autoOf(id);
            const title = m ? m.caption || '(sin texto)' : `Publicación ${id}`;
            const next = running(id) && a.nextCheck ? time(a.nextCheck) : '';
            const err = a?.status === 'error' ? a.error : a?.status === 'running' ? a.lastError : '';
            return (
              <TableRow key={id} className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:py-2">
                <TableCell className="min-w-0 max-sm:col-span-2 max-sm:px-0">
                  <button type="button" className="group flex w-full min-w-0 items-center gap-3 rounded-md text-left disabled:opacity-60" disabled={disabled} onClick={() => onOpen(id)}>
                    <Thumb m={m} onError={onThumbError} />
                    <div className="min-w-0">
                      <div className="truncate font-medium group-hover:underline" title={title}>{title}</div>
                      {err
                        ? <div className="truncate text-xs text-destructive" title={err}>{err}</div>
                        : <div className="truncate text-xs text-muted-foreground">
                            {!reels[id] ? 'Sin configuración guardada' : (running(id) ? a.mode : reels[id].mode) === 'reply' ? 'Respuesta pública' : 'DM'}
                            {next && <span className="@3xl/reels:hidden"> · {next}</span>}
                          </div>}
                    </div>
                  </button>
                </TableCell>
                <TableCell className="max-sm:px-0"><AutoBadge a={a} /></TableCell>
                <TableCell className="hidden text-muted-foreground tabular-nums @3xl/reels:table-cell">{next || '—'}</TableCell>
                <TableCell className="hidden text-right whitespace-normal tabular-nums @2xl/reels:table-cell">
                  {a ? `${a.sent}${a.dryRun ? ' en prueba' : ''}${a.failed ? ` (${a.failed} fallidos)` : ''}` : '—'}
                </TableCell>
                <TableCell className="text-right max-sm:px-0">
                  <div className="flex items-center justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => onOpen(id)} disabled={disabled}>Abrir</Button>
                    {(running(id) || reels[id] || m?.permalink) && (
                      <ActionsMenu label={`Acciones de ${title}`}>
                        {m?.permalink && <DropdownMenuItem asChild><a href={m.permalink} target="_blank" rel="noreferrer"><ExternalLink />Ver en Instagram</a></DropdownMenuItem>}
                        {running(id) ? (
                          <DropdownMenuItem onSelect={() => onStop(id)} disabled={Boolean(stopping)}><Square />Detener automático</DropdownMenuItem>
                        ) : reels[id] && (
                          <DropdownMenuItem variant="destructive" onSelect={() => onForget(id)}><Trash2 />Olvidar configuración</DropdownMenuItem>
                        )}
                      </ActionsMenu>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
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

function ReelHeader({ m, id, configured, disabled, onBack, onChange, onSaveAsIs }) {
  return (
    <div className="mt-5 mb-3 flex flex-wrap items-center gap-2">
      <Button variant="ghost" size="icon" aria-label="Volver a tus reels" onClick={onBack}><ArrowLeft /></Button>
      <span className="hidden sm:block"><Thumb m={m} /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold" title={m?.caption}>{m ? m.caption || '(sin texto)' : `Publicación ${id}`}</p>
        <p className="text-xs text-muted-foreground">
          {m && <>{TYPES[m.media_type] || m.media_type} · {new Date(m.timestamp).toLocaleDateString()} · </>}
          {m?.permalink ? <a href={m.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">Ver en Instagram <ExternalLink className="size-3" /></a> : 'Instagram'}
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={onChange} disabled={disabled}>Cambiar<span className="hidden sm:inline">publicación</span></Button>
      {!configured && (
        <div className="flex w-full flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          Se guarda al editar.
          <Button variant="link" size="sm" onClick={onSaveAsIs} className="h-auto p-0" disabled={disabled}>Guardar así</Button>
        </div>
      )}
    </div>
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

function AutomationActivity({ auto, stopping, starting, runningJob, onStop, onPromote }) {
  const active = auto.status === 'running';
  const values = [
    [auto.dryRun ? 'Simulados' : auto.mode === 'reply' ? 'Respondidos' : 'DM enviados', auto.sent],
    ...(auto.publicReplies?.length && auto.mode !== 'reply' && !auto.dryRun ? [['Respuestas públicas', auto.publicSent]] : []),
    ['Fallidos', auto.failed + (auto.publicFailed || 0)],
    ['Omitidos', auto.skipped],
  ];
  return (
    <Card className="page-section min-w-0 gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{active ? 'Respuesta automática' : 'Última actividad'}</CardTitle>
          <AutoBadge a={auto} />
        </div>
        <CardDescription className="[overflow-wrap:anywhere]">
          {audience(auto)} · cada {auto.intervalMs / 60000} min
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {active && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onStop} disabled={stopping || starting}>
              {stopping ? 'Deteniendo…' : 'Detener automático'}
            </Button>
            {auto.dryRun && <Button disabled={stopping || starting || runningJob} onClick={onPromote}>Pasar a envío real</Button>}
          </div>
        )}
        {active && <p className="text-sm text-muted-foreground">
          {auto.dryRun ? 'Esta prueba no envía nada. ' : 'Se envían respuestas reales. '}
          Detén el automático para editarlo.
        </p>}
        <dl className="flex flex-wrap gap-x-8 gap-y-2 border-y py-3">
          {values.map(([label, count]) => (
            <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-xl font-semibold tabular-nums">{count}</dd></div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          Desde {time(auto.startedAt)} · {auto.checks} {auto.checks === 1 ? 'revisión' : 'revisiones'}
          {auto.lastCheck && <> · última {time(auto.lastCheck)}</>}
          {active && auto.nextCheck && <> · próxima {time(auto.nextCheck)}</>}
        </p>
        <ErrorAlert>{auto.error || auto.lastError}</ErrorAlert>
        <Results results={auto.recent} />
      </CardContent>
    </Card>
  );
}

function Variants({ list, onChange, disabled, multiline, maxLength }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="grid min-w-0 gap-2">
      {list.map((t, i) => (
        <div key={i} className="flex items-start gap-2">
          {multiline
            ? <Textarea rows={3} maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} aria-label={`Variante ${i + 1}`} />
            : <Textarea rows={1} className="min-h-9 resize-y" maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} aria-label={`Variante ${i + 1}`} />}
          {list.length > 1 && (
            <Button variant="ghost" size="icon" aria-label="Quitar variante" title="Quitar variante"
              onClick={() => onChange(list.filter((_, j) => j !== i))} disabled={disabled}><X /></Button>
          )}
        </div>
      ))}
      {list.length < MAX_VARIANTS && (
        <div><Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => onChange([...list, ''])} disabled={disabled}><Plus />Agregar variante</Button></div>
      )}
    </div>
  );
}

function ResponseEditor({ prefs, setPref, setMode, busy, reloading, replyOnly }) {
  return (
    <>
      <FlowStep icon={Send} title="Enviar una respuesta" help="Usa {username} para incluir el nombre. Si hay varias versiones, se elige una al azar.">
        <RadioGroup aria-label="Tipo de respuesta" className="flex flex-wrap gap-x-6" value={prefs.mode} onValueChange={setMode} disabled={busy || reloading}>
          <div className="flex items-center gap-2">
            <RadioGroupItem id="mode-dm" value="dm" />
            <Label htmlFor="mode-dm">Mensaje privado (DM)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem id="mode-reply" value="reply" />
            <Label htmlFor="mode-reply">Solo respuesta pública</Label>
          </div>
        </RadioGroup>
        {replyOnly ? (
          <>
            <Presets presets={REPLY_PRESETS} list={prefs.commentReplies} onPick={setPref('commentReplies')} disabled={busy} />
            <Variants list={prefs.commentReplies} onChange={setPref('commentReplies')} disabled={busy} maxLength={300} />
          </>
        ) : (
          <>
            <Variants list={prefs.templates} onChange={setPref('templates')} disabled={busy} multiline maxLength={prefs.buttonOn ? 640 : 1000} />
            <SwitchRow id="button-on" checked={prefs.buttonOn} onChange={setPref('buttonOn')} disabled={busy} label="Agregar botón con enlace" />
            {prefs.buttonOn && (
              <div className="grid gap-3 sm:grid-cols-[2fr_3fr]">
                <div className="grid gap-2">
                  <Label htmlFor="button-title">Texto ({prefs.buttonTitle.length}/20)</Label>
                  <Input id="button-title" maxLength={20} value={prefs.buttonTitle} onChange={(e) => setPref('buttonTitle')(e.target.value)} disabled={busy} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="button-url">Enlace</Label>
                  <Input id="button-url" value={prefs.buttonUrl} placeholder="https://" onChange={(e) => setPref('buttonUrl')(e.target.value)} disabled={busy} />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">Si Meta rechaza el botón, el enlace se agrega al texto.</p>
              </div>
            )}
          </>
        )}
      </FlowStep>
      {!replyOnly && (
        <FlowStep icon={MessagesSquare} title="Después del DM" help="Solo se publica si se entregó el mensaje privado.">
          <SwitchRow id="public-on" checked={prefs.publicOn} onChange={setPref('publicOn')} disabled={busy} label="Responder también en público" />
          {prefs.publicOn && (
            <>
              <Presets presets={DM_PUBLIC_PRESETS} list={prefs.publicReplies} onPick={setPref('publicReplies')} disabled={busy} />
              <Variants list={prefs.publicReplies} onChange={setPref('publicReplies')} disabled={busy} maxLength={300} />
            </>
          )}
        </FlowStep>
      )}
    </>
  );
}

function CommentFilter({ automatic, prefs, setPref, busy }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <FlowStep icon={MessageCircle} title={automatic ? 'Cuando llega un comentario' : 'Filtrar comentarios'}
      help="Separa las palabras con comas. Basta con que el texto contenga una. Deja el campo vacío para incluir todos los textos.">
      <Label htmlFor="keywords">Palabras clave <span className="font-normal text-muted-foreground">(opcional)</span></Label>
      <Input id="keywords" maxLength={500} disabled={busy} value={prefs.keywords} placeholder="Ej. link, info, quiero" onChange={(e) => setPref('keywords')(e.target.value)} />
      <button type="button" className="flex w-fit flex-wrap items-center gap-1.5 rounded text-left text-xs text-muted-foreground hover:text-foreground"
        aria-expanded={expanded} aria-controls="filter-options" onClick={() => setExpanded(!expanded)}>
        {automatic && <><Clock3 className="size-3.5" />Cada {prefs.intervalMin} min · </>}
        {prefs.includeMedia ? 'Incluye GIF y stickers' : 'Solo texto'}
        <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
      </button>
      <div hidden={!expanded} id="filter-options" className="grid gap-4 rounded-lg bg-muted/60 p-3">
        {automatic && (
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="interval">Revisar cada</Label>
            <Select value={String(prefs.intervalMin)} onValueChange={(v) => setPref('intervalMin')(Number(v))} disabled={busy}>
              <SelectTrigger id="interval" className="w-24 bg-background"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[1, 2, 5, 10].map((n) => <SelectItem key={n} value={String(n)}>{n} min</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <SwitchRow id="include-media" checked={prefs.includeMedia} onChange={setPref('includeMedia')} disabled={busy}
          label="Incluir GIF y stickers sin texto" />
      </div>
    </FlowStep>
  );
}

function JobProgress({ job, running, cancelJob }) {
  return (
    <Card className="page-section mb-4 min-w-0">
      <CardHeader>
        <CardTitle>Progreso {job.dryRun && '(simulación)'}</CardTitle>
        <CardDescription>
          {job.done}/{job.total} · {{ running: 'enviando', finished: 'terminado', cancelled: 'detenido', error: 'con error' }[job.status] || job.status}
          {' · '}{job.dryRun ? 'Simulados' : job.mode === 'reply' ? 'Respondidos' : 'Enviados'}: {job.sent}
          {job.publicReplies && job.mode !== 'reply' && !job.dryRun && <> · públicas: {job.publicSent}</>} · fallidos: {job.failed + (job.publicFailed || 0)} · omitidos: {job.skipped}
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
  );
}

function DeliveryPanel({ account, automatic, messages, prefs, dryRun, setDryRun, busy, starting, chosen, reloading, startAuto, start }) {
  const sample = automatic ? undefined : chosen[0]?.username;
  const replyOnly = prefs.mode === 'reply';
  const verb = dryRun ? 'Simular' : replyOnly ? 'Responder' : 'Enviar';
  return (
    <aside className="grid min-w-0 gap-4 border-t pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold tracking-tight">Vista previa</h2>
        {!automatic && (
          <Button variant="link" className="h-auto p-0" disabled={reloading}
            onClick={() => document.getElementById('comments')?.scrollIntoView({ block: 'start' })}>Revisar selección</Button>
        )}
      </div>
      {messages.error ? <p className="text-sm text-destructive" role="alert">{messages.error}</p> : (
        <div className="max-h-[45svh] overflow-y-auto">
          <MessagePreview account={account} messages={messages} sample={sample}
            comment={!automatic && (chosen[0]?.mediaOnly ? 'GIF o sticker' : chosen[0]?.text)} example={prefs.keywords.split(',')[0].trim()} />
        </div>
      )}
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {automatic ? audience(prefs) : `${chosen.length} ${chosen.length === 1 ? 'comentario elegido' : 'comentarios elegidos'}`}
      </p>
      <div className="border-t pt-4">
        <SwitchRow id="dry-run" checked={dryRun} onChange={setDryRun} disabled={busy} label="Modo prueba"
          hint={dryRun ? 'Simula sin enviar nada.' : replyOnly ? 'Se publicarán respuestas reales.' : 'Se enviarán mensajes reales.'} />
      </div>
      {automatic ? (
        <Button variant="default" disabled={busy || Boolean(messages.error)} onClick={() => startAuto()}>
          <Zap />{starting ? 'Activando…' : dryRun ? 'Activar en modo prueba' : 'Activar envío real'}
        </Button>
      ) : (
        <div className="grid gap-2">
          {!chosen.length && !reloading && <p className="text-sm text-muted-foreground">Elige al menos un comentario para continuar.</p>}
          <Button variant="default" disabled={busy || reloading || !chosen.length || Boolean(messages.error)} onClick={() => start()}>
            <Send />{starting ? 'Iniciando…' : `${verb} a ${chosen.length}`}
          </Button>
          {chosen.length > 1 && <Button variant="outline" disabled={busy || reloading || Boolean(messages.error)} onClick={() => start(1)}>{verb} solo 1</Button>}
        </div>
      )}
    </aside>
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
  const [reloading, setReloading] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [screen, setScreen] = useState(() => screenFromHash(window.location.hash));
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('nav-mini') === '1'; } catch { return false; } });
  const [view, setView] = useState('home'); // 'home': tus reels · 'reel': el reel abierto
  const [delivery, setDelivery] = useState('auto');
  const automatic = delivery === 'auto';
  const [starting, setStarting] = useState(false);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [confirm, confirmDialog] = useConfirm(); // pregunta antes de lo que no se puede deshacer
  const isMobile = useIsMobile();
  const [picking, setPicking] = useState(false); // selector de publicaciones en el inicio
  const [mediaState, setMediaState] = useState('');
  const [mediaAfter, setMediaAfter] = useState(null); // cursor de Meta para «Ver más publicaciones»
  const [booting, setBooting] = useState(true);
  const [schedule, setSchedule] = useState(null); // resubida automática diaria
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
      if (currentMedia.current === id) {
        setConfigured(true);
        setSaveState('saved');
      }
    } catch {
      if (currentMedia.current === id) setSaveState('error');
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

  // Solo el envío puntual necesita descargar y seleccionar los comentarios existentes.
  async function loadComments(id, { fresh = false } = {}) {
    setReloading(true);
    setError('');
    try {
      const { comments: list } = await api.comments(id, { fresh });
      if (currentMedia.current !== id) return; // cambiaste de publicación mientras cargaba
      setComments(list);
      setCommentsLoaded(true);
      setSelected(new Set(list.filter(eligibleIn(prefs.mode)).map((c) => c.id)));
    } catch (e) {
      if (currentMedia.current === id) setError(e.message);
    } finally {
      if (currentMedia.current === id) {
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
    if (!id || busy) return;
    if (id !== currentMedia.current) {
      currentMedia.current = id;
      edited.current = false;
      setPrefs(prefsFor(id));
      setConfigured(Boolean(reels[id]));
      setSaveState('');
      setMediaId(id);
      setReloading(false);
      setJob(null);
      api.setLastMedia(id).catch(() => {});
    }
    setComments([]);
    setSelected(new Set());
    setCommentsLoaded(false);
    setError('');
    setView('reel');
    setDelivery('auto');
    setDryRun(true);
    setPicking(false);
    window.scrollTo(0, 0);
  }

  function changeDelivery(value) {
    if (value === delivery) return;
    setDelivery(value);
    setDryRun(true);
    setError('');
    if (value === 'manual' && !commentsLoaded && !reloading) loadComments(mediaId);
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
  const messages = draftMessages(prefs);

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
      if (mediaId && commentsLoaded) loadComments(mediaId);
    } catch (e) {
      setError(e instanceof SyntaxError ? 'El archivo no es un respaldo válido (JSON)' : e.message);
    }
  }

  const publicNote = prefs.publicOn ? ' y una respuesta pública debajo de cada comentario' : '';

  async function start(limit) {
    const items = (limit ? chosen.slice(0, limit) : chosen).map(({ id, username, timestamp }) => ({ id, username, timestamp }));
    if (!items.length || messages.error || busy || !commentsLoaded || reloading) return;
    if (!dryRun && replyOnly && !(await confirm({
      title: `¿Responder en público a ${items.length} ${items.length === 1 ? 'comentario' : 'comentarios'}?`,
      description: `Cada respuesta será visible para todos. No se enviarán mensajes privados.`,
      confirmLabel: `Responder a ${items.length}`,
    }))) return;
    if (!dryRun && !replyOnly && !(await confirm({
      title: `¿Enviar ${items.length} ${items.length === 1 ? 'mensaje privado' : 'mensajes privados'}?`,
      description: `Cada persona recibirá un DM real${publicNote}. Esto no se puede deshacer.\n\nSi a alguien ya le mandaste el enlace a mano, cancela y márcalo con «Ya se lo mandé».`,
      confirmLabel: `Enviar a ${items.length}`,
    }))) return;
    setError('');
    setStarting(true);
    setJob(null);
    window.scrollTo(0, 0);
    if (!configured) saveReel(mediaId, prefs); // al usarlo, el reel queda configurado
    try {
      const { id } = await api.startJob({ items, mediaId, ...messages, dryRun });
      setJob({ id, status: 'running', mode: prefs.mode, dryRun, total: items.length, done: 0, sent: 0, failed: 0, skipped: 0 });
      setStarting(false);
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
          setJob((prev) => ({ ...prev, status: 'error', error: 'Se perdió el seguimiento. Revisa el registro antes de volver a enviar.' }));
          setError(e.message);
        }
      }, 1000);
    } catch (e) {
      setStarting(false);
      setError(e.message);
    }
  }

  async function startAuto(fromTest = false) {
    if (busy || stopping || (fromTest ? !autoRunning || !auto.dryRun : autoRunning || messages.error)) return;
    const rule = fromTest ? testedRule(auto) : {
      mediaId, keywords: prefs.keywords, includeMedia: prefs.includeMedia, intervalMin: prefs.intervalMin, ...messages,
    };
    const trial = !fromTest && dryRun;
    const action = rule.mode === 'reply' ? 'una respuesta pública' : rule.publicReplies.length ? 'un DM y una respuesta pública' : 'un DM';
    if (!trial && !(await confirm({
      title: '¿Activar el envío automático real?',
      description: `Se enviará ${action} a partir de ahora. Solo se revisarán comentarios nuevos, cada ${rule.intervalMin} min.\n\n${audience(rule)}.${fromTest ? '\n\nSe cerrará la prueba y los contadores volverán a cero.' : ''}`,
      confirmLabel: 'Activar envío real',
    }))) return;
    setError('');
    setStarting(true);
    try {
      if (!fromTest) await saveReel(mediaId, prefs);
      const next = await api.startAutomation({ ...rule, dryRun: trial });
      setAutos((list) => [...list.filter((a) => a.mediaId !== mediaId), next]);
      setDryRun(true);
      window.scrollTo(0, 0);
    } catch (e) {
      setError(e.message);
      window.scrollTo(0, 0);
    } finally {
      setStarting(false);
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
    if (activeAutos.length < 2 || !(await confirm({ title: `¿Detener los ${activeAutos.length} automáticos activos?`, description: 'Dejan de revisar comentarios nuevos hasta que los vuelvas a activar.', confirmLabel: 'Detener todos', destructive: true }))) return;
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
  const busy = running || starting;
  const viewingJob = screen === 'dms' && view === 'reel' && !automatic;
  const hasReels = Object.keys(reels).length > 0 || autos.length > 0;

  // Entrar por el menú siempre abre la lista de reels.
  function go(id, { pick = false } = {}) {
    if (id === 'dms') setView('home');
    setScreen(id);
    if (window.location.hash !== hashFor(id)) window.history.pushState(null, '', hashFor(id));
    window.scrollTo(0, 0);
    if (pick && !busy) choosePost();
  }

  // Barra lateral abierta o achicada a íconos: se recuerda en este navegador.
  function setSidebarOpen(open) {
    setMini(!open);
    try { localStorage.setItem('nav-mini', open ? '0' : '1'); } catch {}
  }

  return (
    <SidebarProvider open={!mini} onOpenChange={setSidebarOpen}>
      <AppSidebar screen={screen} go={go} />
      <SidebarInset>
      <div data-slot="page" className="workspace mx-auto w-full max-w-6xl px-4 pt-5 pb-36 md:px-8 md:pt-8 md:pb-12">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <SidebarTrigger className="hidden text-muted-foreground md:inline-flex" aria-label={mini ? 'Mostrar el menú completo' : 'Achicar el menú'} />
          <h1 className="text-2xl font-semibold tracking-tight">{SCREENS[screen]}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {status?.mock && <Badge variant="secondary" title="No se llama a Meta ni se envía nada."><FlaskConical />Modo simulación</Badge>}
          {screen === 'dms' && view === 'reel' && saveState && (
            <span role="status" className={cn('flex items-center gap-1 text-xs text-muted-foreground', saveState === 'error' && 'text-destructive')}>
              {saveState === 'saved' && <Check className="size-3.5" />}
              {{ saving: 'Guardando…', saved: 'Guardado', error: 'No se pudo guardar' }[saveState]}
            </span>
          )}
          {screen === 'inicio' && me && <span className="text-sm text-muted-foreground">@{me.username}</span>}
        </div>
      </header>
      <SubNav screen={screen} go={go} />

      <div className="my-4 grid gap-3 empty:hidden">
      {running && !viewingJob && (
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
        : <Home autos={autos} mediaById={mediaById} schedule={schedule} go={go} busy={busy} onOpen={(id) => { go('dms'); openReel(id); }} />)}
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
                : <PostPicker media={media} reels={reels} autos={autos} disabled={busy} onPick={openReel}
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
          {!booting && !hasReels && (
            <Card className="my-8 items-center border-dashed py-12 text-center">
              <CardHeader className="max-w-md justify-items-center">
                <Clapperboard className="mb-2 size-7 text-muted-foreground" />
                <CardTitle>Configura tu primera respuesta</CardTitle>
                <CardDescription>Elige una publicación para responder a los comentarios nuevos o enviar mensajes a quienes ya comentaron.</CardDescription>
              </CardHeader>
              <CardFooter><Button onClick={choosePost} disabled={busy}>Configurar reel</Button></CardFooter>
            </Card>
          )}
          <ReelsTable
            ids={[...new Set([...activeAutos.map((a) => a.mediaId), ...Object.keys(reels), ...autos.map((a) => a.mediaId)])]}
            reels={reels}
            autos={autos}
            mediaById={mediaById}
            stopping={stopping}
            disabled={busy}
            onConfigure={choosePost}
            onOpen={openReel}
            onStopAll={stopAll}
            onStop={stopAuto}
            onForget={forgetReel}
            onThumbError={loadMedia}
          />
        </>
      )}

      {view === 'reel' && (
      <>
      <ReelHeader m={mediaById(mediaId)} id={mediaId} configured={configured} disabled={busy}
        onBack={() => setView('home')} onChange={choosePost} onSaveAsIs={() => saveReel(mediaId, prefs)} />

      <Tabs value={delivery} onValueChange={changeDelivery} className="gap-5">
        <TabsList aria-label="Cuándo responder" variant="line">
          <TabsTrigger value="auto" disabled={starting} className="sm:px-5">
            <Zap />Automático
            {autoRunning && <span className={cn('size-2 rounded-full', auto.dryRun ? 'bg-muted-foreground' : 'bg-primary')} />}
          </TabsTrigger>
          <TabsTrigger value="manual" disabled={starting} className="sm:px-5"><Send />Enviar ahora</TabsTrigger>
        </TabsList>
        <TabsContent key={delivery} value={delivery} className="min-w-0">
          {!automatic && job && <JobProgress job={job} running={running} cancelJob={cancelJob} />}
          {automatic && autoRunning ? (
            <div className="delivery-layout">
              <AutomationActivity auto={auto} starting={starting} runningJob={running} stopping={Boolean(stopping)}
                onStop={() => stopAuto(mediaId)} onPromote={() => startAuto(true)} />
              <aside className="grid min-w-0 gap-4 pt-3">
                <h2 className="font-semibold tracking-tight">Mensaje en uso</h2>
                <MessagePreview messages={auto} account={me?.username} example={auto.keywords?.[0]} />
              </aside>
            </div>
          ) : (
            <>
              <div className="mb-6 text-sm text-muted-foreground">
                {automatic
                  ? 'Solo se responderán los comentarios nuevos desde la activación.'
                  : 'Selecciona los comentarios que quieres responder una sola vez.'}
                {!automatic && autoRunning && <p className="mt-1 font-medium text-foreground">El automático sigue {auto.dryRun ? 'en prueba' : 'enviando respuestas reales'} con su configuración original.</p>}
              </div>
              {automatic && auto?.error && <ErrorAlert className="mb-4" title="El automático se detuvo">{auto.error}</ErrorAlert>}
              <div className="delivery-layout">
                <div className="grid min-w-0 gap-6">
                  <CommentFilter automatic={automatic} prefs={prefs} setPref={setPref} busy={busy} />
                  <ResponseEditor prefs={prefs} setPref={setPref} setMode={setMode} busy={busy} reloading={reloading} replyOnly={replyOnly} />
                  {!automatic && (reloading && !commentsLoaded ? <CommentsSkeleton hint="Buscando comentarios disponibles…" /> : (
                    <Card id="comments" className="page-section scroll-mt-4 border-t">
                      <CardHeader>
                        <CardTitle>Comentarios</CardTitle>
                        <CardDescription>
                          {stats.matching} pasan el filtro de {stats.total} cargados · {chosen.length} elegidos
                          {stats.expired > 0 && !replyOnly && ` · ${stats.expired} con más de 7 días`}
                          {stats.manual > 0 && ` · ${stats.manual} marcados a mano`}
                        </CardDescription>
                        <CardAction>
                          <Button variant="outline" size="sm" onClick={() => loadComments(mediaId, { fresh: true })} disabled={busy || reloading}>
                            {reloading ? 'Recargando…' : 'Recargar'}
                          </Button>
                        </CardAction>
                      </CardHeader>
                      <CardContent className="grid gap-4">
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
                        {!commentsLoaded ? <p className="text-sm text-muted-foreground">No se pudieron cargar los comentarios. Vuelve a intentar con Recargar.</p> : comments.length ? (
                          <div className="max-h-[60vh] overflow-auto rounded-md border">
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead className="w-10">
                                    <Checkbox aria-label="Elegir todos los que se pueden"
                                      checked={chosen.length > 0 && chosen.length === stats.matching ? true : chosen.length > 0 ? 'indeterminate' : false}
                                      disabled={busy || !stats.matching}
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
                                        <Checkbox disabled={!ok || busy} checked={on} onCheckedChange={() => toggle(c.id)} aria-label={`Elegir a @${c.username || '?'}`} />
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
                                            <ActionsMenu label={`Acciones para @${c.username || '?'}`} disabled={busy}>
                                                <DropdownMenuItem onSelect={() => markManual(c, !c.manual)}>{c.manual ? 'Desmarcar' : 'Ya se lo mandé'}</DropdownMenuItem>
                                                {permalink && (
                                                  <DropdownMenuItem asChild><a href={commentUrl(permalink, c.id)} target="_blank" rel="noreferrer">Ver en Instagram</a></DropdownMenuItem>
                                                )}
                                            </ActionsMenu>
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
                  ))}
                </div>
                <DeliveryPanel account={me?.username} automatic={automatic} messages={messages} prefs={prefs}
                  dryRun={dryRun} setDryRun={setDryRun} busy={busy || Boolean(stopping)}
                  starting={starting} chosen={chosen} reloading={reloading} startAuto={startAuto} start={start} />
              </div>
              {automatic && auto && (
                <details className="mt-4">
                  <summary className="mb-3 cursor-pointer text-sm font-medium">Ver actividad anterior</summary>
                  <AutomationActivity auto={auto} />
                </details>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
      </>
      )}
      </>
      )}
      </div>
      {me && <StatusBar schedule={schedule} live={screen === 'inicio' || screen === 'dms' ? 0 : liveAutos.length} onManage={() => go('dms')} />}
      </SidebarInset>
      <BottomNav screen={screen} go={go} />
      {confirmDialog}
    </SidebarProvider>
  );
}
