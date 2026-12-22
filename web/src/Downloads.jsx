import { ActionsMenu } from '@/components/workspace';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
// Pestaña «Descargas y fans»: páginas de descarga de remixes que mandan primero a SoundCloud
// (comentar, like, repost, seguir) y después ofrecen el archivo, y la lista de fans.
import { useEffect, useMemo, useState } from 'react';
import { call } from './api.js';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

export const gatesApi = {
  list: () => call('/gates'),
  info: (url) => call(`/gates/soundcloud-info?url=${encodeURIComponent(url)}`),
  create: (body) => call('/gates', { method: 'POST', body }),
  update: (id, body) => call(`/gates/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => call(`/gates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  fans: () => call('/fans'),
  removeFan: (id) => call(`/fans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export function gateLinks(base, gate) {
  const url = gate.code ? `${base}/${gate.code}` : `${base}/d/${gate.slug}`;
  return { url, dmUrl: `${url}?ig={username}` };
}

const STEPS = [
  ['comment', 'Comentar', 'el paso principal: botón grande'],
  ['like', 'Dar like', ''],
  ['repost', 'Repostear', ''],
  ['follow', 'Seguir tu perfil', ''],
];
const EMPTY = {
  soundcloudUrl: '',
  title: '',
  artist: '',
  description: '',
  downloadUrl: '',
  artworkUrl: '',
  commentPrompt: '',
  slug: '',
  steps: { comment: true, like: true, repost: true, follow: true },
  askEmail: true,
  showPlayer: true,
  enabled: true,
};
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

function GateForm({ initial, onSaved, onCancel }) {
  const [g, setG] = useState(() => ({ ...EMPTY, ...initial, steps: { ...EMPTY.steps, ...initial?.steps } }));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [infoNote, setInfoNote] = useState('');
  const set = (k) => (v) => setG((x) => ({ ...x, [k]: v }));
  const editing = Boolean(initial?.id);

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
      const saved = editing ? await gatesApi.update(initial.id, g) : await gatesApi.create(g);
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

          <div className={field}>
            <Label htmlFor="gate-file">Enlace del archivo</Label>
            <Input id="gate-file" type="url" inputMode="url" required value={g.downloadUrl} placeholder="https://drive.google.com/…" onChange={(e) => set('downloadUrl')(e.target.value)} />
            <p className={help}>Google Drive, Dropbox o donde lo tengas, con acceso para cualquiera que tenga el enlace. No se muestra en la página: se abre al tocar «Descargar».</p>
          </div>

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
            <legend className="mb-1 text-sm font-medium">Paso 1: pasar por SoundCloud</legend>
            <p className={help}>Son invitaciones: la descarga queda disponible igual, porque SoundCloud no permite exigirlas a cambio de un archivo.</p>
            {STEPS.map(([k, label, note]) => (
              <div key={k} className="flex items-center gap-3">
                <Checkbox id={`step-${k}`} checked={g.steps[k]} onCheckedChange={(v) => setG((x) => ({ ...x, steps: { ...x.steps, [k]: v === true } }))} />
                <Label htmlFor={`step-${k}`} className="font-normal">{label}{note && <span className="text-muted-foreground"> ({note})</span>}</Label>
              </div>
            ))}
            {g.steps.comment && (
              <div className={field}>
                <Label htmlFor="gate-prompt">Frase que invita a comentar</Label>
                <Input id="gate-prompt" type="text" maxLength={160} value={g.commentPrompt} placeholder="Déjame un comentario con lo que te pareció. Los leo todos." onChange={(e) => set('commentPrompt')(e.target.value)} />
              </div>
            )}
          </fieldset>

          <fieldset className="m-0 grid gap-3 border-0 p-0">
            <legend className="mb-1 text-sm font-medium">Paso 2: descarga</legend>
            <div className="flex items-start gap-3">
              <Switch id="gate-email" checked={g.askEmail} onCheckedChange={set('askEmail')} />
              <Label htmlFor="gate-email" className="font-normal leading-snug">Ofrecer dejar correo, Instagram y SoundCloud para avisarle de nuevos remixes (opcional para el fan, con casilla de aceptación)</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="gate-player" checked={g.showPlayer} onCheckedChange={set('showPlayer')} />
              <Label htmlFor="gate-player" className="font-normal">Mostrar el reproductor de SoundCloud arriba</Label>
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
          <p className="m-0 text-sm text-muted-foreground">Cuenta toques en los botones, no si la persona terminó comentando: SoundCloud no lo informa. Cada persona cuenta una vez cada 30 min.</p>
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
