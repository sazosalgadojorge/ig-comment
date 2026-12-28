import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Clapperboard, FlaskConical, RotateCcw, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { selectClass } from './Views';
import { Thumb, thumbOf } from './publishShared';
import { defaultCrop, frames, paint, rect } from './lib/framing';

function Choices({ options, value, label, change }) {
  return <div role="group" aria-label={label} className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
    {options.map(([id, text]) => <Button type="button" size="sm" variant="ghost" key={id}
      aria-pressed={value === id} className="aria-pressed:bg-background aria-pressed:shadow-sm"
      onClick={() => change(id)}>{text}</Button>)}
  </div>;
}

function CanvasPhoto({ item, frame }) {
  const canvas = useRef(null);
  const [image, setImage] = useState(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => setImage(img);
    img.src = item.preview;
    return () => { img.onload = null; };
  }, [item.preview]);
  useEffect(() => {
    if (image) paint(canvas.current, image, frame, item.crop, 0.5);
  }, [image, frame, item.crop]);
  return <canvas className="size-full object-cover" aria-label={item.altText || item.name} ref={canvas} />;
}

export function MediaPreview({ item, frame, thumbSec, grid = false }) {
  const video = useRef(null);
  const src = thumbOf(item);
  const [w, h] = frames[frame];
  function seek() {
    const v = video.current;
    if (v && thumbSec != null && v.readyState && Number(thumbSec) < v.duration) {
      v.pause();
      v.currentTime = Number(thumbSec);
    }
  }
  useEffect(seek, [thumbSec, src]);
  return <div className="relative mx-auto w-full overflow-hidden bg-muted"
    style={grid ? { aspectRatio: '3/4' } : { aspectRatio: w / h, maxWidth: Math.min(540, 410 * w / h) }}>
    {src && (item.type === 'video'
      ? <video className="size-full object-cover" controls={!grid} muted playsInline src={src} ref={video} onLoadedMetadata={seek} />
      : item.original && item.width ? <CanvasPhoto key={item.key} item={item} frame={frame} />
      : <img className="size-full object-cover" src={src} alt={item.altText || item.name} />)}
  </div>;
}

function Slider({ label, value, min = 0, max = 100, step = 1, change }) {
  return <label className="flex items-center gap-3 text-sm">
    <span className="w-20">{label}</span>
    <input type="range" className="min-w-0 flex-1 accent-primary" min={min} max={max} step={step} value={value} onChange={(e) => change(Number(e.target.value))} />
    <span className="w-12 text-right text-xs tabular-nums">{min === 1 ? value + '×' : value + '%'}</span>
  </label>;
}

function CropControls({ item, frame, update, applyAll }) {
  const crop = item.crop || defaultCrop;
  const set = (change) => update({ ...crop, ...change });
  const [w, h] = frames[frame];
  const [, , dw, dh] = rect(item.width, item.height, frame, crop);
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Choices label="Encuadre" options={[[true, 'Ajustar sin cortar'], [false, 'Rellenar']]} value={crop.fit}
        change={(fit) => set({ fit, x: 50, y: 50, zoom: 1 })} />
      <Button size="icon-sm" variant="ghost" aria-label="Restablecer encuadre" title="Restablecer encuadre" onClick={() => update(defaultCrop)}><RotateCcw /></Button>
    </div>
    {crop.fit ? <label className="flex items-center gap-2">Fondo
      <input type="color" className="h-8 w-12 cursor-pointer rounded" value={crop.background} onChange={(e) => set({ background: e.target.value })} />
      <span className="text-xs text-muted-foreground">{crop.background}</span>
    </label> : <>
      <Slider label="Zoom" value={crop.zoom} min={1} max={3} step={0.01} change={(zoom) => set({ zoom })} />
      {dw > w + 0.01 && <Slider label="Horizontal" value={crop.x} change={(x) => set({ x })} />}
      {dh > h + 0.01 && <Slider label="Vertical" value={crop.y} change={(y) => set({ y })} />}
    </>}
    {applyAll && <Button size="sm" className="justify-self-start" variant="outline" onClick={() => applyAll(crop)}>Aplicar a todas las fotos</Button>}
  </div>;
}

