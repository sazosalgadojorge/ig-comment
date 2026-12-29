import { linkTo } from './nav.js';
import { Library } from './Library';
import { prepareVideo } from './libraryApi';
import { localTime, shiftDay } from './calendarData';
import { Views, useColumns, selectClass } from './Views';
import { usePreference } from './preferences';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ActionsMenu } from '@/components/workspace';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useEffect, useRef, useState } from 'react';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import VideoEditor from './VideoEditor';
import { matchesReelAudience, withReelAudience } from './reelAudience.js';
import { ExtraOptions, MediaAdjustments, MediaEditor, MediaPreview, ReelAudience, ReelSettings } from './MediaEditor';
import { frames, renderPhoto } from './lib/framing';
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
  image: { label: 'Foto', hint: 'Elige el marco y ajusta tu foto sin modificar el original.', accept: 'image/*' },
  carousel: { label: 'Carrusel', hint: 'De 2 a 20 fotos o videos. La primera lámina será la portada.', accept: 'image/*,video/mp4,video/quicktime,.mp4,.mov', multiple: true },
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
const MAX_ITEMS = 20;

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
  if (kind === 'carousel' && items.length === 1) problems.push('Agrega al menos otra foto o video: un carrusel lleva de 2 a 20.');
  if (items.length > MAX_ITEMS) problems.push(`Un carrusel lleva como máximo ${MAX_ITEMS}.`);
  items.forEach((it, i) => {
    if (it.status === 'error') problems.push(`${it.name || 'Archivo'}${n(i)}: ${it.error}`);
    if (it.type === 'video' && it.duration) {
      if (it.duration < 3) problems.push(`El video${n(i)} dura menos de 3 segundos, el mínimo de Instagram.`);
      if (kind === 'story' && it.duration > 60.5) problems.push(`El video dura ${Math.round(it.duration)} s: en historias el máximo es 60 s.`);
      if (kind !== 'story' && it.duration > 15 * 60) problems.push(`El video${n(i)} dura más de 15 minutos.`);
    }
    if (kind !== 'story' && it.tags?.some((t) => !/^[a-zA-Z0-9_.]{1,30}$/.test(t.username))) problems.push('Revisa las cuentas etiquetadas en la lámina ' + (i + 1) + '.');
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
      {post.graduation && <p>Reel de prueba · {post.graduation === 'MANUAL' ? 'Tú decides en Instagram si lo compartes con tus seguidores.' : 'Instagram decide según el rendimiento.'}</p>}
      <AutomationResult post={post} onAction={onAction} busy={busy} />
      <div className="flex flex-wrap gap-3">
        {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="underline">Ver en Instagram</a>}
        {post.automation?.status === 'started' && <a {...linkTo('dms', navigate)} className="underline">Ver en Comentarios y DMs</a>}
        {!published && <a className="underline" {...linkTo('programadas', navigate)}>Ver en Programadas</a>}
      </div>
    </Notice>
  );
}

function discard(files) {
  for (const file of files.splice(0)) api.publishDeleteFile(file).catch(() => {});
}

