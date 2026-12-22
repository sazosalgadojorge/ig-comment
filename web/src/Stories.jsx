import Templates from './Templates';
import { usePreference } from './preferences';
import { Views, useColumns, selectClass } from './Views';
import { useEffect, useState } from 'react';
import { FlowStep } from '@/components/workspace';
import { MessagePreview } from '@/components/MessagePreview';
import { CircleCheck, Circle, Plus, X, AtSign, MessageCircle, SlidersHorizontal } from 'lucide-react';
import { api } from './api.js';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const pct = (n) => (n == null ? '' : ` (${n}%)`);
const date = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '—');
const COOLDOWNS = [1, 3, 7, 14, 30];

const KIND = { mention: 'Mención', reply: 'Respuesta' };
const STATUS = {
  pending: 'En cola',
  sent: 'DM enviado',
  'dry-run': 'Prueba (no enviado)',
  skipped: 'No se envió',
  ignored: 'Ignorado',
  failed: 'Falló',
};

// Mensajes con variantes: a cada persona le llega una al azar.
function Variants({ list, onChange, placeholder, disabled }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="grid gap-2">
      {list.map((t, i) => (
        <div className="flex items-start gap-2" key={i}>
          <Textarea rows={2} value={t} maxLength={1000} placeholder={placeholder} disabled={disabled} onChange={(e) => set(i, e.target.value)} aria-label={`Mensaje ${i + 1}`} />
          {list.length > 1 && (
            <Button variant="ghost" size="icon" type="button" aria-label="Quitar variante" title="Quitar variante"
              onClick={() => onChange(list.filter((_, j) => j !== i))} disabled={disabled}><X /></Button>
          )}
        </div>
      ))}
      {list.length < 10 && (
        <div><Button variant="outline" size="sm" type="button" onClick={() => onChange([...list, ''])} disabled={disabled}><Plus />Otra variante</Button></div>
      )}
    </div>
  );
}

// Lo mínimo para que lleguen los avisos de Meta: URL pública, token de verificación y secreto de la app.
export const webhookReady = (webhook) => Boolean(webhook?.url && webhook.verifyToken && webhook.secret);