function Tags({ item, update }) {
  const tags = item.tags || [];
  const set = (i, change) => update(tags.map((t, j) => j === i ? { ...t, ...change } : t));
  const image = item.type === 'image';
  return <div className="grid min-w-0 gap-2">
    {tags.map((tag, i) => <div key={i} className="flex flex-wrap items-center gap-2">
      <Input className="min-w-24 flex-1" placeholder="@usuario" aria-label={'Cuenta etiquetada ' + (i + 1)} value={tag.username}
        onChange={(e) => set(i, { username: e.target.value.replace(/^@/, '') })} />
      {image && ['x', 'y'].map((axis) => <label className="flex items-center gap-1 text-xs" key={axis}>
        {axis.toUpperCase()} %
        <Input className="w-16 px-1" type="number" min={0} max={100} value={Math.round(tag[axis] * 100)}
          onChange={(e) => set(i, { [axis]: Math.max(0, Math.min(100, Number(e.target.value))) / 100 })} />
      </label>)}
      <Button size="icon-sm" variant="ghost" aria-label="Eliminar etiqueta" onClick={() => update(tags.filter((_, j) => i !== j))}><X /></Button>
    </div>)}
    {image && tags.length > 0 && <p className="text-xs text-muted-foreground">Posición en la foto final, desde la izquierda (X) y desde arriba (Y).</p>}
    <Button size="sm" variant="outline" className="justify-self-start" onClick={() => update([...tags, { username: '', ...(image && { x: 0.5, y: 0.5 }) }])}>Etiquetar cuenta</Button>
  </div>;
}

export function MediaEditor({ items, index, select, kind, frame, setFrame, move, remove, thumbSec, cover }) {
  const [grid, showGrid] = useState(false);
  const touch = useRef(null);
  const strip = useRef(null);
  useEffect(() => {
    const list = strip.current;
    const thumb = list?.children[index];
    if (!thumb) return;
    const dx = thumb.getBoundingClientRect().left - list.getBoundingClientRect().left;
    if (dx < 0 || dx + thumb.offsetWidth > list.clientWidth) list.scrollLeft += dx - list.clientWidth / 2 + thumb.offsetWidth / 2;
  }, [index]);
  const item = items[index];
  const carousel = kind === 'carousel';
  const photoPost = carousel || kind === 'image';
  const reel = kind === 'reel';
  const custom = reel && cover;
  const preview = custom || item;
  const ratio = photoPost ? frame : '9:16';
  const choose = (i) => { if (items[i]) select(items[i].key); };
  return <div className="grid min-w-0 gap-3 text-sm">
    {reel && <Choices label="Vista de portada" value={grid} change={showGrid} options={[[false, 'Reel 9:16'], [true, 'Cuadrícula 3:4']]} />}
    {photoPost && <div className="flex flex-wrap items-center justify-between gap-2">
      <Choices label="Marco común" value={frame} change={setFrame} options={['4:5', '1:1', '1,91:1'].map((v) => [v, v])} />
      <span className="text-xs text-muted-foreground">{frames[frame].join(' × ')} px</span>
    </div>}
    <div className="relative overflow-hidden rounded-xl border bg-muted/50"
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0].clientX - touch.current;
        if (carousel && Math.abs(dx) > 50) choose(index + (dx > 0 ? -1 : 1));
      }}>
      <div className={reel && grid ? 'mx-auto max-w-[308px]' : ''}>
        <MediaPreview item={preview} frame={ratio} grid={reel && grid} thumbSec={reel ? thumbSec : undefined} />
      </div>
      {carousel && items.length > 1 && <>
        <Button className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full" variant="outline" size="icon-sm" aria-label="Lámina anterior" disabled={!index} onClick={() => choose(index - 1)}><ChevronLeft /></Button>
        <Button className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full" variant="outline" size="icon-sm" aria-label="Lámina siguiente" disabled={index === items.length - 1} onClick={() => choose(index + 1)}><ChevronRight /></Button>
      </>}
    </div>
    {reel && grid && <p className="text-xs text-muted-foreground">Recorte aproximado si el reel aparece en tu perfil.</p>}
    {carousel && <div ref={strip} className="flex min-w-0 gap-2 overflow-x-auto p-1">
      {items.map((it, i) => <button key={it.key} type="button" draggable aria-label={'Lámina ' + (i + 1) + ' · ' + it.name}
        aria-pressed={i === index} className="relative shrink-0 rounded-md aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2"
        onClick={() => choose(i)} onDragStart={(e) => e.dataTransfer.setData('application/x-slide', it.key)}
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onDrop={(e) => {
          const from = items.findIndex((v) => v.key === e.dataTransfer.getData('application/x-slide'));
          if (from < 0) return;
          e.preventDefault(); e.stopPropagation(); choose(from); move(from, i);
        }}>
        <Thumb item={it} />
        {it.type === 'video' && <span className="absolute inset-x-0 bottom-0 rounded-b bg-black/70 text-[10px] text-white">Video</span>}
        <span className="absolute top-0 left-0 rounded bg-black/75 px-1 text-xs text-white">{i + 1}{it.status === 'error' && ' !'}</span>
      </button>)}
    </div>}
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <span className="min-w-16 flex-1 truncate" title={item.name}>{carousel && (index + 1) + '/' + items.length + ' · '}{item.name}</span>
      {carousel && <>
        <Button variant="ghost" size="xs" disabled={!index} onClick={() => move(index, 0)}>{index ? 'Hacer portada' : 'Portada'}</Button>
        <Button size="icon-sm" variant="ghost" aria-label="Mover antes" disabled={!index} onClick={() => move(index, index - 1)}><ArrowLeft /></Button>
        <Button size="icon-sm" variant="ghost" aria-label="Mover después" disabled={index === items.length - 1} onClick={() => { select(item.key); move(index, index + 1); }}><ArrowRight /></Button>
      </>}
      <Button size="icon-sm" variant="ghost" aria-label={'Quitar ' + item.name} onClick={() => remove(item)}><X /></Button>
    </div>
    {item.status === 'uploading' && <Progress aria-label="Preparando archivo" value={Math.round(item.progress * 100)} />}
    {custom && <p className="text-xs text-muted-foreground">Portada personalizada · 1080 × 1920 px</p>}
  </div>;
}

