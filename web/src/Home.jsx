import { useEffect, useState } from 'react';
import { api } from './api.js';
import { weekStrip, measureHint, upcoming, fmtNum } from './homeData.js';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';

const KIND = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia' };

function when(iso, tz) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-CL', { timeZone: tz, weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(iso)).replace(/\.$/, '');
}

const today = () => new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

// Pantalla de Inicio: los números de la semana arriba y, debajo, qué responder, qué se publica y qué mirar de las métricas.
export default function Home({ me, autos, mediaById, schedule, stopping, onStopAll, go }) {
  const [insights, setInsights] = useState(null);
  const [insightsError, setInsightsError] = useState('');
  const [publish, setPublish] = useState(null);
  const [stories, setStories] = useState(null);

  useEffect(() => {
    api.accountInsights(7).then(setInsights).catch((e) => setInsightsError(e.message));
    api.publishList().then(setPublish).catch(() => setPublish({ scheduled: [] }));
    api.stories().then(setStories).catch(() => {});
  }, []);

  const active = autos.filter((a) => a.status === 'running');
  const live = active.filter((a) => !a.dryRun);
  const pendingStories = stories?.replies?.totals?.pending || 0;
  const strip = weekStrip(insights);
  const hint = measureHint(insights);
  const next = upcoming(publish, schedule);
  const tz = publish?.timeZone;
  const title = (id) => (mediaById(id)?.caption || 'Reel sin texto').split('\n')[0].slice(0, 48);

  const big = 'm-0 text-2xl leading-tight font-semibold';
  const lines = 'm-0 grid list-none gap-1 p-0 text-sm [overflow-wrap:anywhere]';

  return (
    <div className="mt-3 grid gap-4">
      <p className="m-0 text-[1.05rem]">Hola{me?.username ? `, @${me.username}` : ''}. Esto es lo que hay para hoy, {today()}.</p>

      <Card className="grid grid-cols-3 gap-0 overflow-hidden py-0" role="group" aria-label="Números de los últimos 7 días">
        {strip.map((s) => (
          <button
            key={s.key}
            data-slot="kpi"
            onClick={() => go('cuenta')}
            title={s.error || undefined}
            className="grid justify-items-start gap-0.5 border-l px-2.5 py-2.5 text-left first:border-l-0 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:px-4.5 sm:py-3"
          >
            <span className="text-[0.72rem] font-medium text-muted-foreground sm:text-xs">{s.label} · 7 días</span>
            <span className={cn('text-lg leading-tight font-semibold sm:text-2xl', s.positive && s.value > 0 && 'text-[var(--success)]')}>
              {insights || insightsError ? s.text : '…'}
            </span>
          </button>
        ))}
      </Card>
      {insightsError && <p className="m-0 text-xs text-muted-foreground">No pude traer las métricas: {insightsError}</p>}
      {insights?.missingPermission && <p className="m-0 text-xs text-muted-foreground">Al token le falta el permiso de métricas. En Medir › Tu cuenta está qué hacer.</p>}

      {active.length > 0 && (
        <Card className={cn('flex-row flex-wrap items-center justify-between gap-3 px-4 py-3', live.length && 'border-destructive')}>
          <span className="flex items-center gap-2">
            <span className={cn('size-2 rounded-full', live.length ? 'bg-destructive' : 'bg-[var(--success)]')} />
            <strong>{active.length} automático{active.length > 1 ? 's' : ''} activo{active.length > 1 ? 's' : ''}</strong>
            <span className="text-muted-foreground">· {live.length ? `${live.length} envía${live.length > 1 ? 'n' : ''} de verdad` : 'en modo prueba'}</span>
          </span>
          <Button variant={live.length ? 'destructive' : 'outline'} onClick={onStopAll} disabled={Boolean(stopping)}>
            {stopping === 'all' ? 'Deteniendo…' : active.length > 1 ? 'Detener todos' : 'Detener'}
          </Button>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="gap-3 px-5 py-5">
          <Badge variant="secondary">Responder</Badge>
          <p className={big}>{active.length} <span className="text-sm font-normal text-muted-foreground">automático{active.length === 1 ? '' : 's'} activo{active.length === 1 ? '' : 's'}</span></p>
          <ul className={lines}>
            {active.slice(0, 2).map((a) => (
              <li key={a.mediaId}>«{title(a.mediaId)}» · {a.dryRun ? 'simulados' : a.mode === 'reply' ? 'respondidos' : 'enviados'}: {fmtNum(a.sent)}</li>
            ))}
            {active.length === 0 && <li>Ningún reel está respondiendo solo ahora.</li>}
            {pendingStories > 0 && <li>{pendingStories} aviso{pendingStories > 1 ? 's' : ''} de historias por responder</li>}
          </ul>
          <Button className="mt-auto self-start" onClick={() => go(pendingStories && !active.length ? 'historias' : 'dms')}>Ir a responder</Button>
        </Card>

        <Card className="gap-3 px-5 py-5">
          <Badge variant="secondary">Publicar</Badge>
          {next.posts[0]
            ? <p className={big}>{when(next.posts[0].scheduledAt, tz)}</p>
            : <p className={big}>{next.repost ? 'Resubida' : 'Nada'} <span className="text-sm font-normal text-muted-foreground">{next.repost ? next.repost.next : 'programado'}</span></p>}
          <ul className={lines}>
            {next.posts.slice(0, 2).map((p) => (
              <li key={p.id}>{KIND[p.kind] || 'Publicación'}{p.caption ? ` · «${p.caption.split('\n')[0].slice(0, 40)}»` : ''}{p.status === 'publishing' ? ' · publicando' : ''}</li>
            ))}
            {next.repost && <li>Resubida diaria {next.repost.next}{next.repost.dryRun ? ' (prueba)' : ''}</li>}
            {next.empty && publish && <li>No tienes publicaciones programadas.</li>}
          </ul>
          <Button variant="outline" className="mt-auto self-start" onClick={() => go('publicar')}>Programar algo</Button>
        </Card>

        <Card className="gap-3 px-5 py-5">
          <Badge variant="secondary">Medir · 7 días</Badge>
          {hint
            ? <><p className={big}>{hint.big} <span className="text-sm font-normal text-muted-foreground">{hint.label}</span></p><ul className={lines}><li>{hint.detail}</li></ul></>
            : <ul className={lines}><li>{insights || insightsError ? 'Meta no entregó métricas de la semana.' : 'Cargando…'}</li></ul>}
          <Button variant="outline" className="mt-auto self-start" onClick={() => go('cuenta')}>Ver métricas</Button>
        </Card>
      </div>

      <Card className="gap-3 px-5 py-5">
        <CardTitle className="font-serif text-lg font-medium">Accesos rápidos</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => go('publicar')}>Nueva publicación</Button>
          <Button variant="outline" onClick={() => go('dms', { pick: true })}>Configurar un reel para DMs</Button>
          <Button variant="outline" onClick={() => go('descargas')}>Páginas de descarga</Button>
        </div>
      </Card>
    </div>
  );
}
