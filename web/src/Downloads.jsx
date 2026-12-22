import { ActionsMenu } from '@/components/workspace';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
// Pestaña «Descargas y fans»: páginas con pasos opcionales y lista de fans.
import { useEffect, useMemo, useState } from 'react';
import { call, uploadFile } from './api.js';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

export const gatesApi = {
  list: () => call('/gates'),
  // Con R2 el archivo va directo del navegador a R2; si no, al servidor.
  upload: async (file, onProgress, storage) => {
    if (storage !== 'r2') return uploadFile(`/gates/files?name=${encodeURIComponent(file.name)}`, file, onProgress);
    const { file: key, uploadUrl } = await call('/gates/files/r2', { method: 'POST', body: { name: file.name, size: file.size } });
    await putToUrl(uploadUrl, file, onProgress);
    return call('/gates/files/r2/confirm', { method: 'POST', body: { file: key, name: file.name } });
  },
  info: (url) => call(`/gates/soundcloud-info?url=${encodeURIComponent(url)}`),
  create: (body) => call('/gates', { method: 'POST', body }),
  update: (id, body) => call(`/gates/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => call(`/gates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  fans: () => call('/fans'),
  removeFan: (id) => call(`/fans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

// PUT a un enlace prefirmado (sin la sesión de la app), informando el avance.
function putToUrl(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`R2 rechazó la subida (${xhr.status}).`)));
    // Un error sin respuesta casi siempre es el CORS del bucket.
    xhr.onerror = () => reject(new Error('No se pudo subir a R2. Revisa que el CORS del bucket permita este sitio.'));
    xhr.send(file);
  });
}

export function gateLinks(base, gate) {
  const url = gate.code ? `${base}/${gate.code}` : `${base}/d/${gate.slug}`;
  return { url, dmUrl: `${url}?ig={username}` };
}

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
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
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
  const [g, setG] = useState(() => ({ ...EMPTY, ...initial, steps: { ...EMPTY.steps, ...initial?.steps } }));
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
    <Card className="page-section my-4">
      <CardHeader><CardTitle>{editing ? 'Editar página' : 'Nueva página de descarga'}</CardTitle></CardHeader>
      <form onSubmit={save} className="contents">
        <CardContent className="grid gap-6">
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
              <Label htmlFor="gate-email" className="font-normal leading-snug">Ofrecer dejar correo, Instagram y SoundCloud para avisarle de nuevos remixes (opcional para el fan, con casilla de aceptación)</Label>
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

          <Collapsible className="grid gap-4">
            <CollapsibleTrigger asChild><Button variant="ghost" type="button" className="justify-self-start">Más opciones</Button></CollapsibleTrigger>
            <CollapsibleContent className="grid gap-4">
              <div className={field}>
                <Label htmlFor="gate-slug">Alias opcional para /d/</Label>
                <Input id="gate-slug" type="text" maxLength={60} value={g.slug} placeholder="mi-remix" onChange={(e) => set('slug')(e.target.value.toLowerCase().replace(/\s+/g, '-'))} />
                <p className={help}>La página tiene un enlace corto permanente. Cambiar este alias solo afecta al enlace alternativo con /d/.</p>
              </div>
              <div className="flex items-center gap-3">
                <Switch id="gate-enabled" checked={g.enabled} onCheckedChange={set('enabled')} />
                <Label htmlFor="gate-enabled">Página activa</Label>
              </div>
            </CollapsibleContent>
          </Collapsible>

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
  ['visits', 'Visitas'], ['comment', 'Comentar', true], ['like', 'Like'], ['repost', 'Repost'],
  ['follow', 'Seguir'], ['downloads', 'Descargas', true], ['signups', 'Dejaron datos'],
];

function GateCard({ gate, base, justCreated, onEdit, onToggle, onDelete, busy, confirm }) {
  const s = gate.stats || {};
  const { url, dmUrl } = gateLinks(base, gate);
  async function askDelete() {
    if (await confirm({ title: `¿Borrar «${gate.title}»?`, description: 'La página deja de funcionar.', confirmLabel: 'Sí, borrar', destructive: true })) onDelete();
  }
  return (
    <Card className="page-section my-4">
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
      <CardContent className="grid gap-6">
        {justCreated && <Notice title="Página creada">Copia el enlace para el DM y pégalo en el botón de tu reel.</Notice>}

        <div className="grid gap-2">
          <Table>
            <TableHeader>
              <TableRow>{STATS.map(([k, label]) => <TableHead key={k} className="text-right">{label}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                {STATS.map(([k, , showPct]) => (
                  <TableCell key={k} className="text-right tabular-nums">
                    {fmt(s[k])}{showPct && <span className="text-muted-foreground"> · {pct(s[k], s.visits)}</span>}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
          {s.connected > 0 && (
            <p className="m-0 text-sm">
              Hecho con SoundCloud: {fmt(s.connected)} {s.connected === 1 ? 'fan conectó' : 'fans conectaron'} · {fmt(s.likeDone)} likes · {fmt(s.repostDone)} reposts · {fmt(s.followDone)} seguidores · {fmt(s.commentDone)} comentarios
            </p>
          )}
          <p className="m-0 text-sm text-muted-foreground">Las columnas cuentan toques en los botones. Lo hecho al conectar SoundCloud sí queda verificado. Cada persona cuenta una vez cada 30 min.</p>
        </div>

        <CopyField id={`dm-${gate.id}`} label="Enlace para el botón del DM" value={dmUrl} hint="En Comentarios y DMs, activa el botón y pega este enlace. Se completará el usuario de Instagram." />
        <CopyField id={`share-${gate.id}`} label="Enlace para compartir (bio, historias)" value={url} />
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

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // que Excel no lo lea como fórmula
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function fansCsv(rows) {
  const head = ['instagram', 'soundcloud', 'correo', 'descargas', 'temas', 'comentarios_ig', 'primera_vez', 'ultima_vez', 'acepto_avisos'];
  const lines = rows.map((r) => [r.instagram, r.soundcloud, r.email, r.downloads.length, [...new Set(r.downloads.map((d) => d.title))].join(' | '), r.comments, r.firstSeen, r.lastSeen, r.consentAt].map(csvCell).join(','));
  return `\uFEFF${[head.join(','), ...lines].join('\r\n')}\r\n`;
}

const SOURCE = { both: 'Comentó y descargó', download: 'Descargó', instagram: 'Comentó en Instagram' };

function Fans() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('all');
  const [confirm, confirmDialog] = useConfirm();

  const load = () => gatesApi.fans().then((r) => setRows(r.fans)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^@/, '');
    return (rows || []).filter((r) =>
      (only === 'all' || (only === 'email' ? r.email : only === 'download' ? r.downloads.length : r.comments)) &&
      (!t || [r.instagram, r.soundcloud, r.email].some((v) => v.includes(t))));
  }, [rows, q, only]);

  function exportCsv() {
    const blob = new Blob([fansCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fans-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function remove(id) {
    if (!(await confirm({ title: '¿Borrar los datos de este fan?', description: 'Borra correo, Instagram y SoundCloud que dejó al descargar.', confirmLabel: 'Borrar datos', destructive: true }))) return;
    setError('');
    try {
      await gatesApi.removeFan(id);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!rows) return error ? <ErrorAlert className="my-4">{error}</ErrorAlert> : <Loading className="my-4">Cargando tus fans…</Loading>;
  const emails = rows.filter((r) => r.email).length;
  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle>{fmt(rows.length)} contactos</CardTitle>
        <CardDescription>
          Comentarios y descargas · {fmt(emails)} con correo
        </CardDescription>
        <CardAction><Button variant="outline" size="sm" onClick={exportCsv} disabled={!shown.length}>Exportar CSV</Button></CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Input type="search" className="min-w-0 flex-1 basis-44" value={q} placeholder="Buscar por usuario o correo" onChange={(e) => setQ(e.target.value)} aria-label="Buscar fans" />
          <Select value={only} onValueChange={setOnly}>
            <SelectTrigger className="w-40" aria-label="Filtrar"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="email">Con correo</SelectItem>
              <SelectItem value="download">Descargaron</SelectItem>
              <SelectItem value="comments">Comentaron</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <ErrorAlert>{error}</ErrorAlert>
        {!rows.length ? (
          <p className="m-0 text-sm text-muted-foreground">Todavía no hay fans. Aparecen cuando FlashReply le responde a alguien o cuando alguien deja sus datos en una página de descarga.</p>
        ) : !shown.length ? (
          <p className="m-0 text-sm text-muted-foreground">Nadie coincide con la búsqueda.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Instagram</TableHead>
                  <TableHead className="hidden md:table-cell">SoundCloud</TableHead>
                  <TableHead className="hidden md:table-cell">Correo</TableHead>
                  <TableHead className="text-right">Descargas</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Comentarios</TableHead>
                  <TableHead className="hidden md:table-cell">Última vez</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.slice(0, 500).map((r) => (
                  <TableRow key={r.id || `ig:${r.instagram}`}>
                    <TableCell>
                      {r.instagram ? <a href={`https://www.instagram.com/${r.instagram}/`} target="_blank" rel="noreferrer" className="font-medium hover:underline">@{r.instagram}</a> : '—'}
                      <div className="text-xs text-muted-foreground">{SOURCE[r.source]}</div>
                      <div className="text-xs text-muted-foreground md:hidden">{[r.email, r.soundcloud && `SoundCloud: ${r.soundcloud}`].filter(Boolean).join(' · ')}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{r.soundcloud ? <a href={`https://soundcloud.com/${r.soundcloud}`} target="_blank" rel="noreferrer" className="hover:underline">{r.soundcloud}</a> : '—'}</TableCell>
                    <TableCell className="hidden md:table-cell">{r.email || '—'}</TableCell>
                    <TableCell className="text-right" title={[...new Set(r.downloads.map((d) => d.title))].join('\n')}>{fmt(r.downloads.length)}</TableCell>
                    <TableCell className="hidden text-right md:table-cell">{fmt(r.comments)}</TableCell>
                    <TableCell className="hidden md:table-cell">{day(r.lastSeen)}</TableCell>
                    <TableCell className="text-right">
                      {r.id && <ActionsMenu label={`Acciones de ${r.instagram || r.email || 'contacto'}`}>
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(r.id)}>Borrar datos de descarga</DropdownMenuItem>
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
export default function Downloads({ part }) {
  const [tabView, setView] = useState('pages');
  const view = part || tabView;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null · {} (nueva) · gate
  const [created, setCreated] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  const load = () => gatesApi.list().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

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

      {view === 'fans' && <Fans />}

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
          {data && !editing && [...data.gates].reverse().map((g) => (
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
        </>
      )}
    </div>
  );
}
