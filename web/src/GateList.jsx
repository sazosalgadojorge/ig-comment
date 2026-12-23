import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowUpRight, ChartColumn, Disc3, Download, ExternalLink, Pencil, Plus, Share2, X } from 'lucide-react';
import { ActionsMenu, Hint } from '@/components/workspace';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Chart, selectClass } from './Views';
import { gateLinks } from './gatesApi.js';
import { dailySeries, day, fmt, metrics, pageFigures } from './lib/gateStats.js';

function CopyField({ id, label, value, hint }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Copiado');
    } catch {
      const input = document.getElementById(id);
      input.focus();
      input.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { /* El texto queda seleccionado. */ }
      setMessage(copied ? 'Copiado' : 'Copia el texto seleccionado');
    }
    setTimeout(() => setMessage(''), 2200);
  }
  return <div className="grid min-w-0 gap-2">
    <Label htmlFor={id}>{label}</Label>
    <div className="flex gap-2">
      <Input id={id} readOnly value={value} onFocus={(e) => e.target.select()} />
      <Button variant="outline" onClick={copy} className="w-22" aria-live="polite">{message === 'Copiado' ? message : 'Copiar'}</Button>
    </div>
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    {message && message !== 'Copiado' && <p role="status" className="text-sm">{message}</p>}
  </div>;
}

