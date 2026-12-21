import { useEffect, useMemo, useRef, useState } from 'react';
import { api, apiServer, uploadFile } from './api.js';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Panel } from '@/components/panel';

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
  if (!src || broken) return <div className="pub-thumb empty">{item.type === 'video' ? '▶' : '▢'}</div>;
  return item.type === 'video'
    ? <video className="pub-thumb" src={src} muted playsInline preload="metadata" onError={() => setBroken(true)} />
    : <img className="pub-thumb" src={src} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

// Qué pasó con lo que se acaba de publicar o programar (se actualiza con la lista).
function Outcome({ post, tz }) {
  if (post.status === 'published') {
    return <p className="pub-ok" role="status">Publicada. {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer">Ver en Instagram ↗</a>}</p>;
  }
  if (post.status === 'failed' || post.status === 'missed') {
    return <p className="error" role="alert">No se pudo publicar: {post.error} Abajo, en el historial, puedes reintentar.</p>;
  }
  if (post.status === 'canceled') return null;
  if (post.status === 'publishing' || Date.parse(post.scheduledAt) <= Date.now() + 60 * 1000) {
    return <p className="pub-ok" role="status">Publicando…{post.step ? ` ${post.step}.` : ''}</p>;
  }
  return <p className="pub-ok" role="status">Listo, quedó programada para el {fmtWhen(post.scheduledAt, tz)}. La ves en Crear › Programadas y puedes cancelarla hasta esa hora.</p>;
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
    if (when === 'now' && !window.confirm(`Se publicará ${kind === 'story' ? 'una historia' : `este ${KIND_LABEL[kind].toLowerCase()}`} ahora en ${target}. ¿Seguir?`)) return;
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

  return (
    <Panel className="pub-composer">
      <div className="section-head">
        <h2>Nueva publicación</h2>
        <span className="muted">Se publica en {me?.username ? `@${me.username}` : 'tu cuenta'}</span>
      </div>

      <Tabs value={kind} onValueChange={changeKind} className="my-1">
        <TabsList aria-label="Qué vas a publicar" className="w-full sm:w-fit">
          {Object.entries(KINDS).map(([key, v]) => (
            <TabsTrigger key={key} value={key} className="sm:px-4">{v.label}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <p className="muted">{k.hint}</p>
      {kind === 'story' && (
        <p className="banner">Por la API de Instagram las historias salen sin texto, stickers, música ni enlaces. Si quieres texto, ponlo en la imagen o el video antes de subirlo.</p>
      )}
      {!info.publicUrl && (
        <p className="banner">Para subir archivos falta <code>PUBLIC_URL</code> en el servidor (la dirección pública de la app; Meta descarga los archivos desde ahí). Mientras tanto puedes usar un enlace https.</p>
      )}

      <div
        className={`pub-drop${drag ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
      >
        {items.length > 0 && (
          <ol className="pub-items">
            {items.map((it, i) => (
              <li key={it.key} className={it.status === 'error' ? 'bad' : ''}>
                <Thumb item={it} />
                {it.status === 'uploading' && (
                  <div className="pub-progress" role="progressbar" aria-valuenow={Math.round((it.progress || 0) * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${Math.round((it.progress || 0) * 100)}%` }} />
                  </div>
                )}
                <div className="pub-item-meta small">
                  {kind === 'carousel' && <strong>{i + 1}</strong>}
                  <span className="pub-item-name" title={it.name}>{it.name}</span>
                  {it.status === 'uploading' && <span className="muted">Subiendo {Math.round((it.progress || 0) * 100)}%</span>}
                  {it.converted && <span className="muted">Convertida a JPG</span>}
                  {it.duration > 0 && <span className="muted">{Math.round(it.duration)} s</span>}
                </div>
                <div className="pub-item-actions">
                  {kind === 'carousel' && <Button
                    variant="outline"
                    title="Mover antes"
                    aria-label="Mover antes"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}>←</Button>}
                  {kind === 'carousel' && <Button
                    variant="outline"
                    title="Mover después"
                    aria-label="Mover después"
                    onClick={() => move(i, 1)}
                    disabled={i === items.length - 1}>→</Button>}
                  <Button
                    variant="outline"
                    title="Quitar"
                    aria-label={`Quitar ${it.name}`}
                    onClick={() => removeItem(it)}>✕</Button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div className="pub-drop-actions">
          <label className="button file">
            {items.length && !k.multiple ? 'Cambiar archivo' : items.length ? 'Agregar más' : 'Elegir archivo'}
            <input ref={fileInput} type="file" accept={k.accept} multiple={Boolean(k.multiple)} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <span className="muted small pub-drop-hint">o arrástralo aquí</span>
          <Button
            variant="link"
            onClick={() => setLinkOpen((o) => !o)}
            className="h-auto p-0 text-xs">{linkOpen ? 'Cerrar' : 'Usar un enlace'}</Button>
        </div>
        {linkOpen && (
          <div className="pub-link">
            <Input type="text" inputMode="url" placeholder="https://…/foto.jpg" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLink()} aria-label="Enlace al archivo" />
            {kind !== 'reel' && kind !== 'image' && (
              <select value={linkType} onChange={(e) => setLinkType(e.target.value)} aria-label="Tipo de archivo del enlace">
                <option value="image">Foto (JPG)</option>
                <option value="video">Video</option>
              </select>
            )}
            <Button variant="outline" onClick={addLink} disabled={!link.trim()}>Agregar</Button>
          </div>
        )}
      </div>

      {kind !== 'story' && (
        <label className="field">
          <span className="field-head">
            Descripción
            <span className={`muted small${caption.length > MAX_CAPTION || hashtags(caption) > 30 ? ' over' : ''}`}>
              {caption.length}/{MAX_CAPTION} · {hashtags(caption)}/30 hashtags
            </span>
          </span>
          <Textarea rows={5} value={caption} placeholder="Escribe la descripción. La primera línea es la que se ve sin tocar «más»." onChange={(e) => setCaption(e.target.value)} />
        </label>
      )}

      {kind === 'reel' && (
        <div className="actions pub-opts">
          <label className="check">
            <input type="checkbox" checked={shareToFeed} onChange={(e) => setShareToFeed(e.target.checked)} />
            Mostrar también en tu feed
          </label>
          <label className="check">
            Portada en el segundo <span className="muted small">(opcional)</span>
            <Input type="number" min="0" step="0.5" className="pub-num ml-1 inline-flex h-8 w-20" value={thumbSec} placeholder="0" onChange={(e) => setThumbSec(e.target.value)} />
          </label>
        </div>
      )}

      <fieldset className="pub-when">
        <legend>Cuándo</legend>
        <label className="check">
          <input type="radio" name="pub-when" checked={when === 'now'} onChange={() => setWhen('now')} />
          Publicar ahora
        </label>
        <label className="check">
          <input type="radio" name="pub-when" checked={when === 'later'} onChange={() => setWhen('later')} />
          Programar
        </label>
        {when === 'later' && (
          <label className="check pub-at">
            <Input type="datetime-local" value={at} min={localInput(Date.now(), tz)} onChange={(e) => setAt(e.target.value)} aria-label="Día y hora" />
            <span className="muted small">hora de {tz === 'America/Santiago' ? 'Chile' : tz}</span>
          </label>
        )}
      </fieldset>

      {problems.length > 0 && (
        <ul className="error pub-problems">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {result?.kind === 'check' && (
        <p className="banner">
          Todo en orden: Meta debería aceptarla. {result.now ? 'Se publicaría ahora' : `Se publicaría el ${fmtWhen(result.at, tz)}`}.
          {result.limit?.total ? ` Llevas ${result.limit.used} de ${result.limit.total} publicaciones por API en las últimas 24 h.` : ''} No se publicó nada.
        </p>
      )}
      {result?.kind === 'done' && <Outcome post={[...info.scheduled, ...info.history].find((x) => x.id === result.post.id) || result.post} tz={tz} />}

      <div className="actions pub-submit">
        <Button variant="outline" onClick={check} disabled={!ready || Boolean(busy)}>{busy === 'check' ? 'Revisando…' : 'Revisar sin publicar'}</Button>
        <Button onClick={submit} disabled={!ready || Boolean(busy)}>
          {busy === 'submit' ? 'Guardando…' : when === 'now' ? 'Publicar ahora' : 'Programar'}
        </Button>
        {uploading && <span className="muted small">Espera a que terminen de subir los archivos.</span>}
        {!items.length && <span className="muted small">Primero elige {kind === 'carousel' ? 'las fotos o videos' : kind === 'reel' ? 'el video' : kind === 'image' ? 'la foto' : 'la foto o el video'}.</span>}
      </div>
    </Panel>
  );
}

function PostRow({ p, tz, onAction, busy }) {
  const first = p.items?.[0];
  return (
    <li className="pub-post">
      {first ? <Thumb item={p.status === 'published' || p.status === 'canceled' ? { type: p.thumb ? 'image' : first.type, url: p.thumb || first.url } : first} /> : <div className="pub-thumb empty" />}
      <div className="pub-post-body">
        <div className="pub-post-head">
          <span className="chip">{KIND_LABEL[p.kind]}{p.kind === 'carousel' ? ` · ${p.items.length}` : ''}</span>
          <span className={`pub-status ${p.status}`}>{STATUS[p.status] || p.status}</span>
          <span className="muted small">
            {p.status === 'scheduled' ? `${fmtWhen(p.scheduledAt, tz)} · ${fromNow(p.scheduledAt)}` : fmtWhen(p.doneAt || p.scheduledAt, tz)}
          </span>
        </div>
        <p className="pub-caption">{p.caption ? p.caption.replace(/\s*\n+\s*/g, ' · ').slice(0, 160) : <span className="muted">{p.kind === 'story' ? 'Historia (sin texto)' : 'Sin descripción'}</span>}</p>
        {p.status === 'publishing' && p.step && <p className="muted small">{p.step}</p>}
        {p.error && <p className={p.status === 'scheduled' ? 'muted small' : 'error small'}>{p.error}</p>}
        <div className="pub-post-actions">
          {p.permalink && <a href={p.permalink} target="_blank" rel="noreferrer">Ver en Instagram ↗</a>}
          {(p.status === 'failed' || p.status === 'missed') && <Button variant="outline" onClick={() => onAction('retry', p)} disabled={busy}>Reintentar</Button>}
          {p.status === 'scheduled' && <Button variant="outline" onClick={() => onAction('cancel', p)} disabled={busy}>Cancelar</Button>}
          {(p.status === 'failed' || p.status === 'missed') && <Button variant="outline" onClick={() => onAction('cancel', p)} disabled={busy}>Descartar</Button>}
        </div>
      </div>
    </li>
  );
}

// part: 'new' (solo el formulario), 'scheduled' (programadas e historial) o nada (todo, como antes).
export default function Publish({ me, part, onCreated }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = () => api.publishList().then((d) => { setInfo(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  // Mientras algo se publica o está por salir, se actualiza seguido; si no, cada 30 s.
  const soon = info?.scheduled.some((p) => p.status === 'publishing' || Date.parse(p.scheduledAt) - Date.now() < 2 * 60 * 1000);
  useEffect(() => {
    const t = setInterval(load, soon ? 3000 : 30000);
    return () => clearInterval(t);
  }, [soon]);

  async function onAction(action, p) {
    if (action === 'cancel' && p.status === 'scheduled' && !window.confirm(`¿Cancelar ${p.kind === 'story' ? 'la historia' : `el ${KIND_LABEL[p.kind].toLowerCase()}`} programado para el ${fmtWhen(p.scheduledAt, info.timeZone)}?`)) return;
    if (action === 'retry' && !window.confirm(p.error?.includes('Revisa en Instagram')
      ? 'Puede que ya se haya publicado. Revísalo en Instagram antes: si ya salió, quedaría repetida. ¿Publicar de nuevo?'
      : '¿Publicarla ahora?')) return;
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
    return <Panel>{error ? <p className="error">{error}</p> : <p className="muted">Cargando…</p>}</Panel>;
  }
  const history = showAll ? info.history : info.history.slice(0, 8);

  return (
    <>
      {part !== 'scheduled' && <Composer me={me} info={info} onCreated={() => { load(); onCreated?.(); }} />}

      {part !== 'new' && <Panel>
        <div className="section-head">
          <h2>Programadas {info.scheduled.length > 0 && <span className="muted">({info.scheduled.length})</span>}</h2>
          <span className="muted small">Hora de {info.timeZone === 'America/Santiago' ? 'Chile' : info.timeZone}</span>
        </div>
        {error && <p className="error">{error}</p>}
        {info.scheduled.length === 0
          ? <p className="muted">No tienes publicaciones programadas.</p>
          : <ul className="pub-list">{info.scheduled.map((p) => <PostRow key={p.id} p={p} tz={info.timeZone} onAction={onAction} busy={busy} />)}</ul>}
      </Panel>}

      {part !== 'new' && info.history.length > 0 && (
        <Panel>
          <h2>Historial</h2>
          <ul className="pub-list">{history.map((p) => <PostRow key={p.id} p={p} tz={info.timeZone} onAction={onAction} busy={busy} />)}</ul>
          {info.history.length > 8 && <Button
            variant="link"
            onClick={() => setShowAll((s) => !s)}
            className="h-auto p-0 text-xs">{showAll ? 'Ver menos' : `Ver las ${info.history.length}`}</Button>}
        </Panel>
      )}
    </>
  );
}
