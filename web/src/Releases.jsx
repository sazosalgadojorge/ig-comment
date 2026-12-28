import { useEffect, useState } from 'react';
import {
  ArrowLeft, ArrowUpRight, CalendarDays, Check, ChevronRight, Circle, Download,
  FileAudio2, FileImage, Film, Pencil, Plus, Upload, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ErrorAlert, Loading } from '@/components/notice';
import { cn } from '@/lib/utils';
import { CampaignForm } from './CampaignForm';
import { libraryApi, storeOriginal, downloadAsset } from './libraryApi';
import { adsApi, money } from './adsApi';
import { localTime } from './calendarData';
import { selectClass } from './Views';
import { planFor, progress, countdown, releaseOrder, releaseResults } from './releaseData';
import './releases.css';

const dateLabel = (day) => day ? new Date(day).toLocaleDateString('es-CL', { dateStyle: 'long', timeZone: 'UTC' }) : 'Fecha por definir';
const number = (v) => v == null ? '—' : v.toLocaleString('es-CL');
const count = (n, one, many = one + 's') => number(n) + ' ' + (n === 1 ? one : many);
const status = { scheduled: 'Programada', publishing: 'Publicando', published: 'Publicada', canceled: 'Cancelada', failed: 'Falló', missed: 'Atrasada' };
const kinds = { carousel: 'Carrusel', reel: 'Reel', story: 'Historia', video: 'Video', image: 'Foto', TikTok: 'Video' };
const networkLabel = (p) => p.network === 'tiktok' ? 'TikTok' : 'Instagram';

function Artwork({ image, name = '' }) {
  return <div aria-hidden className="release-art">
    <div className="release-vinyl" />
    <div className="release-sleeve">
      {image ? <img src={image} alt="" /> : <><span>{name.slice(0, 2).toUpperCase() || 'FR'}</span><i /></>}
    </div>
  </div>;
}

function Progress({ plan }) {
  const { done, total, percent } = progress(plan);
  return <div className="grid gap-2">
    <div className="flex items-center justify-between gap-3 text-xs tabular-nums">
      <span className="text-muted-foreground">{total ? done + ' de ' + count(total, 'tarea') : 'Sin tareas'}</span>
      <strong>{percent}%</strong>
    </div>
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Avance del lanzamiento" aria-valuenow={percent}>
      <div className="h-full rounded-full bg-primary transition-all" style={{ width: percent + '%' }} />
    </div>
  </div>;
}

function Panel({ title, action, children }) {
  return <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>{action}
    </div>
    {children}
  </section>;
}

function Checklist({ plan, change }) {
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(null);
  const { tasks } = plan;
  function reset() { setEditing(null); setTitle(''); }
  async function submit(e) {
    e.preventDefault();
    if (!title.trim()) return;
    const next = editing === null ? [...tasks, { title: title.trim(), done: false }] :
      tasks.map((task, i) => i === editing ? { ...task, title: title.trim() } : task);
    if (await change({ tasks: next })) reset();
  }
  return <Panel title="Plan de lanzamiento" action={<span className="text-xs text-muted-foreground">{tasks.filter((t) => !t.done).length} por hacer</span>}>
    <ul className="divide-y">
      {tasks.map((task, i) => <li key={i} className="flex items-center gap-1 py-1.5">
        <button type="button" className="flex min-h-9 min-w-0 flex-1 items-center gap-3 text-left" role="checkbox" aria-checked={task.done}
          onClick={() => change({ tasks: tasks.map((t, j) => i === j ? { ...t, done: !t.done } : t) })}>
          {task.done ? <Check className="size-5 shrink-0 rounded-full bg-primary p-0.5 text-primary-foreground" /> : <Circle className="size-5 shrink-0 text-muted-foreground/60" />}
          <span className={cn('wrap-anywhere', task.done && 'text-muted-foreground line-through')}>{task.title}</span>
        </button>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={'Editar ' + task.title}
          onClick={() => { setEditing(i); setTitle(task.title); document.getElementById('release-task')?.focus(); }}><Pencil /></Button>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={'Quitar ' + task.title}
          onClick={async () => { if (await change({ tasks: tasks.filter((_, j) => i !== j) })) reset(); }}><X /></Button>
      </li>)}
    </ul>
    <form onSubmit={submit} className="mt-3 flex items-center gap-2">
      <Input id="release-task" maxLength={160} placeholder="Agregar una tarea…" aria-label="Tarea" value={title} onChange={(e) => setTitle(e.target.value)} />
      {editing !== null && <Button type="button" variant="ghost" onClick={reset}>Cancelar</Button>}
      <Button variant="outline" disabled={!title.trim() || (editing === null && tasks.length >= 100)}>{editing === null ? 'Añadir' : 'Guardar'}</Button>
    </form>
  </Panel>;
}

