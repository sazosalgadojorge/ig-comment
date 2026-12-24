import { Views, useColumns, selectClass } from './Views';
import { usePreference } from './preferences';
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

const METRIC_NAMES = { views: 'Vistas', reach: 'Alcance', likes: 'Me gusta', comments: 'Comentarios', shares: 'Compartidos', saved: 'Guardados' };
const GRADUATION = {
  MANUAL: 'Decidir en Instagram',
  SS_PERFORMANCE: 'Compartir si tiene buen rendimiento',
};
const STATUS = { publishing: 'publicando…', published: 'publicado', failed: 'falló' };

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const date = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

// Cuántas veces el total de las resubidas supera al original (p. ej. "3.5×").
const ratio = (gained, original) => (gained && original ? `${(gained / original).toFixed(1)}×` : null);

function MetricsTable({ metrics, rows, className, sort }) {
  const ordered = [...rows];
  if (metrics.includes(sort)) ordered.sort((a, b) => Number(!!a.total) - Number(!!b.total) || (b.values?.[sort] ?? -1) - (a.values?.[sort] ?? -1));
  return (
    <Table className={className}>
      <TableHeader>
        <TableRow>
          <TableHead><span className="sr-only">Publicación</span></TableHead>
          {metrics.map((m) => <TableHead key={m} className="text-right">{METRIC_NAMES[m] || m}</TableHead>)}
        </TableRow>
      </TableHeader>
      <TableBody>
        {ordered.map((r) => (
          <TableRow key={r.key} className={r.total ? 'border-t-2 bg-muted/40 font-semibold hover:bg-muted/40' : r.muted ? 'text-muted-foreground' : undefined}>
            <TableCell>
              {r.link ? <a href={r.link} target="_blank" rel="noreferrer" className="hover:underline">{r.label}</a> : r.label}
              {r.error && <div className="text-xs text-muted-foreground">Sin métricas: {r.error}</div>}
            </TableCell>
            {metrics.map((m) => <TableCell key={m} className="text-right tabular-nums">{fmt(r.values?.[m])}</TableCell>)}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RepostMetrics({ data }) {
  const { metrics, groups, total } = data;
  const cols = useColumns('repostMetrics', [null, ...metrics.map((m) => METRIC_NAMES[m] || m)]);
  const [sort, setSort] = usePreference('repostMetrics.sort', '');
  const tiles = ['views', 'reach', 'likes', 'saved', 'shares'].filter((m) => metrics.includes(m));
  return (
    <>
      <div className="grid gap-2">
        <p className="m-0 text-sm text-muted-foreground">
          Lo que ganaste gracias a las resubidas en {groups.length} {groups.length === 1 ? 'reel' : 'reels'}, sin contar lo que ya tenían los originales.
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {tiles.map((m) => (
            <div key={m} className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">{METRIC_NAMES[m]} extra</div>
              <div className="text-2xl font-semibold tabular-nums">+{fmt(total[m])}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex justify-end">
        <Views name="repostMetrics" control={cols.control}>
          <select className={selectClass} value={sort} aria-label="Ordenar filas" onChange={(e) => setSort(e.target.value)}>
            <option value="">Orden por fecha</option>
            {metrics.map((m) => <option key={m} value={m}>Más {(METRIC_NAMES[m] || m).toLowerCase()} primero</option>)}
          </select>
        </Views>
      </div>
      {groups.map((g) => {
        const x = ratio(g.gained?.views, g.original.metrics?.views);
        return (
          <section key={g.originalId} className="grid gap-2 rounded-lg border p-4">
            <div className="grid gap-1">
              <p className="m-0 truncate font-medium" title={g.caption}>{g.caption || '(sin texto)'}</p>
              <p className="m-0 text-sm text-muted-foreground">
                {g.reposts.length} {g.reposts.length === 1 ? 'resubida' : 'resubidas'} · sumaron <span className="font-medium text-foreground">{fmt(g.gained?.views)} vistas</span>
                {x && <> — <span className="font-medium text-foreground">{x}</span> lo que hizo el original</>}
              </p>
            </div>
            <MetricsTable
              metrics={metrics}
              className={cols.className}
              sort={sort}
              rows={[
                { key: 'o', label: 'Original', link: g.permalink, values: g.original.metrics, error: g.original.error, muted: true },
                ...g.reposts.map((r, i) => ({ key: r.id, label: `Resubida ${i + 1} · ${new Date(r.at).toLocaleDateString()}`, link: r.permalink, values: r.metrics, error: r.error })),
                { key: 't', label: 'Total resubidas', values: g.gained, total: true },
              ]}
            />
          </section>
        );
      })}
    </>
  );
}

const RUN_STATUS = {
  'dry-run': 'Modo prueba: se habría resubido',
  started: 'Resubida iniciada',
  publishing: 'Publicando',
  published: 'Publicado',
  failed: 'Falló',
  skipped: 'No se resubió nada',
  waiting: 'En espera',
  error: 'Error',
};

// Resubida automática diaria: cola de reels + ganchos que rotan delante de la descripción original.
function Schedule({ reels, repostIds, onRan }) {
  const [s, setS] = useState(null);
  const [hooksText, setHooksText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [add, setAdd] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  const apply = (d) => {
    setS(d);
    setHooksText(d.hooks.join('\n'));
    setDirty(false);
  };
  useEffect(() => { api.repostSchedule().then(apply).catch((e) => setError(e.message)); }, []);
  if (!s) return error ? <ErrorAlert className="my-4" title="Resubida automática diaria">{error}</ErrorAlert> : null;

  const change = (k, v) => { setS((p) => ({ ...p, [k]: v })); setDirty(true); };
  const hooks = hooksText.split('\n').map((h) => h.trim()).filter(Boolean);
  const byId = (id) => reels.find((m) => m.id === id);
  const move = (i, d) => {
    const q = [...s.queue];
    [q[i], q[i + d]] = [q[i + d], q[i]];
    change('queue', q);
  };

  async function save(extra = {}) {
    const next = { ...s, hooks, ...extra };
    if (next.enabled && !next.dryRun && !(s.enabled && !s.dryRun) && !(await confirm({
      title: '¿Activar la resubida diaria real?',
      description: `Se publicará un reel de prueba REAL cada día a las ${next.time}, tomado de tu cola.`,
      confirmLabel: 'Activar',
    }))) return;
    setBusy('save');
    setError('');
    try {
      apply(await api.saveRepostSchedule({ enabled: next.enabled, time: next.time, dryRun: next.dryRun, graduation: next.graduation, queue: next.queue, hooks: next.hooks }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function runNow() {
    if (dirty) return setError('Guarda los cambios antes de probar.');
    if (!s.dryRun && !(await confirm({
      title: '¿Publicar ahora de verdad?',
      description: 'Modo prueba desactivado: si un reel de la cola cumple las reglas, se publicará DE VERDAD ahora y cuenta como la resubida de hoy.',
      confirmLabel: 'Seguir',
    }))) return;
    setBusy('run');
    setError('');
    try {
      apply(await api.runRepostSchedule());
      onRan();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  const last = s.last;
  const available = reels.filter((m) => !repostIds.has(m.id) && !s.queue.includes(m.id));

  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle>Resubida automática diaria</CardTitle>
        <CardDescription>
          Cada día se publica el primer reel disponible con un gancho distinto y pasa al final de la cola.
          {s.next && <> Próxima: {s.next} ({s.timeZone}).</>}
        </CardDescription>
        <CardAction><Badge variant={!s.enabled ? 'outline' : s.dryRun ? 'secondary' : 'default'}>{s.enabled ? (s.dryRun ? 'Activa (prueba)' : 'Activa') : 'Apagada'}</Badge></CardAction>
      </CardHeader>
      <CardContent className="grid gap-6">
        <ErrorAlert>{error}</ErrorAlert>

        <div className="grid min-w-0 gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
          <div className="grid gap-2">
            <Label htmlFor="repost-time">Hora</Label>
            <Input id="repost-time" type="time" className="w-32" value={s.time} onChange={(e) => change('time', e.target.value)} />
          </div>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="repost-graduation">Paso a seguidores</Label>
            <Select value={s.graduation} onValueChange={(v) => change('graduation', v)}>
              <SelectTrigger id="repost-graduation" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(GRADUATION).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Switch id="repost-dry" checked={s.dryRun} onCheckedChange={(v) => change('dryRun', v)} />
          <Label htmlFor="repost-dry">Modo prueba (revisa sin publicar)</Label>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="repost-hooks">Ganchos</Label>
          <Textarea id="repost-hooks" rows={4} value={hooksText} placeholder={'Nadie habla de esto 👀\nGuarda esto para después'} onChange={(e) => { setHooksText(e.target.value); setDirty(true); }} />
          <p className="m-0 text-sm text-muted-foreground">Escribe uno por línea. Se agrega antes de la descripción original.</p>
        </div>

        <div className="grid min-w-0 gap-2">
          <Label>Cola ({s.queue.length} reels, en orden)</Label>
          {s.queue.length > 0 && (
            <Table>
              <TableBody>
                {s.queue.map((id, i) => (
                  <TableRow key={id}>
                    <TableCell className="w-8 text-muted-foreground">{i + 1}</TableCell>
                    <TableCell className="max-w-0 w-full truncate">{byId(id) ? byId(id).caption || '(sin texto)' : `Reel ${id}`}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" aria-label="Subir" title="Subir" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp /></Button>
                        <Button variant="ghost" size="icon" aria-label="Bajar" title="Bajar" onClick={() => move(i, 1)} disabled={i === s.queue.length - 1}><ArrowDown /></Button>
                        <Button variant="ghost" size="icon" aria-label="Quitar" title="Quitar" onClick={() => change('queue', s.queue.filter((x) => x !== id))}><X /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="flex flex-wrap gap-2">
            <Select value={add} onValueChange={setAdd}>
              <SelectTrigger className="w-full min-w-0 sm:w-72" aria-label="Agregar un reel a la cola"><SelectValue placeholder="Agregar un reel a la cola…" /></SelectTrigger>
              <SelectContent>
                {available.map((m) => (
                  <SelectItem key={m.id} value={m.id}>{new Date(m.timestamp).toLocaleDateString()} · {(m.caption || '(sin texto)').slice(0, 60)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={() => { if (add) { change('queue', [...s.queue, add]); setAdd(''); } }} disabled={!add}>Agregar</Button>
          </div>
        </div>

        {last && (
          <Notice title={`${RUN_STATUS[last.status] || last.status} · ${date(last.at)}`} variant={last.status === 'error' || last.status === 'failed' ? 'destructive' : undefined}>
            {[last.message, last.error].filter(Boolean).join(' · ')}
            {last.permalink && <> <a href={last.permalink} target="_blank" rel="noreferrer" className="underline">Ver en Instagram</a></>}
            {last.caption && <div>{last.caption.slice(0, 160)}</div>}
            {last.skipped?.length > 0 && (
              <ul className="m-0 list-disc pl-4">
                {last.skipped.map((x) => <li key={x.id}>Saltado «{x.caption || x.id}»: {x.reason}</li>)}
              </ul>
            )}
          </Notice>
        )}
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button variant="outline" onClick={() => save()} disabled={Boolean(busy) || !dirty}>{busy === 'save' ? 'Guardando…' : 'Guardar cambios'}</Button>
        {s.enabled
          ? <Button variant="outline" onClick={() => save({ enabled: false })} disabled={Boolean(busy)}>Apagar</Button>
          : <Button onClick={() => save({ enabled: true })} disabled={Boolean(busy) || !s.queue.length || !hooks.length}>{s.dryRun ? 'Activar en modo prueba' : 'Activar (publica de verdad)'}</Button>}
        <Button variant="outline" onClick={runNow} disabled={Boolean(busy) || !s.queue.length || !hooks.length}>{busy === 'run' ? 'Revisando…' : 'Probar ahora'}</Button>
      </CardFooter>
    </Card>
  );
}

// Resubir un reel propio como reel de prueba y ver cuánto suman las resubidas.
// part: 'repost' (resubir, resubida diaria e historial), 'metrics' (cuánto suman) o nada (todo, como antes).
export default function Reposts({ part }) {
  const historyCols = useColumns('reposts', [null, 'Estado', 'Descripción']);
  const [reverse, setReverse] = usePreference('reposts.reverse', false);
  const [reels, setReels] = useState([]);
  const [data, setData] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [originalId, setOriginalId] = useState('');
  const [caption, setCaption] = useState('');
  const [graduation, setGraduation] = useState('MANUAL');
  const [thumb, setThumb] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const poll = useRef(null);
  const [confirm, confirmDialog] = useConfirm();

  const repostIds = new Set((data?.entries || []).map((e) => e.id).filter(Boolean));
  const original = reels.find((m) => m.id === originalId);
  const running = data?.current?.status === 'running';

  async function refresh() {
    const d = await api.reposts();
    setData(d);
    return d;
  }

  async function loadReels() {
    const list = await api.media(true);
    setReels(list.filter((m) => m.media_type === 'VIDEO'));
  }

  async function loadMetrics() {
    setLoadingMetrics(true);
    try {
      setMetrics(await api.repostMetrics());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingMetrics(false);
    }
  }

  // Mientras se publica, revisa el estado cada 3 s.
  function watch() {
    clearTimeout(poll.current);
    const tick = async () => {
      try {
        const d = await refresh();
        if (d.current?.status === 'running') poll.current = setTimeout(tick, 3000);
        else if (d.current?.status === 'finished') {
          loadReels();
          loadMetrics();
        }
      } catch (e) {
        setError(e.message);
      }
    };
    tick();
  }

  useEffect(() => {
    Promise.all([refresh(), loadReels()])
      .then(([d]) => {
        if (d.current?.status === 'running') watch();
        if (d.entries.some((e) => e.status === 'published')) loadMetrics();
      })
      .catch((e) => setError(e.message));
    return () => clearTimeout(poll.current);
  }, []);

  function choose(id) {
    setOriginalId(id);
    setPreview(null);
    setError('');
    setCaption(reels.find((m) => m.id === id)?.caption || '');
  }

  async function submit() {
    setError('');
    setPreview(null);
    if (!dryRun && !(await confirm({
      title: '¿Publicar el reel de prueba?',
      description: 'Se publicará un reel de prueba REAL en tu cuenta. Lo verán primero personas que no te siguen.',
      confirmLabel: 'Publicar',
    }))) return;
    setBusy(true);
    try {
      const r = await api.startRepost({ originalId, caption, graduation, thumbOffsetSec: thumb, dryRun });
      if (r.dryRun) setPreview(r);
      else watch();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const rules = data?.rules;
  const current = data?.current;

  const showRepost = part !== 'metrics';
  const showMetrics = part !== 'repost';

  return (
    <>
      {confirmDialog}
      {showRepost && (
        <Tabs defaultValue="now" className="mt-4">
          <TabsList variant="line" aria-label="Tipo de resubida">
            <TabsTrigger value="now">Una vez</TabsTrigger>
            <TabsTrigger value="schedule">Automática</TabsTrigger>
          </TabsList>
          {rules && (
            <section className="mt-3 rounded-lg bg-muted/50 p-4 text-sm">
              <h3 className="font-medium">Requisitos para resubir un reel</h3>
              <ul className="mt-2 grid list-disc gap-x-8 gap-y-1 pl-4 text-muted-foreground lg:grid-cols-2">
                <li>Máximo {rules.maxPerDay} resubidas en 24 h, con al menos {rules.minGapHours} h entre ellas.</li>
                <li>El reel debe tener más de {rules.minAgeDays} días.</li>
                <li>Hasta {rules.maxPerOriginal} resubidas por reel, una cada {rules.cooldownDays} días.</li>
                <li>Usa una descripción distinta de todas las anteriores.</li>
              </ul>
            </section>
          )}
          <TabsContent value="now" forceMount className="data-[state=inactive]:hidden">
            <Card className="page-section my-4">
              <CardHeader>
                <CardTitle>Resubir como reel de prueba</CardTitle>
                <CardDescription>
                  Instagram lo mostrará primero a personas que no te siguen.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6">
                <ErrorAlert>{error}</ErrorAlert>

                <div className="grid gap-2">
                  <Label htmlFor="repost-original">Reel original</Label>
                  <Select value={originalId} onValueChange={choose} disabled={running}>
                    <SelectTrigger id="repost-original" className="w-full"><SelectValue placeholder="Selecciona un reel…" /></SelectTrigger>
                    <SelectContent>
                      {reels.map((m) => (
                        <SelectItem key={m.id} value={m.id} disabled={repostIds.has(m.id)}>
                          {new Date(m.timestamp).toLocaleDateString()} · {repostIds.has(m.id) ? '(resubida) ' : ''}{(m.caption || '(sin texto)').slice(0, 60)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {original?.permalink && <div><Button variant="outline" size="sm" asChild><a href={original.permalink} target="_blank" rel="noreferrer">Ver original en Instagram</a></Button></div>}
                </div>

                {original && (
                  <>
                    <div className="grid gap-2">
                      <Label htmlFor="repost-caption">Descripción nueva ({caption.length}/2200)</Label>
                      <Textarea id="repost-caption" rows={5} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={running} />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="repost-thumb">Portada: segundo del video (opcional)</Label>
                      <Input id="repost-thumb" type="text" inputMode="decimal" className="w-32" value={thumb} placeholder="p. ej. 2.5" onChange={(e) => setThumb(e.target.value.replace(',', '.'))} disabled={running} />
                      <p className="m-0 text-sm text-muted-foreground">Usar otro cuadro que el original ayuda a que no se vea igual.</p>
                    </div>
                    <div className="grid gap-3">
                      <Label>¿Cuándo lo ven tus seguidores?</Label>
                      <RadioGroup value={graduation} onValueChange={setGraduation} disabled={running}>
                        {Object.entries(GRADUATION).map(([k, label]) => (
                          <div key={k} className="flex items-center gap-3">
                            <RadioGroupItem id={`grad-${k}`} value={k} />
                            <Label htmlFor={`grad-${k}`} className="font-normal">{label}{k === 'MANUAL' && ' (recomendado)'}</Label>
                          </div>
                        ))}
                      </RadioGroup>
                    </div>
                    <div className="flex items-center gap-3">
                      <Switch id="repost-now-dry" checked={dryRun} onCheckedChange={setDryRun} disabled={running} />
                      <Label htmlFor="repost-now-dry">Modo prueba (revisa las reglas sin publicar nada)</Label>
                    </div>
                    <div>
                      <Button onClick={submit} disabled={busy || running}>{dryRun ? 'Revisar' : 'Publicar reel de prueba'}</Button>
                    </div>
                  </>
                )}

                {preview && (
                  <Notice title="Todo en orden: se puede resubir">
                    {preview.limit?.total ? `Publicaciones por API en las últimas 24 h: ${preview.limit.used}/${preview.limit.total}. ` : ''}Quita el Modo prueba para publicarlo.
                  </Notice>
                )}
                {current && (current.status === 'error'
                  ? <ErrorAlert title={current.step}>{current.error}</ErrorAlert>
                  : (
                    <Notice title={current.step}>
                      {current.status === 'running' && 'Puede tardar unos minutos. '}
                      {current.error}
                      {current.permalink && <a href={current.permalink} target="_blank" rel="noreferrer" className="underline">Ver reel de prueba</a>}
                    </Notice>
                  ))}
                {current?.status === 'running' && <Loading>Publicando…</Loading>}
                <p className="text-sm text-muted-foreground">
                  La música de la biblioteca de Instagram puede perderse al resubir el reel. Si Meta no puede descargar el video,
                  el servidor puede ofrecerlo temporalmente con PUBLIC_URL{data && (data.publicUrl ? ' (configurada)' : ' (sin configurar)')}.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="schedule" forceMount className="data-[state=inactive]:hidden">
            <Schedule reels={reels} repostIds={repostIds} onRan={() => refresh().catch(() => {})} />
          </TabsContent>
        </Tabs>
      )}

      {showMetrics && (
        <Card className="page-section my-4">
          <CardHeader>
            <CardTitle>Cuánto suman las resubidas</CardTitle>
            <CardDescription>Se actualizan cada 10 minutos; Meta puede tardar en reflejar los cambios.</CardDescription>
            <CardAction><Button variant="outline" size="sm" onClick={loadMetrics} disabled={loadingMetrics}>{loadingMetrics ? 'Cargando…' : 'Actualizar'}</Button></CardAction>
          </CardHeader>
          <CardContent className="grid gap-6">
            {metrics && !metrics.groups.length && <p className="m-0 text-sm text-muted-foreground">Todavía no hay resubidas publicadas.</p>}
            {metrics?.groups.length > 0 && <RepostMetrics data={metrics} />}
          </CardContent>
        </Card>
      )}

      {showRepost && data?.entries.length > 0 && (
        <Card className="page-section my-4">
          <CardHeader><CardTitle>Historial de resubidas</CardTitle></CardHeader>
          <CardContent>
            <Views name="reposts" control={historyCols.control}>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reverse} onChange={() => setReverse(!reverse)} />Invertir orden</label>
            </Views>
            <Table className={historyCols.className}>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Descripción</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(reverse ? [...data.entries].reverse() : data.entries).map((e) => (
                  <TableRow key={e.key}>
                    <TableCell className="align-top">{date(e.at)}</TableCell>
                    <TableCell className="align-top">
                      <Badge variant={e.status === 'failed' ? 'destructive' : e.status === 'published' ? 'default' : 'secondary'}>{STATUS[e.status] || e.status}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div>{(e.caption || '').slice(0, 120)}</div>
                      <div className="text-xs text-muted-foreground">
                        {e.graduation === 'MANUAL' ? 'Paso a seguidores manual' : 'Paso automático'}
                        {e.error && ` · ${e.error}`}
                        {e.permalink && <> · <a href={e.permalink} target="_blank" rel="noreferrer" className="underline">ver</a></>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}