export function Setup({ webhook, lastWebhookAt, onSubscribed }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const items = [
    { ok: Boolean(webhook.url), label: 'URL pública', detail: webhook.url || 'Falta PUBLIC_URL en las variables de Railway' },
    { ok: webhook.verifyToken, label: 'Token de verificación', detail: webhook.verifyToken ? 'IG_WEBHOOK_VERIFY_TOKEN listo' : 'Falta IG_WEBHOOK_VERIFY_TOKEN' },
    { ok: webhook.secret, label: 'Secreto de la app', detail: webhook.secret ? 'IG_APP_SECRET listo' : 'Falta IG_APP_SECRET (sin él se ignoran los avisos)' },
    { ok: Boolean(lastWebhookAt), label: 'Avisos de Meta', detail: lastWebhookAt ? `Último: ${date(lastWebhookAt)}` : 'Todavía no llega ninguno desde que arrancó el servidor' },
  ];
  const ready = items.slice(0, 3).every((i) => i.ok);
  const [open, setOpen] = useState(!ready && Boolean(onSubscribed));

  async function subscribe() {
    setBusy(true);
    setMsg('');
    try {
      await api.subscribeStories();
      setMsg('Listo: tu cuenta quedó suscrita a los avisos de mensajes.');
      onSubscribed?.();
    } catch (e) {
      setMsg(`No se pudo: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="grid gap-3 rounded-lg bg-muted/60 p-4 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">Avisos de historias <Badge variant={ready ? 'secondary' : 'outline'}>{ready ? 'Listos' : 'Falta configurar'}</Badge></span>
        <CollapsibleTrigger asChild><Button variant="ghost" size="sm">{open ? 'Ocultar' : 'Ver detalle'}</Button></CollapsibleTrigger>
      </div>
      <CollapsibleContent className="grid gap-3">
        <ul className="m-0 grid list-none gap-2 p-0">
          {items.map((i) => (
            <li key={i.label} className="flex items-start gap-2 text-sm">
              {i.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
              <div><div className="font-medium">{i.label}</div><div className="text-muted-foreground">{i.detail}</div></div>
            </li>
          ))}
        </ul>
        <p className="m-0 text-sm text-muted-foreground">
          En tu app de Meta: Instagram → Webhooks, pega la URL y el token de verificación y suscribe el campo «messages».
          La app tiene que estar en modo Live para que Meta mande avisos.
        </p>
        {webhook.canSubscribe && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={subscribe} disabled={busy || !ready}>{busy ? 'Activando…' : 'Activar avisos en mi cuenta'}</Button>
            {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function Replies({ data, webhook, mock, onChange, onReload }) {
  const [c, setC] = useState(data.config);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState('mention');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => {
    if (!dirty) setC(data.config);
  }, [data.config]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (patch) => { setC((p) => ({ ...p, ...patch })); setDirty(true); setSaved(''); };
  const kind = (k, patch) => change({ [k]: { ...c[k], ...patch } });

  async function save() {
    const real = c.enabled && !c.dryRun;
    const wasReal = data.config.enabled && !data.config.dryRun;
    if (real && !wasReal && !(await confirm({
      title: '¿Enviar DMs reales?',
      description: 'Modo prueba apagado: desde ahora se enviarán DMs REALES a quienes te mencionen o respondan tus historias.',
      confirmLabel: 'Guardar',
    }))) return;
    setBusy(true);
    setError('');
    try {
      const clean = (list) => list.map((t) => t.trim()).filter(Boolean);
      const next = { ...c, mention: { ...c.mention, templates: clean(c.mention.templates) }, reply: { ...c.reply, templates: clean(c.reply.templates) } };
      const r = await api.saveStoryReplies(next);
      setC(r.config);
      setDirty(false);
      setSaved('Guardado');
      onChange(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function simulate(k, same) {
    setError('');
    try {
      onChange(await api.simulateStory(k, same));
    } catch (e) {
      setError(e.message);
    }
  }

  const state = !data.config.enabled ? 'Apagadas' : data.config.dryRun ? 'En prueba' : 'Encendidas';
  const t = data.totals;
  const selected = c[preview].on || (!c.mention.on && !c.reply.on) ? preview : c.mention.on ? 'mention' : 'reply';
  const templates = c[selected].templates.map((v) => v.trim()).filter(Boolean);
  return (
    <>
      {confirmDialog}
      <Card className="page-section my-4">
        <CardHeader>
          <CardTitle>Respuestas automáticas</CardTitle>
          <CardDescription>Envía un DM dentro de las 24 horas siguientes al aviso. Máximo {data.limit} por hora.</CardDescription>
          <CardAction><Badge variant={!data.config.enabled ? 'outline' : data.config.dryRun ? 'secondary' : 'default'}>{state}</Badge></CardAction>
        </CardHeader>
        <CardContent className="grid gap-6">
          {/* Ya conectado, la configuración vive en Ajustes; aquí solo aparece si falta algo. */}
          {!webhookReady(webhook) && <Setup webhook={webhook} lastWebhookAt={data.lastWebhookAt} />}
          <ErrorAlert>{error}</ErrorAlert>

          <div className="delivery-layout">
            <div className="grid min-w-0 gap-6">
              {Object.entries(KIND).map(([k, label]) => (
                <FlowStep key={k} icon={k === 'mention' ? AtSign : MessageCircle}
                  title={k === 'mention' ? 'Cuando te mencionan' : 'Cuando responden tu historia'}
                  help="Usa {username} para incluir el nombre. Se elige una variante al azar.">
                  <div className="flex items-center gap-3">
                    <Checkbox id={`kind-${k}`} checked={c[k].on} onCheckedChange={(v) => { kind(k, { on: v === true }); if (v) setPreview(k); }} />
                    <Label htmlFor={`kind-${k}`}>{k === 'mention' ? 'Responder menciones' : 'Responder mensajes'}</Label>
                  </div>
                  {c[k].on && (
                    <div className="grid gap-3" onFocus={() => setPreview(k)} role="group" aria-label={label}>
                      {k === 'reply' && <div className="grid gap-2">
                        <Label htmlFor="reply-keywords">Palabras clave (opcional)</Label>
                        <Input id="reply-keywords" value={c.reply.keywords} placeholder="Ej. link, info" onChange={(e) => kind('reply', { keywords: e.target.value })} />
                      </div>}
                      <Templates group="stories" value={c[k].templates} apply={(templates) => kind(k, { templates })} disabled={busy} />
                      <Variants list={c[k].templates.length ? c[k].templates : ['']} placeholder="Escribe tu mensaje…" onChange={(templates) => kind(k, { templates })} />
                    </div>
                  )}
                </FlowStep>
              ))}
              <FlowStep icon={SlidersHorizontal} title="Frecuencia">
                <div className="flex flex-wrap items-center gap-3">
                  <Label htmlFor="stories-cooldown">No repetir a la misma persona durante</Label>
                  <Select value={String(c.cooldownDays)} onValueChange={(v) => change({ cooldownDays: Number(v) })}>
                    <SelectTrigger id="stories-cooldown" className="w-28"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {COOLDOWNS.map((d) => <SelectItem key={d} value={String(d)}>{d} {d === 1 ? 'día' : 'días'}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </FlowStep>
            </div>
            <aside className="grid min-w-0 gap-4 border-t pt-5">
              <h2 className="font-semibold">Vista previa</h2>
              {c.mention.on && c.reply.on && (
                <div className="flex gap-1">{Object.entries(KIND).map(([key, text]) => (
                  <Button key={key} variant={key === selected ? 'secondary' : 'ghost'} aria-pressed={key === selected} size="sm" onClick={() => setPreview(key)}>{text}</Button>
                ))}</div>
              )}
              {c[selected].on && templates.length
                ? <MessagePreview key={selected} messages={{ templates }} />
                : <p className="text-sm text-muted-foreground">Activa una opción y escribe el mensaje para verlo aquí.</p>}
              <div className="flex items-center justify-between gap-3 border-t pt-4">
                <Label htmlFor="stories-on">Activar respuestas</Label>
                <Switch id="stories-on" checked={c.enabled} onCheckedChange={(v) => change({ enabled: v })} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="stories-dry">Modo prueba</Label>
                <Switch id="stories-dry" checked={c.dryRun} onCheckedChange={(v) => change({ dryRun: v })} />
              </div>
              <p className="text-sm text-muted-foreground">{!c.enabled ? 'Las respuestas quedarán apagadas.' : c.dryRun ? 'Simula sin enviar nada.' : 'Se enviarán mensajes reales.'}</p>
              <Button onClick={save} disabled={busy || !dirty}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
              <span className="text-xs text-muted-foreground" role="status">{dirty ? 'Cambios sin guardar' : saved}</span>
            </aside>
          </div>

          {c.enabled && !c.mention.on && !c.reply.on && (
            <Notice title="Ningún tipo marcado">Están encendidas pero sin ningún tipo marcado: marca menciones, respuestas o ambas.</Notice>
          )}
        </CardContent>
        {mock && (
          <CardFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={() => simulate('mention')}>Simular mención</Button>
            <Button variant="outline" onClick={() => simulate('reply')}>Simular respuesta</Button>
            <Button variant="outline" onClick={() => simulate('mention', true)}>Simular misma persona</Button>
          </CardFooter>
        )}
      </Card>

      <Card className="page-section my-4">
        <CardHeader>
          <CardTitle>Últimos avisos</CardTitle>
          <CardDescription>
            {fmt(t.sent)} enviados · {fmt(t.dryRun)} en prueba · {fmt(t.skipped)} sin enviar · {fmt(t.failed)} fallidos{t.pending ? ` · ${t.pending} en cola` : ''}
          </CardDescription>
          <CardAction><Button variant="outline" size="sm" onClick={onReload}>Recargar</Button></CardAction>
        </CardHeader>
        <CardContent>
          {data.events.length === 0
            ? <p className="m-0 text-sm text-muted-foreground">Todavía no llegan menciones ni respuestas a tus historias.</p>
            : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Estado</TableHead>
                    <TableHead>Aviso</TableHead>
                    <TableHead className="hidden md:table-cell">Fecha</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.events.map((e) => (
                    <TableRow key={e.mid}>
                      <TableCell className="align-top">
                        <Badge variant={e.status === 'failed' ? 'destructive' : e.status === 'sent' ? 'default' : 'secondary'}>{STATUS[e.status] || e.status}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <div className="font-medium">{KIND[e.kind]}{e.username ? ` de @${e.username}` : ''}</div>
                        {e.text && <div className="text-muted-foreground">Escribió: «{e.text}»</div>}
                        {e.message && <div>DM: {e.message}</div>}
                        {e.reason && <div className={e.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{e.reason}</div>}
                        <div className="text-xs text-muted-foreground md:hidden">{date(e.at)}</div>
                      </TableCell>
                      <TableCell className="hidden align-top md:table-cell">{date(e.at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
        </CardContent>
      </Card>
    </>
  );
}

function Insights({ data, onChange }) {
  const cols = useColumns('stories', [null, 'Alcance', 'Vistas', 'Salieron', 'Siguiente', 'Volvieron', 'Respuestas', 'Compartida', 'Perfil', 'Seguidores', 'Conversión']);
  const [sort, setSort] = usePreference('stories.sort', 'timestamp');
  const conversion = (s) => s.metrics?.reach && s.metrics.follows != null ? s.metrics.follows * 100 / s.metrics.reach : null;
  const value = (s) => sort === 'conversion' ? conversion(s) : s.metrics?.[sort];
  const stories = [...data.stories];
  if (sort !== 'timestamp') stories.sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function run(fn, key) {
    setBusy(key);
    setError('');
    try {
      onChange(await fn());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <Card className="page-section my-4">
      <CardHeader>
        <CardTitle>Métricas de tus historias</CardTitle>
        <CardDescription>
          Meta solo entrega las métricas mientras la historia está activa (24 h). Con la captura encendida, el servidor las guarda cada hora
          y quedan aquí después de que la historia vence. Si la vieron menos de 5 personas, Meta no muestra métricas.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ErrorAlert>{error}</ErrorAlert>
        {data.lastError && <ErrorAlert title="Falló la última captura">{data.lastError}</ErrorAlert>}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3">
            <Switch id="insights-on" checked={data.enabled} disabled={Boolean(busy)} onCheckedChange={(v) => run(() => api.setStoryInsights(v), 'toggle')} />
            <Label htmlFor="insights-on">Guardar métricas cada hora</Label>
          </div>
          <Button variant="outline" size="sm" onClick={() => run(api.runStoryInsights, 'run')} disabled={Boolean(busy)}>{busy === 'run' ? 'Actualizando…' : 'Actualizar ahora'}</Button>
          {data.lastRun && <span className="text-sm text-muted-foreground">Última vez: {date(data.lastRun)}</span>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          Conversión a seguidores · Seguidores atribuidos a la historia ÷ alcance
          <Views name="stories" control={cols.control}>
            <select className={selectClass} value={sort} aria-label="Ordenar historias" onChange={(e) => setSort(e.target.value)}>
              <option value="timestamp">Fecha</option><option value="reach">Alcance</option><option value="conversion">Mayor conversión</option>
            </select>
          </Views>
        </div>
        {data.stories.length === 0
          ? <p className="m-0 text-sm text-muted-foreground">{data.enabled ? 'No hay historias guardadas todavía. Sube una y vuelve en un rato.' : 'Enciende la captura para empezar a guardar las métricas de tus historias.'}</p>
          : (
            <Table className={cols.className}>
              <TableHeader>
                <TableRow>
                  <TableHead>Historia</TableHead>
                  <TableHead className="text-right" title="Cuentas únicas que la vieron">Alcance</TableHead>
                  <TableHead className="text-right">Vistas</TableHead>
                  <TableHead className="text-right" title="Tocaron para salir de tus historias">Salieron</TableHead>
                  <TableHead className="text-right" title="Tocaron para pasar a la siguiente">Siguiente</TableHead>
                  <TableHead className="text-right" title="Tocaron para volver a la anterior">Volvieron</TableHead>
                  <TableHead className="text-right">Respuestas</TableHead>
                  <TableHead className="text-right">Compartida</TableHead>
                  <TableHead className="text-right" title="Visitas a tu perfil desde la historia">Perfil</TableHead>
                  <TableHead className="text-right" title="Te siguieron desde la historia">Seguidores</TableHead>
                  <TableHead className="text-right">Conversión</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stories.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      {s.permalink ? <a href={s.permalink} target="_blank" rel="noreferrer" className="font-medium hover:underline">{date(s.timestamp)}</a> : date(s.timestamp)}
                      <div className="text-xs text-muted-foreground">{s.mediaType === 'VIDEO' ? 'Video' : 'Foto'} · {s.active ? 'activa' : 'vencida'}</div>
                      {s.note && <div className="text-xs text-muted-foreground">{s.note}</div>}
                    </TableCell>
                    <TableCell className="text-right">{fmt(s.metrics?.reach)}</TableCell>
                    <TableCell className="text-right">{fmt(s.metrics?.views)}</TableCell>
                    <TableCell className="text-right">{fmt(s.navigation?.tapExit)}<span className="text-muted-foreground">{pct(s.exitRate)}</span></TableCell>
                    <TableCell className="text-right">{fmt(s.navigation?.tapForward)}<span className="text-muted-foreground">{pct(s.forwardRate)}</span></TableCell>
                    <TableCell className="text-right">{fmt(s.navigation?.tapBack)}</TableCell>
                    <TableCell className="text-right">{fmt(s.metrics?.replies)}</TableCell>
                    <TableCell className="text-right">{fmt(s.metrics?.shares)}</TableCell>
                    <TableCell className="text-right">{fmt(s.metrics?.profile_visits)}</TableCell>
                    <TableCell className="text-right">{fmt(s.metrics?.follows)}</TableCell>
                    <TableCell className="text-right">{conversion(s) == null ? '—' : conversion(s).toFixed(2) + ' %'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </CardContent>
    </Card>
  );
}

// part: 'replies' (respuestas automáticas), 'metrics' (métricas) o nada (todo, como antes).
export default function Stories({ part }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.stories().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  // Mientras hay avisos en cola, refresca para ver cuándo salen.
  useEffect(() => {
    if (!data?.replies.totals.pending) return undefined;
    const t = setTimeout(load, 5000);
    return () => clearTimeout(t);
  }, [data]);

  if (!data) return error ? <ErrorAlert className="my-4">{error}</ErrorAlert> : <Loading className="my-4" />;
  return (
    <>
      {part !== 'metrics' && <Replies data={data.replies} webhook={data.webhook} mock={data.mock} onReload={load} onChange={(replies) => setData((d) => ({ ...d, replies }))} />}
      {part !== 'replies' && <Insights data={data.insights} onChange={(insights) => setData((d) => ({ ...d, insights }))} />}
    </>
  );
}
