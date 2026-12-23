import { QRCodeSVG } from 'qrcode.react';
import { Views, Chart, useColumns, selectClass } from './Views';
import { usePreference } from './preferences';
import { downloadCsv } from './lib/csv.js';
import { fanActivity, fanConversion, fanStates, fansCsv, scopeFans } from './lib/fans.js';
import { ActionsMenu } from '@/components/workspace';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
// Pestaña «Descargas y fans»: páginas con pasos opcionales y lista de fans.
import { useEffect, useMemo, useState } from 'react';
import { gatesApi, gateLinks } from './gatesApi.js';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

const STEPS = [
  ['comment', 'Comentar'],
  ['like', 'Dar like'],
  ['repost', 'Repostear'],
  ['follow', 'Seguir tu perfil'],
];
const EMPTY = {
  soundcloudUrl: '',
  title: '',
  artist: '',
  description: '',
  downloadUrl: '',
  file: '',
  fileName: '',
  fileSize: 0,
  fileStore: '',
  artworkUrl: '',
  commentPrompt: '',
  slug: '',
  steps: { comment: true, like: true, repost: true, follow: true },
  askEmail: true,
  showPlayer: true,
  requireSoundcloud: false,
  enabled: true,
};
const mb = (bytes) => `${(bytes / 1024 / 1024).toLocaleString('es-CL', { maximumFractionDigits: 1 })} MB`;
const fmt = (n) => Number(n || 0).toLocaleString('es-CL');
const pct = (a, b) => (b ? `${Math.round(((a ?? 0) / b) * 100)}%` : '—');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

