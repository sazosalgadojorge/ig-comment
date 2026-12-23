import { linkTo } from './nav.js';
import { Library } from './Library';
import { localTime, shiftDay } from './calendarData';
import { Views, useColumns, selectClass } from './Views';
import { usePreference } from './preferences';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ActionsMenu } from '@/components/workspace';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, call, uploadFile } from './api.js';
import { ArrowLeft, ArrowRight, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';
import { cn } from '@/lib/utils';
import { Thumb, fmtWhen, fromNow, localInput, readVideo, tomorrowAt7pm } from './publishShared.jsx';
import { newRule, PublishAutomation, PublishReview, PublishSteps } from './PublishAutomation.jsx';
import { draftMessages } from './reelDelivery.js';
import TikTokComposer from './PublishTikTok.jsx';

// Publicar y programar reels, fotos, carruseles e historias (server/src/publish.js).

const KINDS = {
  reel: { label: 'Reel', hint: 'Un video de 3 segundos a 15 minutos. Vertical (9:16) se ve mejor.', accept: 'video/mp4,video/quicktime,.mp4,.mov' },
  image: { label: 'Foto', hint: 'Una foto. Entre 4:5 (vertical) y 1.91:1 (horizontal).', accept: 'image/*' },
  carousel: { label: 'Carrusel', hint: 'De 2 a 10 fotos o videos. Todos se recortan a la proporción del primero.', accept: 'image/*,video/mp4,video/quicktime,.mp4,.mov', multiple: true },
  story: { label: 'Historia', hint: 'Una foto o un video de hasta 60 segundos, vertical (9:16).', accept: 'image/*,video/mp4,video/quicktime,.mp4,.mov' },
};
const KIND_LABEL = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia', video: 'Video' };
const NETWORK_LABEL = { instagram: 'Instagram', tiktok: 'TikTok' };
const netOf = (p) => p.network || 'instagram';
const STATUS = {
  scheduled: 'Programada', publishing: 'Publicando…', published: 'Publicada', failed: 'Falló', missed: 'No salió a su hora', canceled: 'Cancelada',
};
const MAX_CAPTION = 2200;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_ITEMS = 10;

const hashtags = (t) => (t.match(/#[^\s#]+/g) || []).length;

// Lee tamaño o duración en el navegador, para avisar antes de subir lo que Instagram va a rechazar.
function readImage(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => resolve({ img, url, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo abrir la foto.')); };
    img.src = url;
  });
}

// Instagram solo acepta JPG de hasta 8 MB: PNG, WebP o fotos muy pesadas se convierten aquí.
async function toJpeg(file, info) {
  if (file.type === 'image/jpeg' && file.size <= MAX_IMAGE_BYTES) return file;
  const scale = Math.min(1, 1440 / info.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(info.width * scale);
  canvas.height = Math.round(info.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // los PNG transparentes quedan con fondo blanco y no negro
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(info.img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error('No se pudo convertir la foto a JPG.');
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}

// Problemas que hacen que Instagram rechace la publicación (bloquean el botón) y avisos (no bloquean).
function review(kind, items, caption) {
  const problems = [];
  const n = (i) => (items.length > 1 ? ` (${i + 1})` : '');
  const videos = items.filter((x) => x.type === 'video').length;
  if (kind === 'reel' && (items.length > 1 || (items.length === 1 && videos === 0))) problems.push('Un reel es un solo video.');
  if (kind === 'image' && (items.length > 1 || videos > 0)) problems.push('Una publicación de foto lleva una sola foto. Para varias, elige Carrusel.');
  if (kind === 'story' && items.length > 1) problems.push('Una historia es una sola foto o un solo video.');
  if (kind === 'carousel' && items.length === 1) problems.push('Agrega al menos otra foto o video: un carrusel lleva de 2 a 10.');
  if (items.length > MAX_ITEMS) problems.push(`Un carrusel lleva como máximo ${MAX_ITEMS}.`);
  items.forEach((it, i) => {
    if (it.status === 'error') problems.push(`${it.name || 'Archivo'}${n(i)}: ${it.error}`);
    if (it.type === 'video' && it.duration) {
      if (it.duration < 3) problems.push(`El video${n(i)} dura menos de 3 segundos, el mínimo de Instagram.`);
      if (kind === 'story' && it.duration > 60.5) problems.push(`El video dura ${Math.round(it.duration)} s: en historias el máximo es 60 s.`);
      if (kind !== 'story' && it.duration > 15 * 60) problems.push(`El video${n(i)} dura más de 15 minutos.`);
    }
    if (it.type === 'image' && it.width && (kind === 'image' || (kind === 'carousel' && i === 0))) {
      const r = it.width / it.height;
      if (r < 0.79) problems.push(`La foto${n(i)} es más alta que 4:5 y Instagram la rechaza en el feed. Recórtala a 4:5 o súbela como historia.`);
      if (r > 1.92) problems.push(`La foto${n(i)} es más ancha que 1.91:1 y Instagram la rechaza. Recórtala.`);
    }
  });
  if (kind !== 'story') {
    if (caption.length > MAX_CAPTION) problems.push(`La descripción tiene ${caption.length} caracteres (máximo ${MAX_CAPTION}).`);
    if (hashtags(caption) > 30) problems.push('Instagram permite hasta 30 hashtags.');
  }
  return problems;
}

function AutomationResult({ post, busy, onAction }) {
  const a = post.automation;
  if (!a || !['scheduled', 'publishing', 'published'].includes(post.status)) return null;
  if (a.status === 'failed') return (
    <div className="grid justify-items-start gap-1 whitespace-normal text-xs text-destructive">
      <span>No se activó el envío. {a.error}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction('automation', post)}>Reintentar envío</Button>
    </div>
  );
  const state = { pending: 'Envío al publicar', starting: 'Activando envío…', started: 'Envío activado al publicar' };
  return <div className="text-xs whitespace-normal text-muted-foreground">{state[a.status]} · {a.dryRun ? 'Modo prueba' : 'Real'}</div>;
}

function Outcome({ post, tz, onAction, busy, navigate }) {
  if (post.status === 'failed' || post.status === 'missed') {
    return <ErrorAlert title="No se pudo publicar">{post.error} Puedes reintentar en <a className="underline" {...linkTo('programadas', navigate)}>Programadas</a>.</ErrorAlert>;
  }
  if (post.status === 'canceled') return null;
  const published = post.status === 'published';
  if (!published && (post.status === 'publishing' || Date.parse(post.scheduledAt) <= Date.now() + 60 * 1000)) {
    return <Loading>Publicando…{post.step ? ` ${post.step}.` : ''}</Loading>;
  }
  return (
    <Notice title={published ? 'Publicada' : `Programada para el ${fmtWhen(post.scheduledAt, tz)}`}>
      <AutomationResult post={post} onAction={onAction} busy={busy} />
      <div className="flex flex-wrap gap-3">
        {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="underline">Ver en Instagram</a>}
        {post.automation?.status === 'started' && <a {...linkTo('dms', navigate)} className="underline">Ver en Comentarios y DMs</a>}
        {!published && <a className="underline" {...linkTo('programadas', navigate)}>Ver en Programadas</a>}
      </div>
    </Notice>
  );
}

function Composer({ me, info, onCreated, onAction, actionBusy, navigate }) {
  const [step, setStep] = useState(0);
  const [rule, setRule] = useState(newRule);
  const top = useRef(null);
  const messages = draftMessages(rule.prefs);
  const tz = info.timeZone;
  const [kind, setKind] = useState('reel');
  const [items, setItems] = useState([]);
  const [caption, setCaption] = useState('');
  const [shareToFeed, setShareToFeed] = useState(true);
  const [thumbSec, setThumbSec] = useState('');
  const [when, setWhen] = useState('now');
  const [at, setAt] = useState(() => tomorrowAt7pm(tz));
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const [linkType, setLinkType] = useState('image');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [drag, setDrag] = useState(false);
  const fileInput = useRef(null);
  const [confirm, confirmDialog] = useConfirm();
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Al salir de la pestaña se liberan las vistas previas.
  useEffect(() => () => itemsRef.current.forEach((it) => it.preview && URL.revokeObjectURL(it.preview)), []);

  const k = KINDS[kind];
  const uploading = items.some((it) => it.status === 'uploading');
  const problems = useMemo(() => review(kind, items, caption), [kind, items, caption]);
  const ready = items.length > 0 && !uploading && problems.length === 0 && !(kind === 'carousel' && items.length < 2);
  const patch = (key, changes) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...changes } : it)));

  function go(next) {
    setStep(next);
    setError('');
    setResult(null);
    requestAnimationFrame(() => top.current?.focus());
  }

  async function addFiles(fileList, restoreKind) {
    setError('');
    setResult(null);
    const files = [...fileList];
    if (!files.length) return;
    const multiple = KINDS[restoreKind || kind].multiple;
    const room = (multiple ? MAX_ITEMS : 1) - (multiple && !restoreKind ? items.length : 0);
    if (!multiple && !restoreKind) {
      // Reel, foto o historia: el archivo nuevo reemplaza al anterior.
      items.forEach((it) => removeItem(it, { silent: true }));
    }
    if (files.length > room) setError(`Solo caben ${MAX_ITEMS} en un carrusel: se agregaron los primeros ${Math.max(room, 0)}.`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      const key = `${Date.now()}-${Math.random()}`;
      if (file.url) {
        setItems((l) => [...l, { ...file, key, status: 'ready' }]);
        continue;
      }
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name);
      const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(file.name);
      const base = { key, original: file, name: file.name, type: isVideo ? 'video' : 'image', status: 'uploading', progress: 0 };
      if (!isVideo && !isImage) {
        setItems((l) => [...l, { ...base, status: 'error', error: 'Formato no admitido. Usa una foto o un video MP4 o MOV.' }]);
        continue;
      }
      setItems((l) => [...l, base]);
      (async () => {
        try {
          let toSend = file;
          if (isVideo) {
            const v = await readVideo(file);
            patch(key, { preview: v.url, width: v.width, height: v.height, duration: v.duration });
          } else {
            const im = await readImage(file).catch(() => {
              throw new Error(/heic/i.test(file.name + file.type) ? 'Este navegador no puede abrir fotos HEIC. Expórtala como JPG desde Fotos.' : 'No se pudo abrir la foto.');
            });
            toSend = await toJpeg(file, im);
            if (toSend !== file) URL.revokeObjectURL(im.url);
            patch(key, { preview: toSend === file ? im.url : URL.createObjectURL(toSend), width: im.width, height: im.height, converted: toSend !== file });
          }
          const r = await uploadFile('/publish/media', toSend, (progress) => patch(key, { progress }));
          patch(key, { status: 'ready', file: r.file, type: r.type, progress: 1 });
        } catch (e) {
          patch(key, { status: 'error', error: e.message });
        }
      })();
    }
  }

  function addLink() {
    let url;
    try {
      url = new URL(link.trim());
    } catch {
      return setError('Ese enlace no es válido.');
    }
    if (url.protocol !== 'https:') return setError('El enlace tiene que empezar con https://');
    setError('');
    setResult(null);
    const type = kind === 'reel' ? 'video' : kind === 'image' ? 'image' : linkType;
    const item = { key: `${Date.now()}`, name: url.pathname.split('/').pop() || url.host, type, url: url.href, status: 'ready' };
    if (!k.multiple) items.forEach((it) => removeItem(it, { silent: true }));
    setItems((l) => [...(k.multiple ? l : []), item]);
    setLink('');
    setLinkOpen(false);
  }

  function removeItem(it, { silent = false } = {}) {
    if (it.preview) URL.revokeObjectURL(it.preview);
    if (it.file) api.publishDeleteFile(it.file).catch(() => {}); // si falla, el servidor lo borra solo a las 24 h
    setItems((l) => l.filter((x) => x.key !== it.key));
    if (!silent) setResult(null);
  }

  const move = (i, d) => setItems((l) => {
    const next = [...l];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    return next;
  });

  const body = () => ({
    kind,
    items: items.map((it) => (it.file ? { file: it.file } : { url: it.url, type: it.type })),
    caption: kind === 'story' ? '' : caption,
    shareToFeed,
    thumbOffsetSec: thumbSec,
    when,
    automation: rule.enabled && kind !== 'story' ? { prefs: rule.prefs, dryRun: rule.dryRun } : undefined,
    scheduledLocal: when === 'later' ? at : undefined,
  });

  function reset() {
    items.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    setItems([]);
    setCaption('');
    setThumbSec('');
    setWhen('now');
    setRule(newRule());
    setShareToFeed(true);
    setLinkOpen(false);
    setLink('');
    go(0);
  }

  async function check() {
    setBusy('check');
    setError('');
    setResult(null);
    try {
      const r = await api.publishCheck(body());
      if (rule.enabled && !r.post.automation) throw new Error('El servidor todavía no admite el envío al publicar. Actualízalo o desactiva la automatización.');
      go(2);
      setResult({ kind: 'check', warning: r.automationWarning, limit: r.limit, at: r.post.scheduledAt, now: r.post.now });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function submit() {
    const target = me?.username ? `@${me.username}` : 'tu cuenta';
    const live = rule.enabled && !rule.dryRun;
    if ((when === 'now' || live) && !(await confirm({
      title: when === 'now' ? '¿Publicar ahora?' : '¿Programar con envío real?',
      description: `Se publicará en ${target} ${when === 'now' ? 'ahora' : fmtWhen(result.at, tz)}.${live ? ' Se responderá automáticamente a los comentarios que coincidan.' : rule.enabled ? ' Las respuestas solo se simularán.' : ''}`,
      confirmLabel: when === 'now' ? 'Publicar' : 'Programar',
    }))) return;
    setBusy('submit');
    setError('');
    try {
      const r = await api.publishCreate(body());
      // Los archivos ya pertenecen a la publicación: no se borran al limpiar el formulario.
      reset();
      setResult({ kind: 'done', post: r.post });
      onCreated();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  const changeKind = (next) => {
    setKind(next);
    if (next === 'story') setRule(newRule());
    setResult(null);
    setError('');
  };

  const pick = items.length && !k.multiple ? 'Cambiar archivo' : items.length ? 'Agregar más' : 'Elegir archivo';
  const fileButton = (
    <Button variant="outline" asChild>
      <label className="cursor-pointer">
        <Upload />{pick}
        <input ref={fileInput} type="file" className="sr-only" accept={k.accept} multiple={Boolean(k.multiple)} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
      </label>
    </Button>
  );

  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle><span ref={top} tabIndex={-1} className="outline-none">Publicar en {me?.username ? `@${me.username}` : 'tu cuenta'}</span></CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6">
        {result?.kind === 'done' && <Outcome navigate={navigate} post={[...info.scheduled, ...info.history].find((x) => x.id === result.post.id) || result.post} tz={tz} onAction={onAction} busy={actionBusy} />}
        <Library network="instagram" items={items} draft={{ kind, caption, thumbSec, when, at, shareToFeed, rule }}
          busy={Boolean(busy) || uploading} pick={(file) => { go(0); addFiles([file]); }}
          restore={({ draft, files }) => {
            items.forEach((item) => removeItem(item, { silent: true }));
            setKind(draft.kind); setCaption(draft.caption); setThumbSec(draft.thumbSec); setShareToFeed(draft.shareToFeed);
            setWhen(draft.when); setAt(draft.at); setRule({ ...draft.rule, dryRun: true });
            setResult(null); go(0); addFiles(files, draft.kind);
          }} />
        <PublishSteps step={step} story={kind === 'story'} go={go} busy={Boolean(busy)} />
        {step === 0 && (
          <fieldset className="grid min-w-0 gap-6" disabled={Boolean(busy)}>
            <div className="grid gap-2">
              <Tabs value={kind} onValueChange={changeKind}>
                <TabsList aria-label="Qué vas a publicar">
                  {Object.entries(KINDS).map(([key, v]) => <TabsTrigger key={key} value={key}>{v.label}</TabsTrigger>)}
                </TabsList>
              </Tabs>
              <p className="m-0 text-sm text-muted-foreground">{k.hint}</p>
            </div>
            {kind === 'story' && (
              <Notice title="Historias sin texto">Por la API de Instagram las historias salen sin texto, stickers, música ni enlaces. Si quieres texto, ponlo en la imagen o el video antes de subirlo.</Notice>
            )}
            {!info.publicUrl && (
              <Notice title="Falta PUBLIC_URL">Para subir archivos falta PUBLIC_URL en el servidor (la dirección pública de la app; Meta descarga los archivos desde ahí). Mientras tanto puedes usar un enlace https.</Notice>
            )}

            <div
              className="grid gap-4"
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
            >
              {items.length > 0 ? (
                <Table>
                  <TableBody>
                    {items.map((it, i) => (
                      <TableRow key={it.key}>
                        <TableCell className="w-14"><Thumb item={it} /></TableCell>
                        <TableCell className="max-w-0 w-full">
                          <div className="truncate font-medium" title={it.name}>{kind === 'carousel' && `${i + 1}. `}{it.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {[it.status === 'uploading' && `Subiendo ${Math.round((it.progress || 0) * 100)}%`, it.converted && 'Convertida a JPG', it.duration > 0 && `${Math.round(it.duration)} s`].filter(Boolean).join(' · ')}
                          </div>
                          {it.status === 'uploading' && <Progress className="mt-1" value={Math.round((it.progress || 0) * 100)} />}
                          {it.status === 'error' && <div className="text-xs text-destructive">{it.error}</div>}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {kind === 'carousel' && <Button variant="ghost" size="icon" title="Mover antes" aria-label="Mover antes" onClick={() => move(i, -1)} disabled={i === 0}><ArrowLeft /></Button>}
                            {kind === 'carousel' && <Button variant="ghost" size="icon" title="Mover después" aria-label="Mover después" onClick={() => move(i, 1)} disabled={i === items.length - 1}><ArrowRight /></Button>}
                            <Button variant="ghost" size="icon" title="Quitar" aria-label={`Quitar ${it.name}`} onClick={() => removeItem(it)}><X /></Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <Empty className={cn('border border-dashed', drag && 'border-primary')}>
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Upload /></EmptyMedia>
                    <EmptyTitle>Elige {kind === 'carousel' ? 'las fotos o videos' : kind === 'reel' ? 'el video' : kind === 'image' ? 'la foto' : 'la foto o el video'}</EmptyTitle>
                    <EmptyDescription>O arrástralo aquí.</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>{fileButton}</EmptyContent>
                </Empty>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {items.length > 0 && fileButton}
                <Button variant="ghost" onClick={() => setLinkOpen((o) => !o)}>{linkOpen ? 'Cerrar enlace' : 'Usar un enlace'}</Button>
              </div>
              {linkOpen && (
                <div className="flex flex-wrap gap-2">
                  <Input type="text" inputMode="url" className="min-w-0 flex-1" placeholder="https://…/foto.jpg" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLink()} aria-label="Enlace al archivo" />
                  {kind !== 'reel' && kind !== 'image' && (
                    <Select value={linkType} onValueChange={setLinkType}>
                      <SelectTrigger className="w-32" aria-label="Tipo de archivo del enlace"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="image">Foto (JPG)</SelectItem>
                        <SelectItem value="video">Video</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                  <Button variant="outline" onClick={addLink} disabled={!link.trim()}>Agregar</Button>
                </div>
              )}
            </div>

            {kind !== 'story' && (
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="pub-caption">Descripción</Label>
                  <span className={cn('text-xs text-muted-foreground', (caption.length > MAX_CAPTION || hashtags(caption) > 30) && 'text-destructive')}>
                    {caption.length}/{MAX_CAPTION} · {hashtags(caption)}/30 hashtags
                  </span>
                </div>
                <Textarea id="pub-caption" rows={5} value={caption} placeholder="Escribe la descripción. La primera línea es la que se ve sin tocar «más»." onChange={(e) => setCaption(e.target.value)} />
              </div>
            )}

            {kind === 'reel' && (
              <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
                <div className="flex items-center gap-3">
                  <Switch id="pub-feed" checked={shareToFeed} onCheckedChange={setShareToFeed} />
                  <Label htmlFor="pub-feed">Mostrar también en tu feed</Label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="pub-thumb">Segundo de portada (opcional)</Label>
                  <Input id="pub-thumb" type="number" min="0" step="0.5" className="w-24" value={thumbSec} placeholder="0" onChange={(e) => setThumbSec(e.target.value)} />
                </div>
              </div>
            )}

            <div className="grid gap-3 border-t pt-5">
              <Label>Cuándo publicar</Label>
              <RadioGroup className="flex flex-wrap gap-5" value={when} onValueChange={setWhen}>
                <div className="flex items-center gap-3">
                  <RadioGroupItem id="pub-now" value="now" />
                  <Label htmlFor="pub-now" className="font-normal">Publicar ahora</Label>
                </div>
                <div className="flex items-center gap-3">
                  <RadioGroupItem id="pub-later" value="later" />
                  <Label htmlFor="pub-later" className="font-normal">Programar</Label>
                </div>
              </RadioGroup>
              {when === 'later' && (
                <div className="flex flex-wrap items-center gap-2">
                  <Input type="datetime-local" className="w-auto" value={at} min={localInput(Date.now(), tz)} onChange={(e) => setAt(e.target.value)} aria-label="Día y hora" />
                  <span className="text-sm text-muted-foreground">Hora de {tz === 'America/Santiago' ? 'Chile' : tz}</span>
                </div>
              )}
            </div>

            {problems.length > 0 && (
              <ErrorAlert title="Instagram la rechazaría">
                <ul className="m-0 list-disc pl-4">{problems.map((pr) => <li key={pr}>{pr}</li>)}</ul>
              </ErrorAlert>
            )}
          </fieldset>
        )}
        {step === 1 && <PublishAutomation account={me?.username} rule={rule} setRule={setRule} messages={messages} busy={Boolean(busy)} />}
        {step === 2 && (
          <>
            <PublishReview account={me?.username} kind={kind} label={k.label} items={items} caption={caption}
              shareToFeed={shareToFeed} thumbSec={thumbSec} rule={rule} messages={messages} go={go} busy={Boolean(busy)}
              timing={result.now ? 'Ahora' : `${fmtWhen(result.at, tz)} · ${tz === 'America/Santiago' ? 'Chile' : tz}`} />
            {result.warning && <Notice title="Sin cupo para el envío automático">{result.warning} Si sigue sin cupo al publicar, podrás reintentar el envío en Programadas.</Notice>}
            <p className="text-xs text-muted-foreground" role="status">
              Revisión completa. Aún no se ha publicado nada.
              {result.limit?.total ? ` Llevas ${result.limit.used} de ${result.limit.total} publicaciones por API en las últimas 24 h.` : ''}
            </p>
          </>
        )}
        <ErrorAlert>{error}</ErrorAlert>
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2 border-t pt-4">
        {step > 0 && <Button variant="ghost" className="mr-auto" disabled={Boolean(busy)} onClick={() => go(kind === 'story' ? 0 : step - 1)}><ArrowLeft />Atrás</Button>}
        {uploading && <span className="text-sm text-muted-foreground">Espera a que terminen de subir los archivos.</span>}
        {step === 0 && kind !== 'story' ? (
          <Button onClick={() => go(1)} disabled={!ready || (when === 'later' && !at)}>Continuar <ArrowRight /></Button>
        ) : step < 2 ? (
          <Button onClick={check} disabled={!ready || Boolean(busy) || (when === 'later' && !at) || (rule.enabled && Boolean(messages.error))}>
            {busy ? 'Revisando…' : step === 1 && !rule.enabled ? 'Omitir y revisar' : 'Revisar sin publicar'} <ArrowRight />
          </Button>
        ) : (
          <Button onClick={submit} disabled={Boolean(busy)}>
            {busy === 'submit' ? 'Guardando…' : when === 'now' ? 'Publicar ahora' : 'Programar'}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

function PostsTable({ posts, tz, onAction, busy, name, target }) {
  const cols = useColumns(name, [null, 'Estado', 'Cuándo']);
  const [sort, setSort] = usePreference(name + '.sort', 'default');
  const ordered = [...posts];
  if (sort === 'caption') ordered.sort((a, b) => (a.caption || '').localeCompare(b.caption || '', 'es'));
  if (sort === 'reverse') ordered.reverse();
  return (<>
    <div className="my-1 flex justify-end"><Views name={name} control={cols.control}>
      <select className={selectClass} value={sort} aria-label="Ordenar publicaciones" onChange={(e) => setSort(e.target.value)}>
        <option value="default">Fecha</option><option value="reverse">Fecha inversa</option><option value="caption">Texto A–Z</option>
      </select>
    </Views></div>
    <Table className={cols.className}>
      <TableHeader>
        <TableRow>
          <TableHead>Publicación</TableHead>
          <TableHead className="hidden sm:table-cell">Estado</TableHead>
          <TableHead className="hidden lg:table-cell">Cuándo</TableHead>
          <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ordered.map((p) => {
          const first = p.items?.[0];
          const state = <Badge variant={p.status === 'failed' || p.status === 'missed' ? 'destructive' : p.status === 'published' ? 'default' : p.status === 'canceled' ? 'outline' : 'secondary'}>{STATUS[p.status] || p.status}</Badge>;
          const whenText = p.status === 'scheduled' ? `${fmtWhen(p.scheduledAt, tz)} · ${fromNow(p.scheduledAt)}` : fmtWhen(p.doneAt || p.scheduledAt, tz);
          return (
            <TableRow key={p.id} id={"post-" + p.id} className={target?.id === p.id ? "bg-sidebar-accent" : ""}>
              <TableCell className="max-w-0 w-full whitespace-normal wrap-anywhere">
                <div className="flex items-center gap-3">
                  {first ? <Thumb item={p.status === 'published' || p.status === 'canceled' ? { type: p.thumb ? 'image' : first.type, url: p.thumb || first.url } : first} /> : <div className="size-12 shrink-0 rounded-md bg-muted" />}
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.caption ? p.caption.replace(/\s*\n+\s*/g, ' · ') : p.kind === 'story' ? 'Historia (sin texto)' : 'Sin descripción'}</div>
                    <div className="text-xs text-muted-foreground">{NETWORK_LABEL[netOf(p)]} · {KIND_LABEL[p.kind]}{p.kind === 'carousel' ? ` · ${p.items.length}` : ''}</div>
                    {!cols.control.hidden.includes('Cuándo') && <div className="text-xs text-muted-foreground lg:hidden">{whenText}</div>}
                    {!cols.control.hidden.includes('Estado') && <div className="mt-1 sm:hidden">{state}</div>}
                    {p.status === 'publishing' && p.step && <div className="text-xs text-muted-foreground">{p.step}</div>}
                    <AutomationResult post={p} busy={busy} onAction={onAction} />
                    {p.error && <div className={cn('truncate text-xs', p.status === 'scheduled' ? 'text-muted-foreground' : 'text-destructive')} title={p.error}>{p.error}</div>}
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden sm:table-cell">{state}</TableCell>
              <TableCell className="hidden lg:table-cell">{whenText}</TableCell>
              <TableCell className="text-right">
                {(p.permalink || ['failed', 'missed', 'scheduled'].includes(p.status)) && (
                  <ActionsMenu label={`Acciones de ${p.caption || KIND_LABEL[p.kind]}`} disabled={busy}>
                    {p.status === 'scheduled' && !p.attempts && !p.phase && <>
                      <DropdownMenuItem onSelect={() => onAction('reschedule', p)}>Reprogramar</DropdownMenuItem>
                      {p.network !== 'tiktok' && <DropdownMenuItem onSelect={() => onAction('duplicate', p)}>Duplicar</DropdownMenuItem>}
                    </>}
                    {p.permalink && <DropdownMenuItem asChild><a href={p.permalink} target="_blank" rel="noreferrer">Ver publicación</a></DropdownMenuItem>}
                    {(p.status === 'failed' || p.status === 'missed') && <DropdownMenuItem onSelect={() => onAction('retry', p)}>Reintentar</DropdownMenuItem>}
                    {['failed', 'missed', 'scheduled'].includes(p.status) && <DropdownMenuItem variant="destructive" onSelect={() => onAction('cancel', p)}>
                      {p.status === 'scheduled' ? 'Cancelar publicación' : 'Descartar'}
                    </DropdownMenuItem>}
                  </ActionsMenu>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table></>
  );
}

// part: 'new' (solo el formulario), 'scheduled' (programadas e historial) o nada (todo, como antes).
export default function Publish({ me, part, onCreated, target, go }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null);
  const [planError, setPlanError] = useState('');
  useEffect(() => {
    if (info && target?.id) document.getElementById('post-' + target.id)?.scrollIntoView({ block: 'center' });
  }, [target, !!info]);

  async function schedule() {
    setBusy(true);
    try {
      await call('/publish/' + plan.post.id + '/plan', { method: 'POST', body: { previous: plan.post.scheduledAt, action: plan.action, scheduledLocal: plan.at } });
      setPlan(null);
      await load();
    } catch (e) { setPlanError(e.message); }
    finally { setBusy(false); }
  }
  const [showAll, setShowAll] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  // Instagram o TikTok. Al volver de conectar TikTok (?tiktok=…) se abre TikTok.
  const [network, setNetworkState] = useState(() => {
    if (/[?&]tiktok=/.test(window.location.search)) return 'tiktok';
    try {
      return localStorage.getItem('publish-network') === 'tiktok' ? 'tiktok' : 'instagram';
    } catch {
      return 'instagram';
    }
  });
  const setNetwork = (n) => {
    setNetworkState(n);
    try {
      localStorage.setItem('publish-network', n);
    } catch {}
  };

  const load = () => api.publishList().then((d) => { setInfo(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  // Mientras algo se publica o está por salir, se actualiza seguido; si no, cada 30 s.
  const soon = info?.history.some((p) => p.automation?.status === 'starting') || info?.scheduled.some((p) => p.status === 'publishing' || Date.parse(p.scheduledAt) - Date.now() < 2 * 60 * 1000);
  useEffect(() => {
    const t = setInterval(load, soon ? 3000 : 30000);
    return () => clearInterval(t);
  }, [soon]);

  async function onAction(action, p) {
    if (['duplicate', 'reschedule'].includes(action)) {
      setPlanError('');
      setPlan({ post: p, action, at: shiftDay(localTime(p.scheduledAt, info.timeZone), action === 'duplicate' ? 1 : 0) });
      return;
    }
    if (action === 'automation' && !(await confirm({
      title: '¿Reintentar solo el envío automático?',
      description: `La publicación ya está en Instagram. ${p.automation.dryRun ? 'Se simularán las respuestas' : 'Se enviarán respuestas reales'} a los comentarios que coincidan desde que se publicó.`,
      confirmLabel: 'Reintentar envío',
    }))) return;
    if (action === 'cancel' && p.status === 'scheduled' && !(await confirm({
      title: `¿Cancelar ${p.kind === 'story' ? 'la historia' : `el ${KIND_LABEL[p.kind].toLowerCase()}`} programado para el ${fmtWhen(p.scheduledAt, info.timeZone)}?`,
      confirmLabel: 'Cancelar publicación', destructive: true,
    }))) return;
    if (action === 'retry' && !(await confirm(p.error?.includes(`Revisa en ${NETWORK_LABEL[netOf(p)]}`)
      ? { title: '¿Publicar de nuevo?', description: `Puede que ya se haya publicado. Revísalo en ${NETWORK_LABEL[netOf(p)]} antes: si ya salió, quedaría repetida.`, confirmLabel: 'Publicar de nuevo' }
      : { title: '¿Publicarla ahora?', confirmLabel: 'Publicar' }))) return;
    setBusy(true);
    try {
      if (action === 'automation') await api.publishRetryAutomation(p.id);
      else if (action === 'cancel') await api.publishCancel(p.id);
      else await api.publishRetry(p.id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!info) {
    return error ? <ErrorAlert className="my-4">{error}</ErrorAlert> : <Loading className="my-4" />;
  }
  const history = showAll ? info.history : info.history.filter((p, i) => i < 8 || p.id === target?.id || p.automation?.status === 'failed');
  const zone = info.timeZone === 'America/Santiago' ? 'Chile' : info.timeZone;

  return (
    <>
      {confirmDialog}
      {plan && <Sheet open onOpenChange={(v) => { if (!v && !busy) setPlan(null); }}>
        <SheetContent className="p-6">
          <SheetHeader className="p-0">
            <SheetTitle>{plan.action === 'duplicate' ? 'Duplicar publicación' : 'Reprogramar publicación'}</SheetTitle>
            <SheetDescription>{plan.action === 'duplicate' ? 'Se programará una copia sin respuestas automáticas. La original se mantiene.' : 'Cambia la hora de publicación. Se conservan los archivos y la configuración.'}</SheetDescription>
          </SheetHeader>
          <p className="line-clamp-4 text-sm">{plan.post.caption || KIND_LABEL[plan.post.kind]}</p>
          <label className="grid gap-2 text-sm">Fecha y hora · {zone}
            <Input type="datetime-local" disabled={busy} value={plan.at} onChange={(e) => setPlan({ ...plan, at: e.target.value })} />
          </label>
          <ErrorAlert>{planError}</ErrorAlert>
          <Button disabled={busy || !plan.at} onClick={schedule}>{plan.action === 'duplicate' ? 'Programar copia' : 'Guardar nueva fecha'}</Button>
        </SheetContent>
      </Sheet>}
      {part !== 'scheduled' && (
        <Tabs value={network} onValueChange={setNetwork} className="mt-4">
          <TabsList variant="line" aria-label="Dónde publicar">
            <TabsTrigger value="instagram">Instagram</TabsTrigger>
            <TabsTrigger value="tiktok">TikTok</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {part === 'new' && <ErrorAlert>{error}</ErrorAlert>}
      {part !== 'scheduled' && network === 'instagram' && <Composer navigate={go} me={me} info={info} onAction={onAction} actionBusy={busy} onCreated={() => { load(); onCreated?.(); }} />}
      {part !== 'scheduled' && network === 'tiktok' && <TikTokComposer info={info} onCreated={() => { load(); onCreated?.(); }} />}

      {part !== 'new' && (
        <Card className="page-section my-4">
          <CardHeader>
            <CardTitle>Próximas publicaciones{info.scheduled.length > 0 && ` (${info.scheduled.length})`}</CardTitle>
            <CardDescription>Hora de {zone}.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ErrorAlert>{error}</ErrorAlert>
            {info.scheduled.length === 0
              ? <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>Tu agenda de publicaciones está libre</EmptyTitle>
                    <EmptyDescription>Prepara contenido y elige «Programar» para definir el día y la hora.</EmptyDescription>
                  </EmptyHeader>
                  {go && <Button onClick={() => go('publicar')}>Crear publicación</Button>}
                </Empty>
              : <PostsTable name="scheduled" target={target} posts={info.scheduled} tz={info.timeZone} onAction={onAction} busy={busy} />}
          </CardContent>
        </Card>
      )}

      {part !== 'new' && info.history.length > 0 && (
        <Card className="page-section my-4">
          <CardHeader>
            <CardTitle>Historial</CardTitle>
            {(showAll || history.length < info.history.length) && (
              <CardAction><Button variant="ghost" size="sm" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Ver menos' : `Ver las ${info.history.length}`}</Button></CardAction>
            )}
          </CardHeader>
          <CardContent><PostsTable name="history" target={target} posts={history} tz={info.timeZone} onAction={onAction} busy={busy} /></CardContent>
        </Card>
      )}
    </>
  );
}
