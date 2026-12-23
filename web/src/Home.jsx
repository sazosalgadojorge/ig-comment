import { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Clapperboard, Disc3, Download, Plus, Users, Zap, MessagesSquare, RefreshCw, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { localTime, shiftDay } from './calendarData';
import { upcoming, fmtNum, weekAgenda } from './homeData';
import HomeInsights from './HomeInsights';
import { AgendaSkeleton, AutomationSkeleton, ListSkeleton, AUTOMATION_PREVIEW_LIMIT } from './HomeSkeletons';
import './home.css';

const kind = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia', video: 'Video' };
const dateLabel = (day) => new Date(day).toLocaleDateString('es-CL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const when = (iso, timeZone) => new Date(iso).toLocaleString('es-CL', {
  timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function Agenda({ data, jump, today, error }) {
  const [selection, select] = useState('');
  const selected = selection || today;
  const week = useMemo(() => data ? weekAgenda(data, selected) : [], [data, selected]);
  const events = week.find((d) => d.day === selected)?.items || [];
  const open = (create) => jump({ screen: 'calendario', target: { day: selected, create } });
  const loading = !data && !error;
  const missing = data?.unavailable.includes('Calendario');
  return <section className="home-panel agenda" aria-busy={loading} aria-labelledby="my-day">
    <div className="home-heading">
      <h2 id="my-day">Mi día</h2>
      <Button size="sm" variant="ghost" className="px-1! text-muted-foreground" onClick={() => open(false)}>Ver calendario <ArrowUpRight /></Button>
    </div>
    {loading ? <AgendaSkeleton /> : <>
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-1">
          <p className="mr-auto text-sm font-medium first-letter:uppercase">{dateLabel(selected)}</p>
          {selected !== today && <Button size="xs" variant="ghost" className="text-primary" onClick={() => select('')}>Hoy</Button>}
          {[-1, 1].map((n) => <Button key={n} variant="ghost" size="icon-xs" aria-label={n < 0 ? 'Semana anterior' : 'Semana siguiente'}
            onClick={() => select(shiftDay(selected, n * 7))}>{n < 0 ? <ChevronLeft /> : <ChevronRight />}</Button>)}
        </div>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label="Agenda de la semana">
          {week.map(({ day, items }, i) => <button key={day} aria-current={day === today ? 'date' : undefined} aria-pressed={day === selected}
            aria-label={dateLabel(day) + ', ' + items.length + ' compromisos'} onClick={() => select(day === today ? '' : day)}
            className={cn('grid justify-items-center gap-1 rounded-xl py-2 text-xs tabular-nums 2xl:py-3',
              day === selected ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-muted-foreground hover:bg-muted')}>
            {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'][i]}
            <span className={cn('text-base font-semibold', day !== selected && 'text-foreground')}>{Number(day.slice(-2))}</span>
            <span className={cn('size-1.5 rounded-full', items.length && 'bg-primary')} />
          </button>)}
        </div>
      </div>
      <div className="grid min-w-0 gap-2" aria-live="polite">
        {events.slice(0, 3).map((e, i) => <button key={i} onClick={() => jump(e)} className="flex w-full min-w-0 items-center gap-3 rounded-lg bg-muted/70 p-3 text-left hover:bg-muted">
          <span className={cn('w-1 shrink-0 self-stretch rounded-full', e.color)} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs text-muted-foreground">{[e.category, e.location].filter(Boolean).join(' · ')}</span>
            <span className="mt-1 block truncate font-medium">{e.title}</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums">{e.time}</span>
        </button>)}
        {events.length > 3 && <button className="text-left text-sm text-primary hover:underline" onClick={() => open(false)}>Ver los {events.length} compromisos</button>}
        {!events.length && <p className="text-sm text-muted-foreground">{!data ? 'Agenda no disponible.' : missing ? 'Calendario no disponible.' : 'Sin compromisos para este día.'}</p>}
        <Button size="sm" variant="outline" className="mt-1" disabled={!data || missing} onClick={() => open(true)}><Plus />Nuevo evento</Button>
      </div>
    </>}
  </section>;
}

function Content({ data, schedule, go, jump, error }) {
  const next = upcoming(data, schedule);
  const loading = !data && !error;
  return <section className="home-panel content-plan" aria-busy={loading} aria-labelledby="next-posts">
    <div className="home-heading">
      <h2 id="next-posts">Próximas publicaciones</h2>
      <Button size="sm" onClick={() => go('publicar')}><Plus />Publicar</Button>
    </div>
    {loading ? <ListSkeleton /> : <div className="grid min-w-0 gap-2">
      {next.posts.slice(0, 3).map((p) => <button key={p.id} className="flex min-w-0 items-center gap-3 rounded-md py-1 text-left hover:bg-muted"
        onClick={() => jump({ screen: 'programadas', target: { id: p.id } })}>
        <Clapperboard className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{p.caption || kind[p.kind] || 'Publicación'}</span>
          <span className="text-xs text-muted-foreground">{p.network === 'tiktok' ? 'TikTok' : 'Instagram'} · {p.status === 'publishing' ? 'Publicando…' : when(p.scheduledAt, data.timeZone)}</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>)}
      {next.repost && <button className="text-left text-sm hover:underline" onClick={() => go('resubir')}>Resubida diaria {next.repost.next}{next.repost.dryRun ? ' (prueba)' : ''}</button>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        {next.empty && <p className="text-muted-foreground">{!data || data.unavailable.includes('Programadas') ? 'Agenda no disponible.' : 'No hay publicaciones programadas.'}</p>}
        <button onClick={() => go('programadas')} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">Ver agenda <ArrowUpRight className="size-4" /></button>
      </div>
    </div>}
  </section>;
}

const activityIcons = { sellos: Disc3, networking: Users, calendario: CalendarDays, programadas: Clapperboard, descargas: Download, historias: Send, dms: MessagesSquare };

function Activity({ workspace, jump, mediaById, booting }) {
  const loading = booting || (!workspace.data && !workspace.error);
  return <section className="home-panel activity" aria-busy={loading} aria-labelledby="recent">
    <div className="home-heading">
      <h2 id="recent">Actividad reciente</h2>
      <Button size="icon-sm" variant="ghost" aria-label="Actualizar actividad" disabled={loading} onClick={workspace.refresh}><RefreshCw /></Button>
    </div>
    {loading ? <ListSkeleton activity /> : <ul className="min-w-0">
      {workspace.activity.map((item, i) => {
        const Icon = activityIcons[item.screen] || Zap;
        const caption = item.screen === 'dms' && mediaById(item.target?.id)?.caption;
        const action = item.action || (caption && item.title) || (item.screen === 'historias' ? 'Historias' : 'Comentarios y DMs');
        return <li key={i}>
          <button onClick={() => jump(item)} className="flex w-full min-w-0 items-center gap-3 rounded-lg py-2 text-left hover:bg-muted" title={item.title}>
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><Icon className="size-4" /></span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-medium">{caption || item.title}</span>
              <span className="flex justify-between gap-1 text-xs text-muted-foreground">
                <span className="truncate">{action}</span>
                <time dateTime={item.at} className="shrink-0 tabular-nums">{when(item.at, workspace.data?.timeZone)}</time>
              </span>
            </span>
          </button>
        </li>;
      })}
      {!workspace.activity.length && <li className="text-muted-foreground">{workspace.error ? 'Actividad no disponible.' : 'Sin movimientos recientes.'}</li>}
    </ul>}
  </section>;
}

function Cover({ media }) {
  const [failed, setFailed] = useState('');
  const src = media?.thumbnail_url || (media?.media_type === 'IMAGE' && media.media_url);
  return src && failed !== src
    ? <img src={src} referrerPolicy="no-referrer" alt="" onError={() => setFailed(src)} className="size-10 shrink-0 rounded-lg object-cover" />
    : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><Clapperboard className="size-5" /></span>;
}

function Automations({ booting, autos, workspace, busy, go, onOpen, mediaById }) {
  const [expanded, setExpanded] = useState(false);
  const running = autos.filter((a) => a.status === 'running').sort((a, b) => Number(a.dryRun) - Number(b.dryRun));
  const failed = workspace.data?.history?.some((p) => p.automation?.status === 'failed' && !running.some((a) => a.mediaId === p.mediaId));
  const pending = workspace.data?.stories.filter((e) => e.status === 'pending').length || 0;
  return <section className="home-panel automation" aria-busy={booting} aria-labelledby="active-reels">
    <div className="home-heading">
      <h2 id="active-reels">Automatizaciones {!booting && <span className="ml-1 rounded-md bg-muted px-2 py-1 align-middle text-xs font-medium tabular-nums">{running.length}</span>}</h2>
      <Button size="sm" variant="outline" disabled={busy || booting} onClick={() => go('dms', { pick: true })}><Plus />Configurar reel</Button>
    </div>
    {booting ? <AutomationSkeleton /> : <>
      {failed && <button className="text-left text-destructive hover:underline" onClick={() => go('programadas')}>Falló la activación de un envío. Revisar historial</button>}
      {pending > 0 && <button className="text-left text-primary hover:underline" onClick={() => go('historias')}>Historias por responder · {pending}</button>}
      {running.length ? <div>
        <div className="reel-row reel-head" title="Las respuestas se cuentan desde la última activación de cada reel."><span>Publicación</span><span>Estado</span><span>Última revisión</span><span>Respuestas</span></div>
        <ul className="divide-y">
          {running.slice(0, expanded ? running.length : AUTOMATION_PREVIEW_LIMIT).map((a) => {
            const media = mediaById(a.mediaId);
            const title = media?.caption?.split('\n').find((s) => s.trim()) || 'Reel ' + a.mediaId;
            const state = a.lastError ? 'Revisar' : a.dryRun ? 'En prueba' : 'Envío real';
            return <li key={a.mediaId}>
              <button className="reel-row group rounded-md text-left hover:bg-muted/60" disabled={busy} onClick={() => onOpen(a.mediaId)}>
                <span className="flex min-w-0 items-center gap-3">
                  <Cover media={media} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium group-hover:underline" title={title}>{title}</span>
                    <span className="text-xs text-muted-foreground"><span className="reel-type">{a.mode === 'reply' ? 'Comentario público' : 'Mensaje directo'}</span><span className="mobile-state">{a.mode === 'reply' ? 'Comentario' : 'DM'} · {a.dryRun && !a.lastError ? 'Prueba' : state}</span></span>
                  </span>
                </span>
                <span className="flex items-center gap-2 text-xs font-medium" title={a.lastError || undefined}>
                  <span className={cn('size-2 rounded-full', a.lastError ? 'bg-destructive' : a.dryRun ? 'bg-amber-500' : 'bg-emerald-500')} />{state}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{a.lastCheck ? when(a.lastCheck, workspace.data?.timeZone) : 'Pendiente'}</span>
                <span className="text-right font-medium tabular-nums" aria-label={(a.dryRun ? 'Simulaciones ' : 'Respuestas ') + a.sent}>{fmtNum(a.sent)}</span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </button>
            </li>;
          })}
        </ul>
      </div> : <p className="text-muted-foreground">No hay reels con respuestas automáticas activas.</p>}
      {running.length > AUTOMATION_PREVIEW_LIMIT && (
        <button className="self-start text-sm text-muted-foreground hover:text-foreground" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Mostrar menos' : 'Mostrar las ' + running.length + ' automatizaciones'}
        </button>
      )}
    </>}
  </section>;
}

export default function Home(props) {
  const { workspace, jump, go, schedule } = props;
  const today = localTime(Date.now(), workspace.data?.timeZone || 'America/Santiago').slice(0, 10);
  return <div className="dashboard min-w-0 pt-4">
    {workspace.error && <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
      <span>{workspace.error}</span>
      <Button size="xs" variant="outline" onClick={workspace.refresh}>Reintentar</Button>
    </div>}
    <div className="home-grid">
      <div className="home-main">
        <HomeInsights go={go} />
        <Automations {...props} />
      </div>
      <div className="home-side">
        <Agenda error={workspace.error} data={workspace.data} jump={jump} today={today} />
        <Content error={workspace.error} data={workspace.data} schedule={schedule} go={go} jump={jump} />
        <Activity booting={props.booting} workspace={workspace} jump={jump} mediaById={props.mediaById} />
      </div>
    </div>
  </div>;
}
