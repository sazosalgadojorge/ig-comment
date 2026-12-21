// Piezas que comparten Publicar en Instagram (Publish.jsx) y en TikTok (PublishTikTok.jsx).
import { useState } from 'react';
import { apiServer } from './api.js';
import { cn } from '@/lib/utils';

export const mediaUrl = (file) => `${apiServer || ''}/publish-media/${file}`;
export const thumbOf = (it) => it.preview || (it.file ? mediaUrl(it.file) : it.url);

// «2026-12-21T19:00» en la zona del servidor, para el campo de fecha y hora.
export function localInput(ts, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const tomorrowAt7pm = (tz) => `${localInput(Date.now() + 24 * 3600 * 1000, tz).slice(0, 10)}T19:00`;

export function fmtWhen(iso, tz) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-CL', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(iso)).replace(/\.$/, '');
}
export function fromNow(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 60 * 1000) return 'ahora';
  const min = Math.round(ms / 60000);
  if (min < 60) return `en ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `en ${h} h`;
  return `en ${Math.round(h / 24)} días`;
}

export function readVideo(blob) {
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

export function Thumb({ item }) {
  const [broken, setBroken] = useState(false);
  const src = thumbOf(item);
  const box = 'size-12 shrink-0 rounded-md bg-muted object-cover';
  if (!src || broken) return <div className={cn(box, 'grid place-items-center text-xs text-muted-foreground')}>{item.type === 'video' ? 'Video' : 'Foto'}</div>;
  return item.type === 'video'
    ? <video className={box} src={src} muted playsInline preload="metadata" onError={() => setBroken(true)} />
    : <img className={box} src={src} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

