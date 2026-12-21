import { useEffect, useMemo, useRef, useState } from 'react';
import { api, apiServer, uploadFile } from './api.js';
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

// Publicar y programar reels, fotos, carruseles e historias (server/src/publish.js).

const KINDS = {
  reel: { label: 'Reel', hint: 'Un video de 3 segundos a 15 minutos. Vertical (9:16) se ve mejor.', accept: 'video/mp4,video/quicktime,.mp4,.mov' },
  image: { label: 'Foto', hint: 'Una foto. Entre 4:5 (vertical) y 1.91:1 (horizontal).', accept: 'image/*' },
  carousel: { label: 'Carrusel', hint: 'De 2 a 10 fotos o videos. Todos se recortan a la proporción del primero.', accept: 'image/*,video/mp4,video/quicktime,.mp4,.mov', multiple: true },
  story: { label: 'Historia', hint: 'Una foto o un video de hasta 60 segundos, vertical (9:16).', accept: 'image/*,video/mp4,video/quicktime,.mp4,.mov' },
};
const KIND_LABEL = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia' };
const STATUS = {
  scheduled: 'Programada', publishing: 'Publicando…', published: 'Publicada', failed: 'Falló', missed: 'No salió a su hora', canceled: 'Cancelada',
};
const MAX_CAPTION = 2200;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_ITEMS = 10;