function CopyField({ id, label, value, hint }) {
  const [done, setDone] = useState(false);
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} type="text" readOnly value={value} onFocus={(e) => e.target.select()} />
        <Button variant="outline" type="button" onClick={async () => { setDone(await copy(value)); setTimeout(() => setDone(false), 1800); }}>{done ? 'Copiado' : 'Copiar'}</Button>
      </div>
      {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

function GateForm({ initial, soundcloud, storage, onSaved, onCancel }) {
  const [g, setG] = useState(() => {
    const { daily, stats, ...fields } = initial || {};
    return { ...EMPTY, ...fields, steps: { ...EMPTY.steps, ...fields.steps } };
  });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [infoNote, setInfoNote] = useState('');
  const set = (k) => (v) => setG((x) => ({ ...x, [k]: v }));
  const editing = Boolean(initial?.id);
  // Las páginas nuevas guardan el archivo en el servidor; las que ya tenían enlace lo conservan.
  const [source, setSource] = useState(() => (initial?.id && !initial.file ? 'link' : 'file'));
  const [progress, setProgress] = useState(0);

  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('upload');
    setError('');
    setProgress(0);
    try {
      const saved = await gatesApi.upload(file, setProgress, storage);
      setG((x) => ({ ...x, ...saved }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function fetchInfo() {
    setBusy('info');
    setError('');
    setInfoNote('');
    try {
      const info = await gatesApi.info(g.soundcloudUrl);
      setG((x) => ({ ...x, soundcloudUrl: info.soundcloudUrl, title: x.title || info.title, artist: x.artist || info.artist, artworkUrl: x.artworkUrl || info.artworkUrl }));
      setInfoNote('Listo: completé lo que estaba vacío con los datos del tema.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function save(e) {
    e.preventDefault();
    setBusy('save');
    setError('');
    try {
      if (source === 'file' && !g.file) throw new Error('Sube el archivo del tema antes de guardar.');
      const body = source === 'file' ? g : { ...g, file: '', fileName: '', fileSize: 0, fileStore: '' };
      const saved = editing ? await gatesApi.update(initial.id, body) : await gatesApi.create(body);
      onSaved(saved, !editing);
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  }

  const field = 'grid gap-2';
  const help = 'm-0 text-sm text-muted-foreground';
  return (
    <Card className="page-section my-4 max-w-6xl">
      <CardHeader><CardTitle>{editing ? 'Editar página' : 'Nueva página de descarga'}</CardTitle></CardHeader>
      <form onSubmit={save} className="contents">
        <CardContent className="grid gap-6">
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="grid gap-1">Color del botón
              <Input type="color" value={g.accent || '#bd491c'} onChange={(e) => set('accent')(e.target.value)} />
            </label>
            <label className="grid gap-1">Texto del botón final
              <Input placeholder="Descargar" maxLength={40} value={g.buttonLabel || ''} onChange={(e) => set('buttonLabel')(e.target.value)} />
            </label>
            <Button type="button" size="sm" variant="ghost" onClick={() => { set('accent')(''); set('buttonLabel')(''); }}>Restablecer</Button>
          </div>
          <div className={field}>
            <Label htmlFor="gate-sc">Enlace del tema en SoundCloud</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="gate-sc" className="min-w-0 flex-1" type="url" inputMode="url" required value={g.soundcloudUrl} placeholder="https://soundcloud.com/doblesmusic/tu-remix" onChange={(e) => set('soundcloudUrl')(e.target.value)} />
              <Button variant="outline" type="button" onClick={fetchInfo} disabled={!g.soundcloudUrl.trim() || Boolean(busy)}>{busy === 'info' ? 'Buscando…' : 'Traer título y carátula'}</Button>
            </div>
            <p className={help}>Los botones de comentar, like y repost abren este tema; «Seguir» abre tu perfil.</p>
            {infoNote && <p className="m-0 text-sm">{infoNote}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className={field}>
              <Label htmlFor="gate-title">Título</Label>
              <Input id="gate-title" type="text" required maxLength={120} value={g.title} placeholder="Tema (Doble S Remix)" onChange={(e) => set('title')(e.target.value)} />
            </div>
            <div className={field}>
              <Label htmlFor="gate-artist">Artista (cómo firmas)</Label>
              <Input id="gate-artist" type="text" maxLength={80} value={g.artist} placeholder="Doble S" onChange={(e) => set('artist')(e.target.value)} />
            </div>
          </div>

          <fieldset className="m-0 grid gap-3 border-0 p-0">
            <legend className="mb-1 text-sm font-medium">Archivo para descargar</legend>
            <RadioGroup value={source} onValueChange={setSource} className="flex flex-wrap gap-x-6 gap-y-2">
              <div className="flex items-center gap-2">
                <RadioGroupItem id="gate-src-file" value="file" />
                <Label htmlFor="gate-src-file" className="font-normal">Subirlo a FlashReply</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="gate-src-link" value="link" />
                <Label htmlFor="gate-src-link" className="font-normal">Enlace externo (Drive, Dropbox…)</Label>
              </div>
            </RadioGroup>
            {source === 'file' ? (
              <div className={field}>
                {g.file && busy !== 'upload' && (
                  <p className="m-0 text-sm"><span className="font-medium">{g.fileName}</span>{g.fileSize > 0 && <span className="text-muted-foreground"> · {mb(g.fileSize)}</span>}</p>
                )}
                {busy === 'upload' && <><p className="m-0 text-sm">Subiendo {Math.round(progress * 100)}%</p><Progress value={Math.round(progress * 100)} /></>}
                <div>
                  <Button variant="outline" type="button" asChild disabled={Boolean(busy)}>
                    <label htmlFor="gate-upload" className={busy ? 'pointer-events-none opacity-50' : 'cursor-pointer'}>{g.file ? 'Cambiar archivo' : 'Elegir archivo'}</label>
                  </Button>
                  <input id="gate-upload" type="file" className="sr-only" accept=".wav,.mp3,.aif,.aiff,.flac,.m4a,.ogg,.zip,audio/*,application/zip" onChange={pickFile} disabled={Boolean(busy)} />
                </div>
                <p className={help}>
                  WAV, MP3, AIFF, FLAC, M4A, OGG o un ZIP. {storage === 'r2' ? 'Se guarda en Cloudflare R2' : 'Queda en tu servidor'} y solo se baja desde la página, con un enlace que vence en una hora: no se puede compartir directo.
                </p>
              </div>
            ) : (
              <div className={field}>
                <Label htmlFor="gate-file">Enlace del archivo</Label>
                <Input id="gate-file" type="url" inputMode="url" required value={g.downloadUrl} placeholder="https://drive.google.com/…" onChange={(e) => set('downloadUrl')(e.target.value)} />
                <p className={help}>Google Drive, Dropbox o donde lo tengas, con acceso para cualquiera que tenga el enlace. No se muestra en la página: se abre al tocar «Descargar».</p>
              </div>
            )}
          </fieldset>

          <div className="flex items-end gap-4">
            <div className={`${field} flex-1`}>
              <Label htmlFor="gate-art">Carátula (enlace a la imagen, opcional)</Label>
              <Input id="gate-art" type="url" inputMode="url" value={g.artworkUrl} placeholder="https://…jpg" onChange={(e) => set('artworkUrl')(e.target.value)} />
            </div>
            {g.artworkUrl.startsWith('https://') && <img className="size-16 rounded-md object-cover" src={g.artworkUrl} alt="Vista previa de la carátula" />}
          </div>

          <div className={field}>
            <Label htmlFor="gate-desc">Texto bajo el título (opcional)</Label>
            <Input id="gate-desc" type="text" maxLength={500} value={g.description} placeholder={g.artist ? `Descarga gratis de ${g.artist}` : 'Descarga gratis'} onChange={(e) => set('description')(e.target.value)} />
          </div>

          <fieldset className="m-0 grid gap-3 border-0 p-0">
            <legend className="mb-1 text-sm font-medium">Antes de descargar</legend>
            <div className="flex items-start gap-3">
              <Switch id="gate-email" checked={g.askEmail} onCheckedChange={set('askEmail')} />
              <Label htmlFor="gate-email" className="font-normal leading-snug">Pedir el correo para descargar (obligatorio para el fan, con casilla de aceptación)</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="gate-player" checked={g.showPlayer} onCheckedChange={set('showPlayer')} />
              <Label htmlFor="gate-player" className="font-normal">Mostrar el reproductor de SoundCloud</Label>
            </div>
          </fieldset>

          <fieldset className="m-0 grid gap-3 border-0 p-0">
            <legend className="mb-1 text-sm font-medium">Apoyo en SoundCloud</legend>
            <p className={help}>
              {soundcloud?.configured
                ? 'El fan puede conectar su cuenta y FlashReply lo hace por él en SoundCloud (quedan verificados). También puede abrir los enlaces o continuar sin usarlos.'
                : 'Elige qué botones mostrar. Se cuentan los clics y el fan puede continuar sin usarlos.'}
            </p>
            {STEPS.map(([k, label]) => (
              <div key={k} className="flex items-center gap-3">
                <Checkbox id={`step-${k}`} checked={g.steps[k]} onCheckedChange={(v) => setG((x) => ({ ...x, steps: { ...x.steps, [k]: v === true } }))} />
                <Label htmlFor={`step-${k}`} className="font-normal">{label}</Label>
              </div>
            ))}
            {g.steps.comment && (
              <div className={field}>
                <Label htmlFor="gate-prompt">Frase que invita a comentar</Label>
                <Input id="gate-prompt" type="text" maxLength={160} value={g.commentPrompt} placeholder="Déjame un comentario con lo que te pareció. Los leo todos." onChange={(e) => set('commentPrompt')(e.target.value)} />
              </div>
            )}
            <div className="flex items-start gap-3">
              <Switch id="gate-require-sc" checked={g.requireSoundcloud} onCheckedChange={set('requireSoundcloud')} disabled={!soundcloud?.configured && !g.requireSoundcloud} />
              <div className="grid gap-1">
                <Label htmlFor="gate-require-sc">Exigir conectar SoundCloud para descargar</Label>
                <p className={help}>
                  {soundcloud?.configured
                    ? 'Como en Droploud: la descarga se desbloquea solo después de que el fan conecta su cuenta y se hacen los pasos marcados.'
                    : 'Necesita SOUNDCLOUD_CLIENT_ID y SOUNDCLOUD_CLIENT_SECRET en el servidor. Sin ellos, la descarga queda libre.'}
                </p>
              </div>
            </div>
          </fieldset>

          <fieldset className="grid min-w-0 items-center gap-4 sm:grid-cols-[1fr_auto]">
            <legend className="mb-3 text-sm font-medium">Enlace y disponibilidad</legend>
            <div className={field}>
              <Label htmlFor="gate-slug">Alias opcional para /d/</Label>
              <Input id="gate-slug" type="text" maxLength={60} value={g.slug} placeholder="mi-remix" onChange={(e) => set('slug')(e.target.value.toLowerCase().replace(/\s+/g, '-'))} />
              <p className={help}>El enlace corto es permanente. El alias solo cambia el enlace alternativo con /d/.</p>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="gate-enabled" checked={g.enabled} onCheckedChange={set('enabled')} />
              <Label htmlFor="gate-enabled">Página activa</Label>
            </div>
          </fieldset>

          <ErrorAlert>{error}</ErrorAlert>
        </CardContent>
        <CardFooter className="gap-2">
          <Button type="submit" disabled={Boolean(busy)}>{busy === 'save' ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear página'}</Button>
          <Button variant="outline" type="button" onClick={onCancel} disabled={busy === 'save'}>Cancelar</Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const STATS = [
  ['visits', 'Visitas'], ['downloads', 'Descargas', true], ['signups', 'Dejaron datos'],
  ['comment', 'Comentar', true], ['like', 'Like'], ['repost', 'Repost'], ['follow', 'Seguir'],
];

function GateCard({ gate, base, justCreated, onEdit, onToggle, onDelete, busy, confirm }) {
  const s = gate.stats || {};
  const [metric, setMetric] = useState('downloads');
  function saveQR() {
    const svg = document.getElementById('qr-' + gate.id);
    const link = document.createElement('a');
    link.download = gate.slug + '.svg';
    link.href = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const { url, dmUrl } = gateLinks(base, gate);
  async function askDelete() {
    if (await confirm({ title: `¿Borrar «${gate.title}»?`, description: 'La página deja de funcionar.', confirmLabel: 'Sí, borrar', destructive: true })) onDelete();
  }
  return (
    <Card id={'gate-' + gate.id} className="page-section my-4">
      <CardHeader>
        <div className="flex items-center gap-3">
          {gate.artworkUrl ? <img src={gate.artworkUrl} alt="" className="size-12 rounded-md object-cover" /> : <div className="size-12 rounded-md bg-muted" aria-hidden="true" />}
          <div className="grid gap-1">
            <CardTitle>{gate.title}</CardTitle>
            <CardDescription>Creada el {day(gate.createdAt)}</CardDescription>
          </div>
        </div>
        <CardAction><Badge variant={gate.enabled ? 'default' : 'outline'}>{gate.enabled ? 'Activa' : 'Pausada'}</Badge></CardAction>
      </CardHeader>
      <CardContent className="@container grid min-w-0 gap-6">
        {justCreated && <Notice title="Página creada">Copia el enlace para el DM y pégalo en el botón de tu reel.</Notice>}

        <div className="grid gap-2">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-4 rounded-lg bg-muted/50 p-3 @xs:grid-cols-3 @lg:grid-cols-4 @2xl:grid-cols-7">
            {STATS.map(([k, label, showPct]) => (
              <div key={k} className="grid min-w-0 content-start gap-1">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="flex flex-wrap items-baseline gap-x-2 font-semibold wrap-anywhere tabular-nums">
                  {fmt(s[k])}{showPct && <span className="text-xs font-normal text-muted-foreground">{pct(s[k], s.visits)}</span>}
                </dd>
              </div>
            ))}
          </dl>
          {s.connected > 0 && (
            <p className="m-0 text-sm">
              Hecho con SoundCloud: {fmt(s.connected)} {s.connected === 1 ? 'fan conectó' : 'fans conectaron'} · {fmt(s.likeDone)} likes · {fmt(s.repostDone)} reposts · {fmt(s.followDone)} seguidores · {fmt(s.commentDone)} comentarios
            </p>
          )}
          <p className="m-0 text-xs text-muted-foreground">Los clics se cuentan una vez por persona cada 30 min. Las acciones con SoundCloud conectado quedan verificadas.</p>
        </div>

        <div className="grid min-w-0 items-start gap-5 @lg:grid-cols-[minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <section className="grid min-w-0 gap-2 @lg:col-span-2 @4xl:col-span-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Actividad diaria</h3>
              <select aria-label="Métrica diaria" value={metric} className={selectClass} onChange={(e) => setMetric(e.target.value)}>
                <option value="downloads">Descargas</option><option value="visits">Visitas</option><option value="signups">Registros</option>
              </select>
            </div>
            <Chart title="Últimos 30 días con actividad · UTC" points={Object.keys(gate.daily || {}).sort().slice(-30).map((date) => ({ date, value: gate.daily[date][metric] || 0 }))} />
          </section>
          <div className="grid min-w-0 gap-4">
            <CopyField id={`dm-${gate.id}`} label="Enlace para el botón del DM" value={dmUrl} hint="En Comentarios y DMs, activa el botón y pega este enlace." />
            <CopyField id={`share-${gate.id}`} label="Enlace para compartir (bio, historias)" value={url} />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 @lg:flex-col">
            <QRCodeSVG value={url} size={136} marginSize={4} id={'qr-' + gate.id} title={gate.title} />
            <Button size="sm" variant="outline" onClick={saveQR}>Descargar QR (SVG)</Button>
          </div>
        </div>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button variant="outline" asChild><a href={url} target="_blank" rel="noreferrer">Ver página</a></Button>
        <Button variant="outline" onClick={onEdit} disabled={busy}>Editar</Button>
        <ActionsMenu label={`Acciones de ${gate.title}`} disabled={busy}>
          <DropdownMenuItem onSelect={onToggle}>{gate.enabled ? 'Pausar' : 'Activar'}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={askDelete}>Borrar página</DropdownMenuItem>
        </ActionsMenu>
      </CardFooter>
    </Card>
  );
}

const SOURCE = { both: 'Ambos orígenes', download: 'Página de descarga', instagram: 'Instagram' };
const stateColors = {
  registered: 'bg-amber-50 text-amber-900 dark:bg-amber-400/15 dark:text-amber-300',
  connected: 'bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-300',
  requested: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  error: 'bg-red-50 text-red-800 dark:bg-red-400/15 dark:text-red-300',
  legacy: 'bg-muted text-muted-foreground',
};

function FanStatus({ latest }) {
  if (!latest) return <span className="text-muted-foreground">—</span>;
  return <div className="grid justify-items-start gap-1">
    <Badge variant="secondary" className={stateColors[latest.status]}>{fanStates[latest.status]}</Badge>
    <span className="max-w-40 truncate text-xs text-muted-foreground md:max-w-48" title={latest.title}>{latest.title}</span>
  </div>;
}

function Fans({ go }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = usePreference('fans.only', 'all');
  const defaults = { source: '', gate: '', status: '', min: '', since: '', consent: false, sort: 'lastSeen' };
  const [segment, setSegment] = usePreference('fans.segment', defaults);
  const field = (k) => ({ value: segment[k] ?? '', onChange: (e) => setSegment({ ...segment, [k]: e.target.value }) });
  const cols = useColumns('fans', [null, 'SoundCloud', 'Correo', 'Último estado', 'Solicitudes', 'Comentarios', 'Última vez']);
  const [confirm, confirmDialog] = useConfirm();

  const load = () => gatesApi.fans().then((r) => setRows(r.fans)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const scoped = useMemo(() => scopeFans(rows || [], segment.gate), [rows, segment.gate]);
  const conversion = useMemo(() => fanConversion(scoped), [scoped]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^@/, '');
    return scoped.filter((r) =>
      (!segment.source || segment.source === r.source) &&
      (!segment.status || r.latest?.status === segment.status) &&
      (!segment.min || r.downloads.length >= Number(segment.min)) &&
      (!segment.since || r.lastSeen >= segment.since) && (!segment.consent || !!r.consentAt) &&
      (only === 'all' || (only === 'email' ? r.email : only === 'download' ? r.downloads.length : r.comments)) &&
      (!t || [r.instagram, r.soundcloud, r.email].some((v) => v.toLowerCase().includes(t)))).sort((a, b) => {
        if (segment.sort === 'downloads') return b.downloads.length - a.downloads.length;
        if (segment.sort === 'comments') return b.comments - a.comments;
        if (segment.sort === 'instagram') return a.instagram.localeCompare(b.instagram);
        return b.lastSeen.localeCompare(a.lastSeen);
      });
  }, [scoped, q, only, segment]);

  function exportCsv() {
    downloadCsv(fansCsv(shown), 'fans');
  }

  async function remove(id) {
    if (!(await confirm({ title: '¿Borrar los datos de este fan?', description: 'Borra los datos y el historial de este contacto en las páginas de descarga.', confirmLabel: 'Borrar datos', destructive: true }))) return;
    setError('');
    try {
      await gatesApi.removeFan(id);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!rows) return error ? <ErrorAlert className="my-4">{error}</ErrorAlert> : <Loading className="my-4">Cargando tus fans…</Loading>;
  if (!rows.length) return <Empty className="my-4 border">
    <EmptyHeader>
      <EmptyTitle>Tu comunidad de fans</EmptyTitle>
      <EmptyDescription>Aquí aparecerán las personas que reciban una respuesta o dejen sus datos al descargar tu música.</EmptyDescription>
    </EmptyHeader>
    {go && <div className="flex flex-wrap justify-center gap-2">
      <Button onClick={() => go('descargas')}>Páginas de descarga</Button>
      <Button variant="outline" onClick={() => go('dms')}>Comentarios y DMs</Button>
    </div>}
  </Empty>;
  const tracks = new Map((rows || []).flatMap((r) => fanActivity(r).map((d) => [d.gateId, d.title])));
  const counts = {};
  for (const r of shown) if (r.firstSeen) {
    const month = r.firstSeen.slice(0, 7);
    counts[month] = (counts[month] || 0) + 1;
  }
  let total = 0;
  const points = Object.keys(counts).sort().map((date) => ({ date, value: total += counts[date] }));
  const emails = rows.filter((r) => r.email).length;
  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle>{fmt(rows.length)} contactos</CardTitle>
        <CardDescription>
          Instagram y páginas de descarga · {fmt(emails)} con correo
        </CardDescription>
        <CardAction><Button variant="outline" size="sm" onClick={exportCsv} disabled={!shown.length}>Exportar CSV</Button></CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex max-w-5xl flex-wrap gap-2">
          <Input type="search" className="min-w-0 flex-1 basis-44" value={q} placeholder="Buscar por usuario o correo" onChange={(e) => setQ(e.target.value)} aria-label="Buscar fans" />
          <Views name="fans" control={cols.control} filters={{ q, only, segment }} apply={(s) => { setOnly(s.only); setQ(s.q); setSegment(s.segment); }}>
            <select className={selectClass} aria-label="Ordenar fans" {...field('sort')}>
              <option value="lastSeen">Actividad reciente</option><option value="instagram">Instagram A–Z</option><option value="comments">Más comentarios</option><option value="downloads">Más solicitudes</option>
            </select>
          </Views>
          <Select value={only} onValueChange={setOnly}>
            <SelectTrigger className="w-48" aria-label="Filtrar"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="email">Con correo</SelectItem>
              <SelectItem value="download">Pidieron descarga</SelectItem>
              <SelectItem value="comments">Comentaron</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <select className={selectClass} aria-label="Origen" {...field('source')}>
            <option value="">Todos los orígenes</option>{Object.entries(SOURCE).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <select className={selectClass} aria-label="Último estado" {...field('status')}>
            <option value="">Todos los estados</option>{Object.entries(fanStates).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <select className={selectClass + ' w-44'} aria-label="Tema" {...field('gate')}>
            <option value="">Todos los temas</option>{[...tracks].map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select>
          <label className="grid gap-1 text-xs">Solicitudes mínimas<Input type="number" min={0} className="w-32" {...field('min')} /></label>
          <label className="grid gap-1 text-xs">Activos desde<Input type="date" {...field('since')} /></label>
          <label className="flex h-9 items-center gap-2"><input type="checkbox" checked={segment.consent} onChange={(e) => setSegment({ ...segment, consent: e.target.checked })} />Con consentimiento</label>
          <Button variant="ghost" onClick={() => { setSegment(defaults); setOnly('all'); setQ(''); }}>Limpiar</Button>
        </div>
        <Chart title={shown.length + ' fans · Acumulado por mes de primer registro'} points={points} />
        {conversion.registered > 0 && (
          <p className="m-0 text-sm text-muted-foreground">
            <strong className="text-foreground">Conversión {segment.gate ? 'del tema' : 'de todos los temas'} · {conversion.percent}%</strong>
            {' · '}Solicitudes de {fmt(conversion.requested)} de {fmt(conversion.registered)} contactos con seguimiento.
          </p>
        )}
        {scoped.some((r) => r.activity.some((a) => a.status === 'legacy')) && (
          <p className="m-0 text-xs text-muted-foreground">Los registros anteriores conservan el tema y el perfil disponible. Se excluyen del cálculo porque se desconoce si solicitaron el archivo.</p>
        )}
        <ErrorAlert>{error}</ErrorAlert>
        {!shown.length ? (
          <p className="m-0 text-sm text-muted-foreground">Nadie coincide con la búsqueda.</p>
        ) : (
          <>
            <Table className={cols.className}>
              <TableHeader>
                <TableRow>
                  <TableHead>Contacto</TableHead>
                  <TableHead className="hidden md:table-cell">SoundCloud</TableHead>
                  <TableHead className="hidden md:table-cell">Correo</TableHead>
                  <TableHead className="hidden md:table-cell">Último estado</TableHead>
                  <TableHead className="text-right" title="Solicitudes del archivo">Solicitudes</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Comentarios</TableHead>
                  <TableHead className="hidden md:table-cell">Última vez</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.slice(0, 500).map((r) => (
                  <TableRow key={r.id || `ig:${r.instagram}`}>
                    <TableCell className="max-md:whitespace-normal max-md:[overflow-wrap:anywhere]">
                      {r.instagram && <a href={`https://www.instagram.com/${r.instagram}/`} target="_blank" rel="noreferrer" className="font-medium hover:underline">@{r.instagram}</a>}
                      <div className="md:hidden">{r.email}</div>
                      <div className="text-xs text-muted-foreground">{SOURCE[r.source]}</div>
                      {r.soundcloud && <div className="text-xs text-muted-foreground md:hidden">SoundCloud · {r.soundcloud}</div>}
                      {r.latest && !cols.control.hidden.includes('Último estado') && <div className="mt-1 md:hidden"><FanStatus latest={r.latest} /></div>}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{r.soundcloud ? <a href={`https://soundcloud.com/${r.soundcloud}`} target="_blank" rel="noreferrer" className="hover:underline">{r.soundcloud}</a> : '—'}</TableCell>
                    <TableCell className="hidden md:table-cell">{r.email || '—'}</TableCell>
                    <TableCell className="hidden md:table-cell"><FanStatus latest={r.latest} /></TableCell>
                    <TableCell className="text-right" title={[...new Set(r.downloads.map((d) => d.title))].join('\n')}>{r.latest?.status === 'legacy' ? '—' : fmt(r.downloads.length)}</TableCell>
                    <TableCell className="hidden text-right md:table-cell">{fmt(r.comments)}</TableCell>
                    <TableCell className="hidden md:table-cell">{day(r.lastSeen)}</TableCell>
                    <TableCell className="text-right">
                      {r.id && <ActionsMenu label={`Acciones de ${r.instagram || r.email || 'contacto'}`}>
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(r.id)}>Borrar datos del registro</DropdownMenuItem>
                      </ActionsMenu>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {shown.length > 500 && <p className="m-0 text-sm text-muted-foreground">Se muestran 500 de {fmt(shown.length)}. Exporta el CSV para ver todos.</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// part: 'pages' o 'fans' muestra solo esa parte (la navegación lateral ya las separa); sin part, con pestañas como antes.
export default function Downloads({ part, target, go }) {
  const [tabView, setView] = useState('pages');
  const view = part || tabView;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(target?.create ? {} : null);
  const [created, setCreated] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  const load = () => gatesApi.list().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (target?.id && data) document.getElementById('gate-' + target.id)?.scrollIntoView({ block: 'center' });
  }, [target, !!data]);
  async function toggle(gate) {
    setBusy(gate.id);
    setError('');
    try {
      await gatesApi.update(gate.id, { ...gate, enabled: !gate.enabled });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function remove(gate) {
    setBusy(gate.id);
    setError('');
    try {
      await gatesApi.remove(gate.id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div>
      {confirmDialog}
      {!part && (
        <Tabs value={view} onValueChange={setView} className="mt-2">
          <TabsList aria-label="Descargas y fans">
            <TabsTrigger value="pages">Páginas de descarga</TabsTrigger>
            <TabsTrigger value="fans">Fans</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {view === 'fans' && <Fans go={go} />}

      {view === 'pages' && (
        <>
          {editing ? (
            <GateForm
              initial={editing}
              soundcloud={data?.soundcloud}
              storage={data?.storage}
              onCancel={() => setEditing(null)}
              onSaved={async (g, isNew) => {
                setEditing(null);
                setCreated(isNew ? g.id : '');
                await load();
              }}
            />
          ) : data?.gates.length ? (
            <div className="my-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">{data.gates.length} {data.gates.length === 1 ? 'página' : 'páginas'}</span>
              <Button onClick={() => { setCreated(''); setEditing({}); }}>Nueva página</Button>
            </div>
          ) : null}
          <ErrorAlert className="my-4">{error}</ErrorAlert>
          {!data && !error && <Loading className="my-4">Cargando tus páginas…</Loading>}
          {data && !data.gates.length && !editing && (
            <Empty className="my-4 border border-dashed">
              <EmptyHeader>
                <EmptyTitle>Todavía no tienes páginas</EmptyTitle>
                <EmptyDescription>Crea la primera con el enlace de tu remix en SoundCloud.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button onClick={() => { setCreated(''); setEditing({}); }}>Nueva página</Button></EmptyContent>
            </Empty>
          )}
          {data && !editing && (
            <div className="gate-list">
              {[...data.gates].reverse().map((g) => (
                <GateCard
                  key={g.id}
                  gate={g}
                  base={data.base}
                  justCreated={created === g.id}
                  busy={busy === g.id}
                  confirm={confirm}
                  onEdit={() => { setCreated(''); setEditing(g); }}
                  onToggle={() => toggle(g)}
                  onDelete={() => remove(g)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