function SharePage({ gate, url, dmUrl }) {
  function saveQR() {
    const svg = document.getElementById('qr-' + gate.id);
    const link = document.createElement('a');
    link.download = gate.slug + '.svg';
    link.href = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <>
    {!gate.enabled && <p className="text-sm text-muted-foreground">La página está pausada. Actívala antes de compartirla.</p>}
    <CopyField id={'share-' + gate.id} label="Enlace público" value={url} hint="Para la bio, historias o mensajes." />
    <CopyField id={'dm-' + gate.id} label="Enlace para el botón del DM" value={dmUrl} hint="Pégalo en el botón de tu automatización en Comentarios y DMs." />
    <div className="flex flex-wrap items-center gap-5 border-t pt-5">
      <QRCodeSVG value={url} size={128} marginSize={4} id={'qr-' + gate.id} title={gate.title} />
      <div className="grid gap-2">
        <Button size="sm" variant="outline" onClick={saveQR}><Download />Descargar QR (SVG)</Button>
        <Button size="sm" variant="ghost" asChild><a href={url} target="_blank" rel="noreferrer"><ExternalLink />Ver página</a></Button>
      </div>
    </div>
  </>;
}

const actions = [['like', 'Me gusta'], ['repost', 'Reposts'], ['follow', 'Seguimientos'], ['comment', 'Comentarios']];

function PageStats({ gate }) {
  const s = gate.stats || {};
  const [metric, setMetric] = useState('visits');
  const points = dailySeries(gate.daily, metric);
  return <>
    <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-4 sm:grid-cols-4">
      {pageFigures(s).map(([label, value]) => <div key={label}>
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      </div>)}
    </dl>
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Actividad diaria</h3>
        <select aria-label="Métrica diaria" value={metric} className={selectClass} onChange={(e) => setMetric(e.target.value)}>
          {metrics.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {points.length > 1 && points.some((p) => p.value)
        ? <Chart key={metric} title="Últimos 30 días con actividad · UTC" points={points} />
        : <p className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
          {points.length === 1 ? <>{points[0].date} · UTC <strong className="float-right text-foreground">{fmt(points[0].value)}</strong></> : 'Sin actividad para esta métrica.'}
        </p>}
    </section>
    <section className="grid gap-2 border-t pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">SoundCloud</h3>
        <span className="text-sm text-muted-foreground">{fmt(s.connected)} {s.connected === 1 ? 'conexión' : 'conexiones'}</span>
      </div>
      <Table className="text-sm">
        <TableHeader><TableRow>
          <TableHead>Acción</TableHead><TableHead className="text-right">Clics</TableHead><TableHead className="text-right">Verificadas</TableHead>
        </TableRow></TableHeader>
        <TableBody>{actions.map(([key, label]) => <TableRow key={key}>
          <TableCell>{label}</TableCell>
          <TableCell className="text-right tabular-nums">{fmt(s[key])}</TableCell>
          <TableCell className="text-right tabular-nums">{fmt(s[key + 'Done'])}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
      <p className="text-xs leading-relaxed text-muted-foreground">Los clics abren enlaces. Las acciones verificadas se realizaron con SoundCloud conectado. La conversión se calcula dividiendo las solicitudes de descarga por las visitas. Las visitas, los clics y las solicitudes cuentan una vez por IP cada 30 minutos.</p>
    </section>
  </>;
}

function PageDialog({ gate, label, icon: Icon, created, children }) {
  const [isNew, setIsNew] = useState(created);
  return <Dialog.Root defaultOpen={created} onOpenChange={(open) => { if (!open) setIsNew(false); }}>
    <Dialog.Trigger asChild>
      <Button variant="outline" size="sm" aria-label={label + ' · ' + gate.title} className="gate-dialog-button"><Icon />{label}</Button>
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35 backdrop-blur-sm" />
      <Dialog.Content className="fixed top-1/2 left-1/2 z-50 grid max-h-[90dvh] w-[min(36rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 gap-5 overflow-y-auto rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Dialog.Title className="text-lg font-semibold tracking-tight">{isNew ? 'Página creada' : label}</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm wrap-anywhere text-muted-foreground">{gate.title}</Dialog.Description>
          </div>
          <Dialog.Close asChild><Button variant="ghost" size="icon-sm" aria-label="Cerrar"><X /></Button></Dialog.Close>
        </header>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function GateRow({ gate, base, created, selected, onEdit, onToggle, onDelete, busy, confirm }) {
  const links = gateLinks(base, gate);
  const [failed, setFailed] = useState('');
  async function askDelete() {
    if (await confirm({ title: `¿Borrar «${gate.title}»?`, description: 'La página deja de funcionar.', confirmLabel: 'Sí, borrar', destructive: true })) onDelete(gate);
  }
  return <TableRow id={'gate-' + gate.id} data-state={selected ? 'selected' : undefined}>
    <TableCell className="gate-track">
      <div className="flex min-w-0 items-center gap-3">
        {gate.artworkUrl && failed !== gate.artworkUrl
          ? <img src={gate.artworkUrl} alt="" loading="lazy" className="size-11 shrink-0 rounded-md object-cover" onError={() => setFailed(gate.artworkUrl)} />
          : <span className="grid size-11 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><Disc3 className="size-5" /></span>}
        <div className="grid min-w-0 gap-1">
          <a className="font-medium whitespace-normal wrap-anywhere hover:underline" href={links.url} target="_blank" rel="noreferrer" title="Ver página">
            {gate.title} <ArrowUpRight className="inline size-3.5 text-muted-foreground" />
          </a>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className={`size-1.5 rounded-full ${gate.enabled ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />
              {gate.enabled ? 'Activa' : 'Pausada'}
            </span>
            <span>·</span> Creada el {day(gate.createdAt)}
          </div>
        </div>
      </div>
    </TableCell>
    {pageFigures(gate.stats).map(([label, value]) => <TableCell key={label} className="gate-figure text-right">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </TableCell>)}
    <TableCell className="gate-actions">
      <div className="flex items-center justify-end gap-1.5">
        <PageDialog gate={gate} label="Estadísticas" icon={ChartColumn}><PageStats gate={gate} /></PageDialog>
        <PageDialog gate={gate} label="Compartir" icon={Share2} created={created}><SharePage gate={gate} {...links} /></PageDialog>
        <Button variant="ghost" size="icon-sm" className="gate-edit" onClick={() => onEdit(gate)} disabled={busy} title="Editar" aria-label={'Editar ' + gate.title}><Pencil /></Button>
        <ActionsMenu label={'Acciones de ' + gate.title} disabled={busy}>
          <DropdownMenuItem asChild><a href={links.url} target="_blank" rel="noreferrer">Ver página</a></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onToggle(gate)}>{gate.enabled ? 'Pausar' : 'Activar'}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={askDelete}>Borrar página</DropdownMenuItem>
        </ActionsMenu>
      </div>
    </TableCell>
  </TableRow>;
}

export default function GateList({ gates, created, target, busy, onCreate, ...props }) {
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const showSearch = gates.length > 5;
  const visible = gates.filter((gate) => !showSearch || !search || [gate.title, gate.artist, gate.slug].some((v) => v?.toLowerCase().includes(search))).reverse();
  const active = gates.filter((gate) => gate.enabled).length;
  return <div className="gate-list my-5 grid min-w-0 gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm text-muted-foreground">{gates.length} {gates.length === 1 ? 'página' : 'páginas'} · {active} {active === 1 ? 'activa' : 'activas'}</span>
      {showSearch && <Input type="search" className="order-last sm:order-none sm:ml-auto sm:max-w-64" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar páginas" placeholder="Buscar tema o artista" />}
      <Button onClick={onCreate}><Plus />Nueva página</Button>
    </div>
    {visible.length ? <Table className="table-fixed" aria-label="Páginas de descarga">
      <TableHeader><TableRow>
        <TableHead>Tema</TableHead>
        {metrics.map(([key, label]) => <TableHead key={key} className="w-[max(5.5rem,7.5cqi)] text-right">{label}</TableHead>)}
        <TableHead className="w-[max(7.25rem,9cqi)] text-right">
          <span className="inline-flex items-center">Conversión<Hint label="Cómo se calcula la conversión">Solicitudes de descarga divididas por visitas. Una solicitud indica que se pidió el archivo.</Hint></span>
        </TableHead>
        <TableHead className="w-87 text-right">Acciones</TableHead>
      </TableRow></TableHeader>
      <TableBody>{visible.map((gate) => <GateRow key={gate.id} gate={gate} created={gate.id === created} selected={gate.id === target} busy={gate.id === busy} {...props} />)}</TableBody>
    </Table> : <p className="text-sm text-muted-foreground">No hay páginas que coincidan con tu búsqueda.</p>}
  </div>;
}