const mediaUrl = (file) => `${apiServer || ''}/publish-media/${file}`;
const thumbOf = (it) => it.preview || (it.file ? mediaUrl(it.file) : it.url);
const hashtags = (t) => (t.match(/#[^\s#]+/g) || []).length;

// «2026-12-21T19:00» en la zona del servidor, para el campo de fecha y hora.
function localInput(ts, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const tomorrowAt7pm = (tz) => `${localInput(Date.now() + 24 * 3600 * 1000, tz).slice(0, 10)}T19:00`;

function fmtWhen(iso, tz) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-CL', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(iso)).replace(/\.$/, '');
}
function fromNow(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 60 * 1000) return 'ahora';
  const min = Math.round(ms / 60000);
  if (min < 60) return `en ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `en ${h} h`;
  return `en ${Math.round(h / 24)} días`;
}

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
function readVideo(blob) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(blob);
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => resolve({ url, width: v.videoWidth, height: v.videoHeight, duration: v.duration });
    v.onerror = () => resolve({ url }); // algunos formatos no se previsualizan; igual se pueden subir
    v.src = url;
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

function Thumb({ item }) {
  const [broken, setBroken] = useState(false);
  const src = thumbOf(item);
  const box = 'size-12 shrink-0 rounded-md bg-muted object-cover';
  if (!src || broken) return <div className={cn(box, 'grid place-items-center text-xs text-muted-foreground')}>{item.type === 'video' ? 'Video' : 'Foto'}</div>;
  return item.type === 'video'
    ? <video className={box} src={src} muted playsInline preload="metadata" onError={() => setBroken(true)} />
    : <img className={box} src={src} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

// Qué pasó con lo que se acaba de publicar o programar (se actualiza con la lista).
function Outcome({ post, tz }) {
  if (post.status === 'published') {
    return <Notice title="Publicada">{post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="underline">Ver en Instagram</a>}</Notice>;
  }
  if (post.status === 'failed' || post.status === 'missed') {
    return <ErrorAlert title="No se pudo publicar">{post.error} Abajo, en el historial, puedes reintentar.</ErrorAlert>;
  }
  if (post.status === 'canceled') return null;
  if (post.status === 'publishing' || Date.parse(post.scheduledAt) <= Date.now() + 60 * 1000) {
    return <Loading>Publicando…{post.step ? ` ${post.step}.` : ''}</Loading>;
  }
  return <Notice title={`Programada para el ${fmtWhen(post.scheduledAt, tz)}`}>La ves en Crear › Programadas y puedes cancelarla hasta esa hora.</Notice>;
}

function Composer({ me, info, onCreated }) {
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

  async function addFiles(fileList) {
    setError('');
    setResult(null);
    const files = [...fileList];
    if (!files.length) return;
    const room = (k.multiple ? MAX_ITEMS : 1) - (k.multiple ? items.length : 0);
    if (!k.multiple) {
      // Reel, foto o historia: el archivo nuevo reemplaza al anterior.
      items.forEach((it) => removeItem(it, { silent: true }));
    }
    if (files.length > room) setError(`Solo caben ${MAX_ITEMS} en un carrusel: se agregaron los primeros ${Math.max(room, 0)}.`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      const key = `${Date.now()}-${Math.random()}`;
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name);
      const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(file.name);
      const base = { key, name: file.name, type: isVideo ? 'video' : 'image', status: 'uploading', progress: 0 };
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
    scheduledLocal: when === 'later' ? at : undefined,
  });

  function reset() {
    items.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    setItems([]);
    setCaption('');
    setThumbSec('');
    setWhen('now');
  }

  async function check() {
    setBusy('check');
    setError('');
    setResult(null);
    try {
      const r = await api.publishCheck(body());
      setResult({ kind: 'check', limit: r.limit, at: r.post.scheduledAt, now: r.post.now });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function submit() {
    const target = me?.username ? `@${me.username}` : 'tu cuenta';
    if (when === 'now' && !(await confirm({
      title: '¿Publicar ahora?',
      description: `Se publicará ${kind === 'story' ? 'una historia' : `este ${KIND_LABEL[kind].toLowerCase()}`} ahora en ${target}.`,
      confirmLabel: 'Publicar',
    }))) return;
    setBusy('submit');
    setError('');
    setResult(null);
    try {
      const r = await api.publishCreate(body());
      // Los archivos ya pertenecen a la publicación: no se borran al limpiar el formulario.
      setItems([]);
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
    <Card className="my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle>Nueva publicación</CardTitle>
        <CardDescription>Se publica en {me?.username ? `@${me.username}` : 'tu cuenta'}.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center gap-3">
              <Switch id="pub-feed" checked={shareToFeed} onCheckedChange={setShareToFeed} />
              <Label htmlFor="pub-feed">Mostrar también en tu feed</Label>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pub-thumb">Portada en el segundo (opcional)</Label>
              <Input id="pub-thumb" type="number" min="0" step="0.5" className="w-24" value={thumbSec} placeholder="0" onChange={(e) => setThumbSec(e.target.value)} />
            </div>
          </div>
        )}

        <div className="grid gap-3">
          <Label>Cuándo</Label>
          <RadioGroup value={when} onValueChange={setWhen}>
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
        <ErrorAlert>{error}</ErrorAlert>
        {result?.kind === 'check' && (
          <Notice title="Todo en orden: Meta debería aceptarla">
            {result.now ? 'Se publicaría ahora' : `Se publicaría el ${fmtWhen(result.at, tz)}`}.
            {result.limit?.total ? ` Llevas ${result.limit.used} de ${result.limit.total} publicaciones por API en las últimas 24 h.` : ''} No se publicó nada.
          </Notice>
        )}
        {result?.kind === 'done' && <Outcome post={[...info.scheduled, ...info.history].find((x) => x.id === result.post.id) || result.post} tz={tz} />}
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button variant="outline" onClick={check} disabled={!ready || Boolean(busy)}>{busy === 'check' ? 'Revisando…' : 'Revisar sin publicar'}</Button>
        <Button onClick={submit} disabled={!ready || Boolean(busy)}>
          {busy === 'submit' ? 'Guardando…' : when === 'now' ? 'Publicar ahora' : 'Programar'}
        </Button>
        {uploading && <span className="text-sm text-muted-foreground">Espera a que terminen de subir los archivos.</span>}
      </CardFooter>
    </Card>
  );
}

function PostsTable({ posts, tz, onAction, busy }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Publicación</TableHead>
          <TableHead>Estado</TableHead>
          <TableHead className="hidden md:table-cell">Cuándo</TableHead>
          <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {posts.map((p) => {
          const first = p.items?.[0];
          const whenText = p.status === 'scheduled' ? `${fmtWhen(p.scheduledAt, tz)} · ${fromNow(p.scheduledAt)}` : fmtWhen(p.doneAt || p.scheduledAt, tz);
          return (
            <TableRow key={p.id}>
              <TableCell className="max-w-0 w-full">
                <div className="flex items-center gap-3">
                  {first ? <Thumb item={p.status === 'published' || p.status === 'canceled' ? { type: p.thumb ? 'image' : first.type, url: p.thumb || first.url } : first} /> : <div className="size-12 shrink-0 rounded-md bg-muted" />}
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.caption ? p.caption.replace(/\s*\n+\s*/g, ' · ') : p.kind === 'story' ? 'Historia (sin texto)' : 'Sin descripción'}</div>
                    <div className="text-xs text-muted-foreground">{KIND_LABEL[p.kind]}{p.kind === 'carousel' ? ` · ${p.items.length}` : ''}<span className="md:hidden"> · {whenText}</span></div>
                    {p.status === 'publishing' && p.step && <div className="text-xs text-muted-foreground">{p.step}</div>}
                    {p.error && <div className={cn('truncate text-xs', p.status === 'scheduled' ? 'text-muted-foreground' : 'text-destructive')} title={p.error}>{p.error}</div>}
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <Badge variant={p.status === 'failed' || p.status === 'missed' ? 'destructive' : p.status === 'published' ? 'default' : p.status === 'canceled' ? 'outline' : 'secondary'}>{STATUS[p.status] || p.status}</Badge>
              </TableCell>
              <TableCell className="hidden md:table-cell">{whenText}</TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-2">
                  {p.permalink && <Button variant="ghost" size="sm" asChild><a href={p.permalink} target="_blank" rel="noreferrer">Ver</a></Button>}
                  {(p.status === 'failed' || p.status === 'missed') && <Button variant="outline" size="sm" onClick={() => onAction('retry', p)} disabled={busy}>Reintentar</Button>}
                  {p.status === 'scheduled' && <Button variant="outline" size="sm" onClick={() => onAction('cancel', p)} disabled={busy}>Cancelar</Button>}
                  {(p.status === 'failed' || p.status === 'missed') && <Button variant="ghost" size="sm" onClick={() => onAction('cancel', p)} disabled={busy}>Descartar</Button>}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

// part: 'new' (solo el formulario), 'scheduled' (programadas e historial) o nada (todo, como antes).
export default function Publish({ me, part, onCreated }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const load = () => api.publishList().then((d) => { setInfo(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  // Mientras algo se publica o está por salir, se actualiza seguido; si no, cada 30 s.
  const soon = info?.scheduled.some((p) => p.status === 'publishing' || Date.parse(p.scheduledAt) - Date.now() < 2 * 60 * 1000);
  useEffect(() => {
    const t = setInterval(load, soon ? 3000 : 30000);
    return () => clearInterval(t);
  }, [soon]);

  async function onAction(action, p) {
    if (action === 'cancel' && p.status === 'scheduled' && !(await confirm({
      title: `¿Cancelar ${p.kind === 'story' ? 'la historia' : `el ${KIND_LABEL[p.kind].toLowerCase()}`} programado para el ${fmtWhen(p.scheduledAt, info.timeZone)}?`,
      confirmLabel: 'Cancelar publicación', destructive: true,
    }))) return;
    if (action === 'retry' && !(await confirm(p.error?.includes('Revisa en Instagram')
      ? { title: '¿Publicar de nuevo?', description: 'Puede que ya se haya publicado. Revísalo en Instagram antes: si ya salió, quedaría repetida.', confirmLabel: 'Publicar de nuevo' }
      : { title: '¿Publicarla ahora?', confirmLabel: 'Publicar' }))) return;
    setBusy(true);
    try {
      await (action === 'cancel' ? api.publishCancel(p.id) : api.publishRetry(p.id));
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
  const history = showAll ? info.history : info.history.slice(0, 8);
  const zone = info.timeZone === 'America/Santiago' ? 'Chile' : info.timeZone;

  return (
    <>
      {confirmDialog}
      {part !== 'scheduled' && <Composer me={me} info={info} onCreated={() => { load(); onCreated?.(); }} />}

      {part !== 'new' && (
        <Card className="my-4">
          <CardHeader>
            <CardTitle>Programadas{info.scheduled.length > 0 && ` (${info.scheduled.length})`}</CardTitle>
            <CardDescription>Hora de {zone}.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ErrorAlert>{error}</ErrorAlert>
            {info.scheduled.length === 0
              ? <p className="m-0 text-sm text-muted-foreground">No tienes publicaciones programadas.</p>
              : <PostsTable posts={info.scheduled} tz={info.timeZone} onAction={onAction} busy={busy} />}
          </CardContent>
        </Card>
      )}

      {part !== 'new' && info.history.length > 0 && (
        <Card className="my-4">
          <CardHeader>
            <CardTitle>Historial</CardTitle>
            {info.history.length > 8 && (
              <CardAction><Button variant="ghost" size="sm" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Ver menos' : `Ver las ${info.history.length}`}</Button></CardAction>
            )}
          </CardHeader>
          <CardContent><PostsTable posts={history} tz={info.timeZone} onAction={onAction} busy={busy} /></CardContent>
        </Card>
      )}
    </>
  );
}