export function MediaAdjustments({ items, index, kind, frame, cover, setCover, patch, applyAll }) {
  const item = items[index];
  const carousel = kind === 'carousel';
  const photoPost = carousel || kind === 'image';
  const custom = kind === 'reel' && cover;
  const update = (values) => patch(item.key, values);
  return <div className="grid min-w-0 gap-3 border-b pb-4 text-sm">
    {photoPost && <h3 className="font-medium">{carousel ? 'Lámina ' + (index + 1) + ' de ' + items.length : 'Ajustes de la foto'}</h3>}
    {(custom || (photoPost && item.type === 'image' && item.original && item.width)) &&
      <CropControls item={custom || item} frame={custom ? '9:16' : frame} update={(crop) => custom ? setCover({ ...cover, crop }) : update({ crop })}
        applyAll={carousel && items.filter((it) => it.type === 'image' && it.original).length > 1 ? applyAll : null} />}
    {photoPost && item.url && item.type === 'image' && <p className="text-xs text-muted-foreground">El enlace se publica sin adaptar. Sube el archivo para ajustar el encuadre.</p>}
    {carousel && items.some((it) => it.type === 'video' || it.url) && <p className="text-xs text-muted-foreground">
      Instagram toma el formato de la primera lámina. Puede recortar videos y archivos enlazados. Para controlar el marco, coloca una foto subida primero.
    </p>}
    {photoPost && item.type === 'image' && <label className="grid gap-1">Texto alternativo
      <Textarea rows={2} maxLength={1000} value={item.altText || ''} placeholder="Describe esta foto para personas que usan lectores de pantalla." onChange={(e) => update({ altText: e.target.value })} />
    </label>}
    <Tags item={item} update={(tags) => update({ tags })} />
  </div>;
}