function Strategy({ plan, change }) {
  const [notes, setNotes] = useState(plan.notes);
  const [amount, setAmount] = useState(String(plan.budget ?? ''));
  const [currency, setCurrency] = useState(plan.currency);
  const budget = amount === '' ? null : Number(amount);
  const dirty = notes !== plan.notes || budget !== plan.budget || currency !== plan.currency;
  return <Panel title="Estrategia y presupuesto">
    <form className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (await change({ notes, budget, currency })) setNotes(notes.trim());
    }}>
      <label className="grid gap-1.5">Notas del lanzamiento
        <Textarea placeholder="Público, ideas para clips, colaboraciones…" rows={4} value={notes} maxLength={5000} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="grid gap-1.5">
        <label htmlFor="release-budget">Presupuesto previsto</label>
        <div className="flex gap-2">
          <Input id="release-budget" type="number" inputMode="decimal" min="0" max="10000000000" step="0.01" placeholder="Sin definir" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={selectClass + ' shrink-0'} aria-label="Moneda" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {['USD', 'CLP', 'EUR'].map((v) => <option key={v}>{v}</option>)}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Solo para planificar. Aquí no se activan anuncios.</p>
      <Button variant="outline" disabled={!dirty}>{dirty ? 'Guardar cambios' : 'Sin cambios pendientes'}</Button>
    </form>
  </Panel>;
}

function Files({ plan, change, assets, upload, run }) {
  const selected = assets.filter((a) => plan.assets.includes(a.id));
  const available = assets.filter((a) => !plan.assets.includes(a.id));
  async function download(asset) {
    const file = await downloadAsset(asset);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = asset.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return <Panel title="Archivos y versiones" action={<Button asChild size="sm" variant="outline"><label className="cursor-pointer">
    <Upload />Subir archivos<input type="file" multiple className="sr-only" accept=".mp3,.wav,.flac,.ogg,.aiff,.aif,.jpg,.jpeg,.png,.webp,.gif,.mp4,.mov"
      onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) upload(files); }} />
  </label></Button>}>
    <p className="mb-3 text-xs text-muted-foreground">Máster, versiones, carátulas y clips privados. Hasta 300 MB por archivo. La primera imagen vinculada es la portada de la sala.</p>
    {available.length > 0 && <select value="" className={selectClass + ' w-full'} aria-label="Vincular archivo" onChange={(e) => change({ assets: [...plan.assets, e.target.value] })}>
      <option value="" disabled>Elegir de la biblioteca…</option>
      {available.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>}
    <ul className="mt-2 divide-y">
      {selected.map((a) => {
        const Icon = a.mime.startsWith('audio') ? FileAudio2 : a.mime.startsWith('image') ? FileImage : Film;
        return <li key={a.id} className="flex items-center gap-2 py-2">
          {a.thumbnail ? <img alt="" className="size-10 rounded-md" src={a.thumbnail} /> : <Icon className="size-6 shrink-0 text-muted-foreground" />}
          <div className="min-w-0 flex-1"><div className="truncate" title={a.name}>{a.name}</div>
            <span className="text-xs text-muted-foreground">{(a.size / 1048576).toFixed(1)} MB</span></div>
          <Button variant="ghost" size="icon-sm" aria-label={'Descargar ' + a.name} onClick={() => run(() => download(a))}><Download /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={'Desvincular ' + a.name} onClick={() => change({ assets: plan.assets.filter((id) => id !== a.id) })}><X /></Button>
        </li>;
      })}
    </ul>
  </Panel>;
}