function Composer({ target, me, info, onCreated, onAction, actionBusy, navigate }) {
  const [step, setStep] = useState(0);
  const [binding, bind] = useState({ campaignId: target?.campaignId, panel: target?.panel, draftId: target?.draftId });
  const [rule, setRule] = useState(newRule);
  const top = useRef(null);
  const messages = draftMessages(rule.prefs);
  const tz = info.timeZone;
  const [kind, setKind] = useState('reel');
  const [items, setItems] = useState([]);
  const [caption, setCaption] = useState('');
  const [shareToFeed, setShareToFeed] = useState(true);
  const [thumbSec, setThumbSec] = useState('');
  const [selected, select] = useState(null);
  const index = kind === 'carousel' ? Math.max(0, items.findIndex((it) => it.key === selected)) : 0;
  const [graduation, setGraduation] = useState('');
  const [cover, setCover] = useState(null);
  const [frame, setFrame] = useState('4:5');
  const [options, setOptions] = useState({});
  const generated = useRef([]);
  const submitting = useRef(false);
  const trial = kind === 'reel' && Boolean(graduation);
  const skipAutomation = kind === 'story' || trial;
  const photoPost = kind === 'image' || kind === 'carousel';
  const duration = items[0]?.duration;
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

  useEffect(() => () => { if (cover?.preview) URL.revokeObjectURL(cover.preview); }, [cover?.preview]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!submitting.current) discard(generated.current);
      itemsRef.current.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    };
  }, []);

  async function readCover(file, crop) {
    if (!file) return setCover(null);
    setBusy('Leyendo portada…');
    setError('');
    try {
      const { url, width, height } = await readImage(file);
      if (!mounted.current) return URL.revokeObjectURL(url);
      setCover({ key: url, original: file, name: file.name, preview: url, width, height, type: 'image', crop });
    } catch (e) {
      setCover(null);
      setError('Portada · ' + e.message);
    } finally { setBusy(''); }
  }

  function changeAudience(strategy, feed) {
    if (busy) return;
    setGraduation(strategy);
    setShareToFeed(feed);
    if (strategy) setRule((r) => ({ ...r, enabled: false, dryRun: true }));
    if (step === 2) {
      const body = withReelAudience(result.body, strategy, feed);
      setResult({ ...result, body, warning: null, checkingAudience: true });
      check({ body, previews: result.previews });
    }
  }

  const k = KINDS[kind];
  const uploading = items.some((it) => it.status === 'uploading');
  const problems = review(kind, items, caption);
  if (kind === 'reel' && !cover && thumbSec !== '' && !(Number(thumbSec) >= 0 && Number(thumbSec) < (duration || 900))) {
    problems.push('El fotograma debe estar dentro del video' + (duration ? ' de ' + duration.toFixed(2) + ' s.' : '.'));
  }
  if (kind !== 'story' && options.locationId?.trim() && !/^[1-9]\d{0,24}$/.test(options.locationId.trim())) {
    problems.push('Revisa el ID del lugar en Más opciones.');
  }
  const collaborators = (options.collaborators || '').split(',').map((s) => s.trim().replace(/^@/, '')).filter(Boolean);
  if (kind !== 'story' && (collaborators.length > 3 || collaborators.some((name) => !/^[a-zA-Z0-9_.]{1,30}$/.test(name)))) {
    problems.push('Revisa los colaboradores en Más opciones. Puedes invitar hasta 3 cuentas.');
  }
  const ready = items.length > 0 && !uploading && problems.length === 0 && !(kind === 'carousel' && items.length < 2);
  const patch = (key, changes) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...changes } : it)));

  function go(next) {
    if (next !== 2) discard(generated.current);
    setStep(next);
    setError('');
    setResult(null);
    requestAnimationFrame(() => top.current?.focus());
  }

  async function addFiles(fileList, restoreKind, edits = []) {
    setError('');
    setResult(null);
    const files = [...fileList];
    if (!files.length) return;
    const multiple = KINDS[restoreKind || kind].multiple;
    const room = restoreKind ? MAX_ITEMS : multiple ? MAX_ITEMS - items.length : 1;
    if (!multiple && !restoreKind) {
      // Reel, foto o historia: el archivo nuevo reemplaza al anterior.
      items.forEach((it) => removeItem(it, { silent: true }));
    }
    if (files.length > room) setError(multiple ? `Solo caben ${MAX_ITEMS} en un carrusel. Se agregaron ${room}.` : 'Solo se agregó el primer archivo. Para varios, elige Carrusel.');
    for (const [i, file] of files.slice(0, Math.max(room, 0)).entries()) {
      const key = `${Date.now()}-${Math.random()}`;
      if (file.url) {
        setItems((l) => [...l, { ...file, ...edits[i], key, status: 'ready' }]);
        continue;
      }
      const isVideo = file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name);
      const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(file.name);
      const base = { ...edits[i], key, original: file, name: file.name, type: isVideo ? 'video' : 'image', status: 'uploading', progress: 0 };
      if (!isVideo && !isImage) {
        setItems((l) => [...l, { ...base, status: 'error', error: 'Formato no admitido. Usa una foto o un video MP4 o MOV.' }]);
        continue;
      }
      setItems((l) => [...l, base]);
      (async () => {
        try {
          if (isVideo && file.size > 300 * 1024 * 1024) throw new Error('El video supera los 300 MB.');
          const meta = isVideo ? await readVideo(file) : await readImage(file).catch(() => {
            throw new Error(/heic/i.test(file.name + file.type) ? 'Este navegador no puede abrir fotos HEIC. Expórtala como JPG desde Fotos.' : 'No se pudo abrir la foto.');
          });
          if (!mounted.current) return URL.revokeObjectURL(meta.url);
          patch(key, { preview: meta.url, width: meta.width, height: meta.height, duration: meta.duration, status: 'ready' });
        } catch (e) {
          patch(key, { status: 'error', error: e.message });
        }
      })();
    }
  }

  function addLink() {
    if (k.multiple && items.length >= MAX_ITEMS) return setError('El carrusel ya tiene 20 láminas.');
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
    setItems((l) => l.filter((x) => x.key !== it.key));
    if (!silent) setResult(null);
  }

  const move = (from, to) => setItems((list) => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  });

  async function prepare() {
    const body = {
      kind, campaignId: binding.campaignId, items: [], caption: kind === 'story' ? '' : caption, when,
      automation: rule.enabled && !skipAutomation ? { prefs: rule.prefs, dryRun: rule.dryRun } : undefined,
      scheduledLocal: when === 'later' ? at : undefined,
    };
    if (kind !== 'story') {
      if (collaborators.length) body.collaborators = collaborators;
      if (options.locationId) body.locationId = options.locationId.trim();
    }
    const previews = [];
    async function send(image, ratio) {
      let file;
      if (ratio) file = await renderPhoto(image, ratio);
      else {
        const info = await readImage(image.original);
        try { file = await toJpeg(image.original, info); }
        finally { URL.revokeObjectURL(info.url); }
      }
      if (!mounted.current) throw new Error('Revisión cancelada.');
      const upload = await uploadFile('/publish/media', file);
      generated.current.push(upload.file);
      if (!mounted.current) throw new Error('Revisión cancelada.');
      return { ...upload, dimensions: ratio ? frames[ratio].join(' × ') : '' };
    }
    for (const [i, it] of items.entries()) {
      const part = it.url ? { url: it.url, type: it.type } : {};
      if (kind !== 'story' && it.tags?.length) part.tags = it.tags;
      if (photoPost && it.type === 'image' && it.altText) part.altText = it.altText;
      if (it.original) {
        setBusy('Preparando ' + (i + 1) + ' de ' + items.length + '…');
        try {
          if (it.type === 'video') {
            const video = await prepareVideo(it.original, (pct) => setBusy('Subiendo video ' + (i + 1) + ' · ' + Math.round(pct * 100) + '%'));
            generated.current.push(video.file);
            if (!mounted.current) throw new Error('Revisión cancelada.');
            part.file = video.file;
            previews.push(it);
          } else {
            const jpg = await send(it, photoPost ? frame : null);
            part.file = jpg.file;
            previews.push({ key: it.key, name: it.name, ...part, ...jpg });
          }
        } catch (e) { throw new Error('Lámina ' + (i + 1) + ' · ' + e.message); }
      } else previews.push(it);
      body.items.push(part);
    }
    if (kind === 'reel') {
      if (options.audioName) body.audioName = options.audioName.trim();
      if (cover) {
        setBusy('Preparando portada…');
        const jpg = await send(cover, '9:16');
        body.coverFile = jpg.file;
        previews.unshift({ key: 'cover', name: 'Portada', ...jpg });
      } else {
        body.thumbOffsetSec = thumbSec;
        if (Number.isFinite(duration)) body.duration = duration;
      }
    }
    return { body: kind === 'reel' ? withReelAudience(body, graduation, shareToFeed) : body, previews };
  }

  function reset() {
    items.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    setItems([]);
    bind({});
    setCaption('');
    setThumbSec('');
    setCover(null); setGraduation(''); setFrame('4:5'); setOptions({});
    setWhen('now');
    setRule(newRule());
    setShareToFeed(true);
    setLinkOpen(false);
    setLink('');
    go(0);
  }

  async function verify(body) {
    setBusy('Revisando…');
    const r = await api.publishCheck(body);
    if (body.kind === 'reel' && !matchesReelAudience(body, r.post)) throw new Error('El servidor no confirmó la audiencia elegida. Revisa el reel antes de publicar.');
    if (body.coverFile && r.post.coverFile !== body.coverFile) throw new Error('El servidor no confirmó la portada.');
    if (body.automation && !r.post.automation) throw new Error('El servidor todavía no admite el envío al publicar. Actualízalo o desactiva la automatización.');
    return r;
  }

  async function check(prepared) {
    setBusy('Revisando…');
    setError('');
    if (!prepared) setResult(null);
    try {
      const { body, previews } = prepared || await prepare();
      const r = await verify(body);
      if (!prepared) go(2);
      setResult({ kind: 'check', body, campaign: r.post.campaign, previews, warning: r.automationWarning, limit: r.limit, at: r.post.scheduledAt, now: r.post.now });
    } catch (e) {
      if (prepared) go(0);
      else discard(generated.current);
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  const trialAction = when === 'now' ? 'Publicar reel de prueba' : 'Programar reel de prueba';

  async function submit() {
    const direct = step === 0 && trial;
    if (busy || submitting.current || (!direct && (result?.kind !== 'check' || result.checkingAudience))) return;
    const target = me?.username ? `@${me.username}` : 'tu cuenta';
    const automation = !direct && result.body.automation;
    const live = automation && !rule.dryRun;
    const timing = when === 'now' ? 'ahora' : direct ? at.replace('T', ' a las ') + ' (' + tz + ')' : fmtWhen(result.at, tz);
    if ((when === 'now' || live || trial) && !(await confirm({
      title: trial ? '¿Confirmar reel de prueba?' : when === 'now' ? '¿Publicar ahora?' : '¿Programar con envío real?',
      description: `Se publicará en ${target} ${timing}. ${trial
        ? 'Es una publicación real que no va directamente al feed. ' + (graduation === 'MANUAL'
          ? 'Tú decides en Instagram si la compartes con tus seguidores.'
          : 'Instagram podrá compartirla con tus seguidores según su rendimiento.')
        : kind === 'reel' ? (shareToFeed ? 'Se compartirá también en el feed.' : 'Se publicará solo en Reels.') : ''}${live ? ' Se responderá automáticamente a los comentarios que coincidan.' : automation ? ' Las respuestas solo se simularán.' : ''}`,
      confirmLabel: trial ? trialAction : when === 'now' ? 'Publicar' : 'Programar',
    }))) return;
    setBusy('submit');
    setError('');
    try {
      // La vía directa conserva las mismas validaciones sin cambiar de pantalla.
      const body = direct ? (await prepare()).body : result.body;
      if (direct) {
        await verify(body);
        if (!mounted.current) return;
        setBusy('submit');
      }
      submitting.current = true;
      const r = await api.publishCreate(body);
      generated.current = [];
      // Los archivos ya pertenecen a la publicación: no se borran al limpiar el formulario.
      reset();
      setResult({ kind: 'done', post: r.post });
      onCreated();
    } catch (e) {
      setError(e.message);
    } finally {
      if (direct) discard(generated.current);
      submitting.current = false;
      setBusy('');
    }
  }

  const changeKind = (next) => {
    setKind(next);
    if (next === 'story' || (next === 'reel' && graduation)) setRule(newRule());
    setResult(null);
    setError('');
  };

  const reelAudience = kind === 'reel' && <ReelAudience graduation={graduation} shareToFeed={shareToFeed}
    change={changeAudience} disabled={Boolean(busy)} />;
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
      <CardContent className="grid min-w-0 gap-6">
        {result?.kind === 'done' && <Outcome navigate={navigate} post={[...info.scheduled, ...info.history].find((x) => x.id === result.post.id) || result.post} tz={tz} onAction={onAction} busy={actionBusy} />}
        <Library network="instagram" onCreated={onCreated} binding={binding} bind={bind} lock={setBusy} reviewing={step === 2}
          apply={({ caption, prefs }) => {
            if (caption) setCaption(caption);
            if (prefs && !skipAutomation) {
              const defaults = newRule();
              setRule({ ...defaults, enabled: true, dryRun: true, prefs: { ...defaults.prefs, ...prefs } });
            }
            go(0);
          }}
          items={items} draft={{ kind, caption, thumbSec, when, at, shareToFeed, rule, graduation, frame, options,
          cover: cover && { original: cover.original, crop: cover.crop }, edits: items.map(({ crop, altText, tags }) => ({ crop, altText, tags })) }}
          feedPreview={items[0] && <MediaPreview grid item={(kind === 'reel' && cover) || items[0]} frame={photoPost ? frame : '9:16'} thumbSec={kind === 'reel' ? thumbSec : undefined} />}
          busy={Boolean(busy) || uploading} pick={(file) => { go(0); addFiles([file]); }}
          restore={({ draft, files }) => {
            items.forEach((item) => removeItem(item, { silent: true }));
            setKind(draft.kind); setCaption(draft.caption); setThumbSec(draft.thumbSec); setShareToFeed(draft.shareToFeed !== false);
            setWhen(draft.when); setAt(draft.at);
            setRule({ ...newRule(), ...draft.rule, dryRun: true });
            setGraduation(draft.graduation || ''); setFrame(draft.frame || '4:5'); setOptions(draft.options || {});
            readCover(draft.cover?.original, draft.cover?.crop);
            go(0); addFiles(files, draft.kind, draft.edits);
          }} />
        <PublishSteps step={step} skipAutomation={skipAutomation} go={go} busy={Boolean(busy)} />
        {step === 0 && (
          <fieldset className="grid min-w-0 gap-6" disabled={Boolean(busy)}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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

            <div className={cn('grid min-w-0 items-start gap-6', kind !== 'story' && 'lg:grid-cols-2')}>
              <div
                className="grid min-w-0 gap-4"
                onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy && e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
              >
                {items.length && kind === 'story' ? items.map((it) => (
                  <div key={it.key} className="flex min-w-0 items-center gap-2">
                    <Thumb item={it} /><span className="min-w-0 flex-1 truncate">{it.name}</span>
                    <Button variant="ghost" size="icon" aria-label={'Quitar ' + it.name} onClick={() => removeItem(it)}><X /></Button>
                  </div>
                )) : items.length ? (
                  <MediaEditor key={kind} items={items} index={index} select={select} kind={kind} remove={removeItem} move={move}
                    frame={frame} setFrame={setFrame} thumbSec={thumbSec} cover={cover} />
                ) : (
                  <Empty className={cn('border border-dashed', drag && 'border-primary')}>
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Upload /></EmptyMedia>
                      <EmptyTitle>Elige {kind === 'carousel' ? 'las fotos o videos' : kind === 'reel' ? 'el video' : kind === 'image' ? 'la foto' : 'la foto o el video'}</EmptyTitle>
                      <EmptyDescription>O arrástralo aquí.</EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                      {fileButton}
                      {!linkOpen && <Button variant="ghost" onClick={() => setLinkOpen(true)}>Usar un enlace</Button>}
                    </EmptyContent>
                  </Empty>
                )}
                {(items.length > 0 || linkOpen) && <div className="flex flex-wrap items-center gap-2">
                  {items.length > 0 && fileButton}
                  {kind === 'reel' && items[0]?.original && Number.isFinite(duration) && duration >= 3 &&
                    <VideoEditor key={items[0].key} item={items[0]} apply={(file) => { setThumbSec(''); addFiles([file]); }} />}
                  <Button variant="ghost" onClick={() => setLinkOpen((o) => !o)}>{linkOpen ? 'Cerrar enlace' : 'Usar un enlace'}</Button>
                </div>}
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

              <div className="grid min-w-0 gap-6">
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

                {reelAudience && <div className="border-t pt-5">{reelAudience}</div>}
                {kind === 'reel' && <div className="border-t pt-5"><ReelSettings {...{ thumbSec, setThumbSec, duration, cover, readCover }} hasVideo={items.length > 0} /></div>}
                {items.length > 0 && kind !== 'story' && (
                  <MediaAdjustments items={items} index={index} kind={kind} patch={patch} cover={cover} setCover={setCover} frame={frame}
                    applyAll={(crop) => setItems((list) => list.map((it) => it.original && it.type === 'image' ? { ...it, crop } : it))} />
                )}
                {kind !== 'story' && <ExtraOptions kind={kind} options={options} setOptions={setOptions} />}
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
              </div>
            </div>
            {problems.length > 0 && (
              <ErrorAlert title="Revisa la publicación">
                <ul className="m-0 list-disc pl-4">{problems.map((pr) => <li key={pr}>{pr}</li>)}</ul>
              </ErrorAlert>
            )}
          </fieldset>
        )}
        {step === 1 && <PublishAutomation account={me?.username} rule={rule} setRule={setRule} messages={messages} busy={Boolean(busy)} />}
        {step === 2 && (
          <>
            {result.campaign && <p className="text-sm font-medium">Campaña · {result.campaign.name}</p>}
            {reelAudience && <div className="rounded-xl border p-4">{reelAudience}</div>}
            <PublishReview account={me?.username} kind={kind} label={k.label} items={result.previews} body={result.body} caption={caption}
              shareToFeed={shareToFeed} thumbSec={thumbSec} rule={rule} messages={messages} go={go} busy={Boolean(busy)}
              timing={result.now ? 'Ahora' : `${fmtWhen(result.at, tz)} · ${tz === 'America/Santiago' ? 'Chile' : tz}`} />
            {result.warning && <Notice title="Sin cupo para el envío automático">{result.warning} Si sigue sin cupo al publicar, podrás reintentar el envío en Programadas.</Notice>}
            <p className="text-xs text-muted-foreground" role="status">
              {result.checkingAudience ? 'Verificando la audiencia elegida…' : 'Revisión completa. Aún no se ha publicado nada.'}
              {result.limit?.total ? ` Llevas ${result.limit.used} de ${result.limit.total} publicaciones por API en las últimas 24 h.` : ''}
            </p>
          </>
        )}
        <ErrorAlert>{error}</ErrorAlert>
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2 border-t pt-4">
        {step > 0 && <Button variant="ghost" className="mr-auto" disabled={Boolean(busy)} onClick={() => go(skipAutomation ? 0 : step - 1)}><ArrowLeft />Atrás</Button>}
        {uploading && <span className="text-sm text-muted-foreground">Espera a que terminen de subir los archivos.</span>}
        {step === 0 && trial ? <>
          <Button variant="outline" onClick={() => check()} disabled={!ready || Boolean(busy) || (when === 'later' && !at)}>Revisar sin publicar</Button>
          <Button onClick={submit} disabled={!ready || Boolean(busy) || (when === 'later' && !at)}>
            {busy === 'submit' ? 'Guardando…' : busy || trialAction}
          </Button>
        </> : step === 0 && !skipAutomation ? (
          <Button onClick={() => go(1)} disabled={!ready || Boolean(busy) || (when === 'later' && !at)}>Continuar <ArrowRight /></Button>
        ) : step < 2 ? (
          <Button onClick={() => check()} disabled={!ready || Boolean(busy) || (when === 'later' && !at) || (!skipAutomation && rule.enabled && Boolean(messages.error))}>
            {busy ? busy : step === 1 && !rule.enabled ? 'Omitir y revisar' : 'Revisar sin publicar'} <ArrowRight />
          </Button>
        ) : (
          <Button onClick={submit} disabled={Boolean(busy || result.checkingAudience)}>
            {busy === 'submit' ? 'Guardando…' : busy || (trial ? trialAction : when === 'now' ? 'Publicar ahora' : 'Programar')}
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
          const first = p.coverFile ? { file: p.coverFile, type: 'image' } : p.items?.[0];
          const state = <Badge variant={p.status === 'failed' || p.status === 'missed' ? 'destructive' : p.status === 'published' ? 'default' : p.status === 'canceled' ? 'outline' : 'secondary'}>{STATUS[p.status] || p.status}</Badge>;
          const whenText = p.status === 'scheduled' ? `${fmtWhen(p.scheduledAt, tz)} · ${fromNow(p.scheduledAt)}` : fmtWhen(p.doneAt || p.scheduledAt, tz);
          return (
            <TableRow key={p.id} id={"post-" + p.id} className={target?.id === p.id ? "bg-sidebar-accent" : ""}>
              <TableCell className="max-w-0 w-full whitespace-normal wrap-anywhere">
                <div className="flex items-center gap-3">
                  {first ? <Thumb item={p.status === 'published' || p.status === 'canceled' ? { type: p.thumb ? 'image' : first.type, url: p.thumb || first.url } : first} /> : <div className="size-12 shrink-0 rounded-md bg-muted" />}
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.caption ? p.caption.replace(/\s*\n+\s*/g, ' · ') : p.kind === 'story' ? 'Historia (sin texto)' : 'Sin descripción'}</div>
                    <div className="text-xs text-muted-foreground">{NETWORK_LABEL[netOf(p)]} · {KIND_LABEL[p.kind]}{p.graduation && (p.graduation === 'MANUAL' ? ' de prueba · Manual' : ' de prueba · Por rendimiento')}{p.kind === 'carousel' ? ` · ${p.items.length}` : ''}</div>
                    {p.campaign && <div className="truncate text-xs text-muted-foreground">Campaña · {p.campaign.name}</div>}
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
    if (target?.network) return target.network;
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
    const t = setInterval(() => { if (!document.hidden) load(); }, soon ? 3000 : 30000);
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
          {plan.post.graduation && <p className="text-sm">Reel de prueba · {plan.post.graduation === 'MANUAL' ? 'Decisión manual' : 'Según rendimiento'}</p>}
          <label className="grid gap-2 text-sm">Fecha y hora · {zone}
            <Input type="datetime-local" disabled={busy} value={plan.at} onChange={(e) => setPlan({ ...plan, at: e.target.value })} />
          </label>
          <ErrorAlert>{planError}</ErrorAlert>
          <Button disabled={busy || !plan.at} onClick={schedule}>{plan.action === 'duplicate' ? 'Programar copia' : 'Guardar nueva fecha'}</Button>
        </SheetContent>
      </Sheet>}
      {part === 'new' && target?.campaignId && <Button variant="ghost" size="sm" onClick={() => go('lanzamientos', { target: { id: target.campaignId } })}>
        <ArrowLeft />Volver a la sala de lanzamiento
      </Button>}
      {part !== 'scheduled' && (
        <Tabs value={network} onValueChange={setNetwork} className="mt-4">
          <TabsList variant="line" aria-label="Dónde publicar">
            <TabsTrigger value="instagram">Instagram</TabsTrigger>
            <TabsTrigger value="tiktok">TikTok</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {part === 'new' && <ErrorAlert>{error}</ErrorAlert>}
      {part !== 'scheduled' && network === 'instagram' && <Composer target={target} navigate={go} me={me} info={info} onAction={onAction} actionBusy={busy} onCreated={() => { load(); onCreated?.(); }} />}
      {part !== 'scheduled' && network === 'tiktok' && <TikTokComposer target={target} info={info} onCreated={() => { load(); onCreated?.(); }} />}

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