export function ReelAudience({ graduation, shareToFeed, change, disabled }) {
  const trial = Boolean(graduation);
  return <fieldset disabled={disabled} className="grid min-w-0 gap-3 text-sm">
    <legend className="mb-3 text-sm font-medium leading-none">Tipo de reel</legend>
    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      {[
        [false, Clapperboard, 'Reel normal', 'Para tus seguidores desde el inicio.'],
        [true, FlaskConical, 'Reel de prueba', 'Primero para quienes no te siguen.'],
      ].map(([isTrial, Icon, title, detail]) => (
        <label key={title} className="flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors hover:bg-muted/50 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <input type="radio" className="mt-0.5 size-4 shrink-0 accent-primary" name="reel-audience"
            checked={trial === isTrial} onChange={() => change(isTrial ? 'MANUAL' : '', shareToFeed)} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex items-center gap-1.5 font-medium"><Icon aria-hidden className="size-4 shrink-0 text-primary" />{title}</span>
            <span className="text-xs leading-snug text-muted-foreground">{detail}</span>
          </span>
        </label>
      ))}
    </div>
    {trial ? <div className="grid min-w-0 gap-1.5">
      <Label htmlFor="pub-graduation" className="font-normal text-muted-foreground">¿Quién decide si pasa a tus seguidores?</Label>
      <select id="pub-graduation" className={selectClass + ' w-full'} value={graduation} onChange={(e) => change(e.target.value, shareToFeed)}>
        <option value="MANUAL">Yo decido en Instagram</option>
        <option value="SS_PERFORMANCE">Instagram según el rendimiento</option>
      </select>
      <p className="text-xs leading-relaxed text-muted-foreground">Es una publicación real, sin respuestas automáticas. {graduation === 'MANUAL'
        ? 'El paso a tus seguidores queda en tus manos.'
        : 'Instagram podrá compartirlo si tiene buen rendimiento.'}</p>
    </div> : <div className="flex items-center gap-3">
      <Switch id="pub-feed" disabled={disabled} checked={shareToFeed} onCheckedChange={(checked) => change('', checked)} />
      <Label htmlFor="pub-feed" className="font-normal">Mostrar también en el feed</Label>
    </div>}
  </fieldset>;
}

export function ReelSettings({ thumbSec, setThumbSec, duration, cover, readCover, hasVideo }) {
  return <div className="grid gap-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Label>Portada del reel</Label>
      <Button size="sm" variant="outline" asChild>
        <label className="cursor-pointer"><Upload />{cover ? 'Cambiar portada' : 'Subir portada'}
          <input type="file" className="sr-only" accept="image/*" onChange={(e) => { readCover(e.target.files[0]); e.target.value = ''; }} />
        </label>
      </Button>
    </div>
    {cover ? <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate">{cover.name}</span>
      <Button size="sm" variant="ghost" onClick={() => readCover(null)}>Usar fotograma</Button>
    </div> : !hasVideo ? <p className="text-xs text-muted-foreground">Elige el video para escoger un fotograma, o sube una imagen.</p> : <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor="pub-thumb" className="font-normal">Fotograma (s)</Label>
      {Number.isFinite(duration) && <input className="min-w-24 flex-1 accent-primary" type="range" aria-label="Recorrer video" min="0" max={Math.max(0, duration - 0.01)} step="0.01" value={thumbSec || 0} onChange={(e) => setThumbSec(e.target.value)} />}
      <Input id="pub-thumb" type="number" min="0" step="0.01" className="w-24" value={thumbSec} placeholder="Auto" onChange={(e) => setThumbSec(e.target.value)} />
      {!duration && <p className="text-xs text-muted-foreground">Si la duración no está disponible, verifica el segundo en el video original.</p>}
    </div>}
  </div>;
}

export function ExtraOptions({ kind, options, setOptions }) {
  const [open, toggle] = useState(false);
  const fields = [['collaborators', 'Colaboradores', 'Hasta 3 cuentas, separadas por comas'], ['locationId', 'Ubicación', 'ID numérico del lugar en Facebook']];
  if (kind === 'reel') fields.push(['audioName', 'Nombre del audio original', 'Solo se puede cambiar una vez']);
  return <div className="grid min-w-0 gap-3">
    <Button className="justify-self-start" size="sm" variant="outline" aria-expanded={open} onClick={() => toggle(!open)}>
      {open ? 'Ocultar opciones' : 'Más opciones'}{!open && fields.some(([key]) => options[key]) && ' · Configuradas'}
    </Button>
    {open && fields.map(([key, label, placeholder]) => <label className="grid gap-1 text-sm" key={key}>{label}
      <Input placeholder={placeholder} value={options[key] || ''} onChange={(e) => setOptions({ ...options, [key]: e.target.value })} />
    </label>)}
    {open && <p className="text-xs text-muted-foreground">La disponibilidad depende de los permisos de la cuenta y del formato que acepte Instagram.</p>}
  </div>;
}