function Outreach({ plan, change, people, go }) {
  const { contacts } = plan;
  const options = people.filter((p) => !contacts.some((c) => c.id === p.id)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return <Panel title="DJs, sellos y colaboradores" action={<Button variant="outline" size="sm" onClick={() => go('networking')}>Networking<ArrowUpRight /></Button>}>
    <select className={selectClass + ' w-full'} value="" disabled={!options.length} aria-label="Vincular contacto"
      onChange={(e) => change({ contacts: [...contacts, { id: e.target.value, sent: false }] })}>
      <option disabled value="">{options.length ? 'Añadir desde Networking…' : 'Sin más contactos disponibles'}</option>
      {options.map((p) => <option value={p.id} key={p.id}>{p.name} · {p.role}</option>)}
    </select>
    <p className="my-3 text-xs text-muted-foreground">Envíos registrados · {contacts.filter((c) => c.sent).length} de {contacts.length}. Marca «Enviado» cuando hayas compartido la música por tu cuenta.</p>
    <ul className="divide-y">
      {contacts.map((c) => {
        const p = people.find((v) => v.id === c.id);
        return <li className="flex items-center gap-2 py-2" key={c.id}>
          <div className="min-w-0 flex-1">{p ? <button className="text-left font-medium wrap-anywhere hover:underline" onClick={() => go(p.role === 'Sello' ? 'sellos' : 'networking', { target: { id: p.id } })}>
            {p.name}<span className="block text-xs font-normal text-muted-foreground">{[p.role, p.stage, p.followUp && dateLabel(p.followUp)].filter(Boolean).join(' · ')}</span>
          </button> : 'Contacto no disponible'}</div>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={c.sent}
            onChange={() => change({ contacts: contacts.map((v) => v.id === c.id ? { ...c, sent: !c.sent } : v) })} />Enviado</label>
          <Button variant="ghost" size="icon-sm" aria-label={'Desvincular ' + (p?.name || 'contacto')} onClick={() => change({ contacts: contacts.filter((v) => v.id !== c.id) })}><X /></Button>
        </li>;
      })}
    </ul>
  </Panel>;
}

function Figures({ values }) {
  return <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-4 sm:grid-cols-4">
    {values.map(([label, value]) => <div key={label}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>)}
  </dl>;
}

function Downloads({ gates, plan, change, go }) {
  const gate = gates.find((g) => g.id === plan.gateId);
  const stats = gate?.stats || {};
  return <Panel title="Página de descarga" action={<Button size="sm" variant="ghost" onClick={() => go('descargas', { target: gate ? { id: gate.id } : { create: true } })}>
    {gate ? 'Abrir' : 'Crear página'}<ArrowUpRight /></Button>}>
    <select className={selectClass + ' mb-3 w-full'} aria-label="Página del lanzamiento" value={plan.gateId} onChange={(e) => change({ gateId: e.target.value })}>
      <option value="">Sin página vinculada</option>
      {!gate && plan.gateId && <option disabled value={plan.gateId}>Página no disponible</option>}
      {gates.map((g) => <option key={g.id} value={g.id}>{[g.title, g.artist].filter(Boolean).join(' · ')}</option>)}
    </select>
    {gate ? <>
      <Figures values={[
        ['Visitas', number(stats.visits || 0)], ['Registros', number(stats.signups || 0)], ['Solicitudes', number(stats.downloads || 0)],
        ['Conversión', stats.visits ? Math.round(100 * (stats.downloads || 0) / stats.visits) + '%' : '—'],
      ]} />
      <p className="mt-2 text-xs text-muted-foreground">Totales históricos de la página. Las solicitudes cuentan el inicio de la descarga.</p>
    </> : <p className="text-xs text-muted-foreground">Vincula una página para ver visitas, registros y solicitudes de descarga.</p>}
  </Panel>;
}

function Results({ id, posts, go, plan }) {
  const [data, setData] = useState(null);
  const [refresh, reload] = useState(0);
  const [period, setPeriod] = useState('current');
  const hasMedia = posts.some((p) => p.status === 'published' && p.network === 'instagram' && p.kind !== 'story' && p.mediaId);
  useEffect(() => {
    let active = true;
    setData(null);
    if (!hasMedia) return;
    function update(patch) {
      if (active) setData((previous) => ({ ...previous, ...patch }));
    }
    libraryApi.posts(id, true).then((posts) => update({ posts }), (e) => update({ metricsError: e.message }));
    adsApi.forRelease(id).then((result) => update({ ads: result.promotions }), (e) => update({ adsError: e.message }));
    return () => { active = false; };
  }, [id, plan.gateId, hasMedia, refresh]);
  const loading = hasMedia && period === 'current' && !data?.posts && !data?.metricsError;
  const loadingAds = hasMedia && !data?.ads && !data?.adsError;
  const pieces = (data?.posts || posts).filter((p) => p.kind !== 'story').map((p) => {
    if (period === 'current') return p;
    const snapshot = p.snapshots?.[period];
    return { ...p, metrics: snapshot?.metrics, metricsError: '', measuredAt: snapshot?.at };
  });
  const metrics = pieces.filter((p) => p.metrics).map((p) => ({ id: p.mediaId, metrics: p.metrics }));
  const { published, ads, spend, totals, rows } = releaseResults(pieces, metrics, data?.ads || []);
  return <div className="grid min-w-0 gap-4">
    <ErrorAlert>{data?.metricsError}</ErrorAlert>
    <Panel title="Rendimiento en Instagram" action={hasMedia && <Button variant="outline" size="sm" onClick={() => reload(refresh + 1)}>Volver a consultar</Button>}>
      {hasMedia && <div className="mb-4 flex flex-wrap gap-1" role="group" aria-label="Momento de medición">
        {[['current', 'Ahora'], ['24', '24 horas'], ['72', '72 horas']].map(([value, label]) =>
          <Button key={value} size="sm" variant={period === value ? 'secondary' : 'ghost'} aria-pressed={period === value} onClick={() => setPeriod(value)}>{label}</Button>)}
      </div>}
      {hasMedia && period !== 'current' && <p className="mb-3 text-xs text-muted-foreground">Capturas por publicación, hasta dos horas después del plazo. Los registros, las solicitudes y el gasto muestran sus acumulados actuales.</p>}
      {loading ? <Loading>Consultando métricas de Instagram…</Loading> : <>
      <Figures values={[['Vistas', number(totals.views)], ['Compartidos', number(totals.shares)], ['Guardados', number(totals.saved)], ['Comentarios', number(totals.comments)]]} />
      <p className="my-3 text-xs text-muted-foreground">{hasMedia ? 'Publicaciones con métricas · ' + rows.length + ' de ' + published.length + '. Los totales incluyen solo los datos disponibles.' : 'Los resultados aparecerán al publicar en Instagram con esta campaña.'}</p>
      {hasMedia && plan.gateId && <p className="mb-3 text-xs text-muted-foreground">Se cuentan los registros y solicitudes que llegan a la página vinculada desde el botón del DM. Un enlace reenviado conserva el origen.</p>}
      {published.map((p) => {
        const row = rows.find((m) => m.id === p.mediaId);
        return <div className="flex flex-wrap items-center gap-3 border-t py-3" key={p.id}>
          <div className="min-w-0 flex-1 basis-44"><div className="truncate font-medium">{p.caption || kinds[p.kind]}</div>
            <div className="text-xs text-muted-foreground">{p.graduation ? 'Reel de prueba' : kinds[p.kind]} · {count(row?.metrics?.views, 'vista')} · {count(row?.metrics?.shares, 'compartido')}</div>
            {period !== 'current' && <p className="text-xs text-muted-foreground">{p.measuredAt ? 'Medido el ' + new Date(p.measuredAt).toLocaleString('es-CL') :
              Date.now() < Date.parse(p.doneAt) + (Number(period) + 2) * 3600000 ? 'Captura pendiente' : 'Sin captura para este plazo'}</p>}
            {p.metricsError && <p className="text-xs text-destructive wrap-anywhere">{p.metricsError}</p>}
            {plan.gateId && <p className="text-xs text-muted-foreground">{p.attribution ? count(p.attribution.registrations, 'registro') + ' · ' + count(p.attribution.requests, 'solicitud', 'solicitudes') : 'Sin registros atribuidos'}</p>}
          </div>
          {row && <Button variant="outline" size="sm" onClick={() => go('promocionar', { target: { mediaId: p.mediaId, post: { ...row, caption: p.caption, permalink: p.permalink } } })}>Promocionar</Button>}
        </div>;
      })}
      </>}
    </Panel>
    <Panel title="Inversión publicitaria" action={<Button variant="ghost" size="sm" onClick={() => go('anuncios')}>Mis anuncios<ArrowUpRight /></Button>}>
      <p>Presupuesto previsto · {plan.budget == null ? 'Sin definir' : money(plan.budget, plan.currency)}</p>
      {Object.entries(spend).map(([currency, amount]) => <p key={currency} className="mt-2 font-semibold">Gasto registrado · {money(amount, currency)}</p>)}
      <ErrorAlert>{data?.adsError}</ErrorAlert>
      {loadingAds ? <Loading>Consultando promociones…</Loading> : !data?.adsError && <p className="mt-2 text-xs text-muted-foreground">Promociones vinculadas en FlashReply · {ads.length}. {ads.some((a) => a.error) && 'Faltan datos de algunas promociones.'}</p>}
    </Panel>
  </div>;
}

function Content({ posts, drafts, compose, go, zone }) {
  return <Panel title="Contenido del lanzamiento" action={<Button size="sm" variant="outline" onClick={() => compose('tiktok')}><Plus />TikTok</Button>}>
    {!drafts.length && !posts.length && <p className="text-muted-foreground">Al guardar un borrador o programar una publicación con esta campaña, aparecerá aquí.</p>}
    <ul className="divide-y">
      {[...drafts, ...posts].map((p) => {
        const piece = p.draft || p;
        const date = p.doneAt || p.scheduledAt;
        const label = piece.graduation ? 'Reel de prueba' : kinds[piece.kind];
        return <li key={p.id}><button className="flex w-full items-center gap-3 py-3 text-left hover:text-primary"
          onClick={() => p.draft ? compose(p.network, 'draft', p.id) : go('programadas', { target: { id: p.id } })}>
          <div className="min-w-0 flex-1"><p className="truncate font-medium">{piece.caption || label}</p>
            <p className="text-xs text-muted-foreground">{networkLabel(p)} · {label}{date && ' · ' + localTime(date, zone).replace('T', ' ')}</p>
          </div>
          <span className="text-xs">{p.draft ? 'Borrador' : status[p.status] || p.status}</span><ChevronRight className="size-4" />
        </button></li>;
      })}
    </ul>
  </Panel>;
}

export default function Releases({ target, go, workspace }) {
  const [records, setRecords] = useState(null);
  const [posts, setPosts] = useState([]);
  const [form, setForm] = useState(target?.create ? {} : null);
  const [tab, setTab] = useState(target?.results ? 'Resultados' : 'Plan');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const id = target?.id;
  const { timeZone: zone = 'America/Santiago', gates = [], people = [] } = workspace.data || {};
  const today = localTime(Date.now(), zone).slice(0, 10);
  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([libraryApi.releases(id), id ? libraryApi.posts(id) : []]).then(([list, items]) => {
      if (active) { setRecords(list); setPosts(items); }
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [id, reload]);
  const back = <Button variant="ghost" size="sm" onClick={() => go('lanzamientos')}><ArrowLeft /><span className="hidden sm:inline">Todos los lanzamientos</span><span className="sm:hidden">Volver</span></Button>;
  const campaigns = records?.filter((r) => r.type === 'campaign').sort(releaseOrder(today)) || [];
  const release = campaigns.find((c) => c.id === id);
  const assets = records?.filter((r) => r.type === 'asset') || [];
  const drafts = records?.filter((r) => r.type === 'draft' && r.draft.campaignId === id) || [];
  const cover = (c) => !id ? c.thumbnail : planFor(c).assets.map((key) => assets.find((a) => a.id === key)).find((a) => a?.mime.startsWith('image/'))?.thumbnail;
  const open = (key) => go('lanzamientos', { target: { id: key } });
  const compose = (network = 'instagram', panel = '', draftId) => go('publicar', { target: { campaignId: id, network, panel, draftId } });
  async function save(data) {
    const saved = await libraryApi.save(data, release);
    setForm(null);
    if (!release) open(saved.id);
    else {
      setRecords((list) => list.map((r) => r.id === id ? saved : r));
      if (saved.room?.assets.some((key) => !release.room?.assets.includes(key) && !assets.find((a) => a.id === key)?.thumbnail)) setReload((n) => n + 1);
      if ((saved.room?.gateId || '') !== (release.room?.gateId || '')) {
        setPosts((items) => items.map(({ attribution, ...p }) => p));
        setReload((n) => n + 1);
      }
    }
  }
  async function run(work) {
    setBusy('Guardando…'); setError('');
    try { await work(); return true; }
    catch (e) { setError(e.message); return false; }
    finally { setBusy(''); }
  }
  const edit = form && <CampaignForm release initial={form} save={save} close={() => setForm(null)} />;
  const alert = error && <div className="grid justify-items-start gap-2">
    <ErrorAlert>{error}</ErrorAlert>
    <Button variant="outline" onClick={() => setReload(reload + 1)}>Volver a cargar</Button>
  </div>;
  if (!records) return error ? <div>{id && back}{alert}</div> : <Loading>Cargando lanzamientos…</Loading>;
  if (!id) {
    const add = <Button onClick={() => setForm({})}><Plus />Nuevo lanzamiento</Button>;
    return <div className="grid min-w-0 gap-5 pt-2">
      {edit}
      {campaigns.length ? <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Tus lanzamientos · {campaigns.length}</h2>{add}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-4">
          {campaigns.map((c) => <button key={c.id} className="group grid min-w-0 gap-5 rounded-xl border bg-card p-5 text-left transition-colors hover:border-primary/60" onClick={() => open(c.id)}>
            <div className="flex items-center gap-4">
              <Artwork image={cover(c)} name={c.name} />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-primary">{countdown(c.date, today)}</div>
                <h3 className="my-1 line-clamp-2 text-lg font-semibold tracking-tight wrap-anywhere">{c.name}</h3>
                <span className="text-xs text-muted-foreground">{dateLabel(c.date)}</span>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
            </div>
            <Progress plan={planFor(c)} />
          </button>)}
        </div>
      </> : <section className="release-empty">
        <Artwork />
        <div className="grid max-w-md justify-items-start gap-4">
          <h2 className="text-2xl font-semibold tracking-tight">Prepara tu primer lanzamiento</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">Organiza el máster, la portada y los clips de tu tema. Planifica la promoción y sigue los resultados desde aquí.</p>
          {add}
        </div>
      </section>}
    </div>;
  }
  if (!release) return <>{back}<ErrorAlert>Lanzamiento no disponible.</ErrorAlert></>;
  const plan = planFor(release);
  const change = (patch) => run(() => save({ ...release, room: { ...plan, ...patch } }));
  function upload(files) {
    run(async () => {
      const linked = new Set(plan.assets);
      for (const file of files) {
        const { asset } = await storeOriginal(file, setBusy);
        linked.add(asset.id);
        setRecords((list) => list.some((r) => r.id === asset.id) ? list : [asset, ...list]);
      }
      await save({ ...release, room: { ...plan, assets: [...linked] } });
    });
  }
  const scheduled = posts.filter((p) => p.status === 'scheduled').length;
  const published = posts.filter((p) => p.status === 'published').length;
  const downloads = <Downloads {...{ gates, plan, change, go }} />;
  return <div className="grid min-w-0 gap-4 pt-1 text-sm">
    {edit}
    <div className="flex flex-wrap items-center justify-between gap-2">{back}
      <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setForm(release)}><Pencil /><span className="hidden sm:inline">Editar lanzamiento</span><span className="sm:hidden">Editar</span></Button>
    </div>
    <section className="flex min-w-0 flex-wrap items-center gap-5 rounded-xl border bg-card p-4 sm:gap-7 sm:p-6">
      <Artwork image={cover(release)} name={release.name} />
      <div className="min-w-0 flex-1 basis-36">
        <p className="mb-1 font-semibold text-primary">{countdown(release.date, today)}</p>
        <h2 className="text-2xl font-semibold tracking-tight wrap-anywhere sm:text-3xl">{release.name}</h2>
        <button className="mt-2 flex items-center gap-2 text-left text-muted-foreground hover:underline" onClick={() => release.date ? go('calendario', { target: { day: release.date } }) : setForm(release)}>
          <CalendarDays className="size-4 shrink-0" />{dateLabel(release.date)}
        </button>
      </div>
      <div className="grid w-full gap-3 sm:w-72">
        <Progress plan={plan} />
        <Button onClick={() => compose()}><Plus />Crear publicación</Button>
      </div>
    </section>
    <div className="flex flex-wrap gap-x-5 gap-y-1 border-b" aria-label="Secciones del lanzamiento">
      {['Plan', 'Contenido', 'Contactos', 'Resultados'].map((label) => <button key={label} aria-pressed={label === tab}
        onClick={() => setTab(label)} className={cn('border-b-2 py-2 font-medium', tab === label ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{label}</button>)}
    </div>
    {(busy || alert) && <div className="sticky top-1 z-10 rounded-lg bg-background p-2 shadow-sm">{busy && <Loading>{busy}</Loading>}{alert}</div>}
    <ErrorAlert>{workspace.error}</ErrorAlert>
    <fieldset disabled={!!busy} className="min-w-0">
      <div className={tab === 'Plan' ? 'grid min-w-0 items-start gap-4 lg:grid-cols-[1.35fr_1fr]' : 'hidden'}>
        <Checklist {...{ plan, change }} />
        <div className="grid min-w-0 gap-4">
          <Strategy {...{ plan, change }} />
          <Panel title="Publicaciones" action={<Button variant="ghost" size="sm" onClick={() => setTab('Contenido')}>Ver contenido<ChevronRight /></Button>}>
            <p className="text-muted-foreground">{count(drafts.length, 'borrador', 'borradores')} · {count(scheduled, 'programada')} · {count(published, 'publicada')}</p>
          </Panel>
          {release.links.length > 0 && <Panel title="Enlaces"><div className="grid gap-2">{release.links.map((url, i) => <a key={i} href={url} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">{url}</a>)}</div></Panel>}
        </div>
      </div>
      {tab === 'Contenido' && <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="grid min-w-0 gap-4"><Content {...{ posts, drafts, compose, go, zone }} />{downloads}</div>
        <Files {...{ plan, change, assets, upload, run }} />
      </div>}
      {tab === 'Contactos' && <Outreach {...{ people, plan, change, go }} />}
      {tab === 'Resultados' && <div className="grid min-w-0 gap-4"><Results {...{ id, posts, go, plan }} />{downloads}</div>}
    </fieldset>
  </div>;
}
