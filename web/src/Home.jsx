import { Today } from './Workspace';
import { Chart } from './Views';
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { weekStrip, measureHint, upcoming, fmtNum } from './homeData.js';
import { Button } from '@/components/ui/button';
import { ArrowUpRight, CalendarDays, ChevronRight, Clapperboard, Download, Eye, Plus, Radio, UserPlus, Zap } from 'lucide-react';

const METRICS = { follows: UserPlus, reach: Radio, profileViews: Eye };

const KIND = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia' };

function when(iso, tz) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-CL', { timeZone: tz, weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(iso)).replace(/\.$/, '');
}

const today = () => new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

// Pantalla de Inicio: los números de la semana arriba y, debajo, qué responder, qué se publica y qué mirar de las métricas.
export default function Home({ workspace, jump, autos, mediaById, schedule, busy, onOpen, go }) {
  const [insights, setInsights] = useState(null);
  const [insightsError, setInsightsError] = useState('');
  const publish = workspace.data;
  const [stories, setStories] = useState(null);

  useEffect(() => {
    api.accountInsights(7).then(setInsights).catch((e) => setInsightsError(e.message));
    api.stories().then(setStories).catch(() => {});
  }, []);

  const active = autos.filter((a) => a.status === 'running').sort((a, b) => Number(a.dryRun) - Number(b.dryRun));
  const failedResponses = publish?.history?.some((p) => p.automation?.status === 'failed' && !active.some((a) => a.mediaId === p.mediaId));
  const pendingStories = stories?.replies?.totals?.pending || 0;
  const strip = weekStrip(insights);
  const hint = measureHint(insights);
  const next = upcoming(publish, schedule);
  const tz = publish?.timeZone;
  const title = (id) => (mediaById(id)?.caption || 'Reel sin texto').split('\n')[0].slice(0, 48);

  return (
    <div className="grid min-w-0 gap-9 pt-4">
      <Today workspace={workspace} jump={jump} />
      <section aria-labelledby="week">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="week" className="font-semibold">Instagram · Últimos 7 días</h2>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => go('cuenta')}>Ver métricas <ArrowUpRight /></Button>
        </div>
        <div className="grid gap-y-4 rounded-xl bg-muted/70 py-5 sm:grid-cols-3 sm:divide-x">
          {strip.map((s) => {
            const Icon = METRICS[s.key];
            return (
              <button key={s.key} title={s.error || undefined} className="group flex min-w-0 items-center justify-between gap-2 px-5 text-left sm:grid sm:justify-stretch lg:px-7" onClick={() => go('cuenta')}>
                <span className="flex items-center gap-2 text-sm text-muted-foreground group-hover:text-foreground">
                  <Icon className="size-4 shrink-0" />{s.label}
                </span>
                <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-3xl">{insights || insightsError ? s.text : '…'}</span>
              </button>
            );
          })}
        </div>
        {insights && <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          <Chart title="Seguidores nuevos por día" points={insights.followerCount} />
          <Chart title="Alcance por día" points={insights.dailyReach} />
        </div>}
        {hint && <p className="mt-3 text-sm text-muted-foreground" title={hint.detail}><strong className="font-medium text-foreground">{hint.big}</strong> {hint.label}.</p>}
        {insightsError && <p className="mt-3 text-sm text-muted-foreground">No se pudieron cargar las métricas. {insightsError}</p>}
        {insights?.missingPermission && <p className="mt-3 text-sm text-muted-foreground">Falta el permiso de métricas. Revisa la conexión en Tu cuenta.</p>}
      </section>

      <div className="grid min-w-0 gap-9 xl:grid-cols-[1.2fr_1fr] xl:gap-12">
        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <h2 className="font-semibold">Automatizaciones</h2>
            <Button size="sm" disabled={busy} onClick={() => go('dms', { pick: true })}><Plus />Configurar reel</Button>
          </div>
          <ul className="divide-y">
            {active.map((a) => (
              <li key={a.mediaId}>
                <button type="button" className="group flex w-full items-center gap-3 py-4 text-left" disabled={busy} onClick={() => onOpen(a.mediaId)}>
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted"><Zap className="size-4 text-primary" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium group-hover:underline">{title(a.mediaId)}</span>
                    <span className="text-xs text-muted-foreground">{a.dryRun ? 'En prueba' : 'Envío real'} · {fmtNum(a.sent)} {a.dryRun ? 'simulado' : a.mode === 'reply' ? 'respondido' : 'enviado'}{a.sent !== 1 && 's'}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </button>
              </li>
            ))}
            {!active.length && <li className="py-5 text-sm text-muted-foreground">No hay reels con respuestas automáticas activas.</li>}
            {failedResponses && <li><button className="py-3 text-left text-sm text-destructive hover:underline" onClick={() => go('programadas')}>Hay envíos que no se activaron al publicar. Revisar historial</button></li>}
            {pendingStories > 0 && <li><Button className="px-0" variant="link" onClick={() => go('historias')}>{pendingStories} aviso{pendingStories > 1 ? 's' : ''} de historias por responder</Button></li>}
          </ul>
          <Button className="-ml-2" variant="ghost" size="sm" onClick={() => go('dms')}>Ver mis reels <ChevronRight /></Button>
        </section>

        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <h2 className="font-semibold">Contenido · Próximas publicaciones</h2>
            <Button size="sm" variant="outline" onClick={() => go('publicar')}><Plus />Publicar</Button>
          </div>
          <ul className="divide-y">
            {next.posts.slice(0, 3).map((p) => (
              <li key={p.id}>
                <button className="group flex w-full items-center gap-3 py-4 text-left" onClick={() => go('programadas')}>
                  <Clapperboard className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium group-hover:underline">{p.caption || KIND[p.kind] || 'Publicación'}</span>
                    <span className="text-xs text-muted-foreground">{p.status === 'publishing' ? 'Publicando…' : when(p.scheduledAt, tz)}</span>
                  </span>
                </button>
              </li>
            ))}
            {next.repost && <li><button className="py-4 text-left text-sm hover:underline" onClick={() => go('resubir')}>Resubida diaria {next.repost.next}{next.repost.dryRun ? ' (prueba)' : ''}</button></li>}
            {next.empty && <li className="py-5 text-sm text-muted-foreground">{publish ? 'No tienes publicaciones programadas.' : 'Cargando…'}</li>}
          </ul>
          <Button className="-ml-2" size="sm" variant="ghost" onClick={() => go('programadas')}>Ver agenda <ChevronRight /></Button>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-2"><CalendarDays className="size-4" />{today()}</span>
        <Button size="sm" variant="ghost" onClick={() => go('descargas')}><Download />Páginas de descarga</Button>
      </div>
    </div>
  );
}
