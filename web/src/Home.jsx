import { useEffect, useState } from 'react';
import { api } from './api.js';
import { weekStrip, measureHint, upcoming, fmtNum } from './homeData.js';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

const KIND = { reel: 'Reel', image: 'Foto', carousel: 'Carrusel', story: 'Historia' };

function when(iso, tz) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-CL', { timeZone: tz, weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(iso)).replace(/\.$/, '');
}

const today = () => new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

// Pantalla de Inicio: los números de la semana arriba y, debajo, qué responder, qué se publica y qué mirar de las métricas.
export default function Home({ me, autos, mediaById, schedule, busy, onOpen, go }) {
  const [insights, setInsights] = useState(null);
  const [insightsError, setInsightsError] = useState('');
  const [publish, setPublish] = useState(null);
  const [stories, setStories] = useState(null);

  useEffect(() => {
    api.accountInsights(7).then(setInsights).catch((e) => setInsightsError(e.message));
    api.publishList().then(setPublish).catch(() => setPublish({ scheduled: [] }));
    api.stories().then(setStories).catch(() => {});
  }, []);

  const active = autos.filter((a) => a.status === 'running').sort((a, b) => Number(a.dryRun) - Number(b.dryRun));
  const pendingStories = stories?.replies?.totals?.pending || 0;
  const strip = weekStrip(insights);
  const hint = measureHint(insights);
  const next = upcoming(publish, schedule);
  const tz = publish?.timeZone;
  const title = (id) => (mediaById(id)?.caption || 'Reel sin texto').split('\n')[0].slice(0, 48);

  const item = 'm-0 grid list-none gap-1 p-0 text-sm text-muted-foreground [overflow-wrap:anywhere]';

  return (
    <div className="mt-4 grid gap-4">
      <p className="m-0 text-muted-foreground">Hola{me?.username ? `, @${me.username}` : ''}. Esto es lo que hay para hoy, {today()}.</p>

      <div className="grid gap-4 sm:grid-cols-3" role="group" aria-label="Números de los últimos 7 días">
        {strip.map((s) => (
          <Card key={s.key} data-slot="kpi" title={s.error || undefined}>
            <CardHeader>
              <CardDescription>{s.label} · 7 días</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{insights || insightsError ? s.text : '…'}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      {insightsError && <p className="m-0 text-sm text-muted-foreground">No pude traer las métricas: {insightsError}</p>}
      {insights?.missingPermission && <p className="m-0 text-sm text-muted-foreground">Al token le falta el permiso de métricas. En Medir › Tu cuenta está qué hacer.</p>}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Responder</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{active.length} automático{active.length === 1 ? '' : 's'} activo{active.length === 1 ? '' : 's'}</CardTitle>
          </CardHeader>
          <CardContent className="flex-1">
            <ul className={item}>
              {active.slice(0, 2).map((a) => (
                <li key={a.mediaId}>
                  <button type="button" className="w-full cursor-pointer py-1 text-left hover:underline" disabled={busy} onClick={() => onOpen(a.mediaId)}>
                    <span className="block font-medium text-foreground">{title(a.mediaId)}</span>
                    {a.dryRun ? 'En prueba' : 'Envío real'} · {fmtNum(a.sent)} {a.dryRun ? 'simulado' : a.mode === 'reply' ? 'respondido' : 'enviado'}{a.sent !== 1 && 's'}
                  </button>
                </li>
              ))}
              {active.length === 0 && <li>Configura respuestas para los próximos comentarios o responde a los que ya llegaron.</li>}
              {pendingStories > 0 && <li><button type="button" className="underline" onClick={() => go('historias')}>{pendingStories} aviso{pendingStories > 1 ? 's' : ''} de historias por responder</button></li>}
            </ul>
          </CardContent>
          <CardFooter><Button onClick={() => go('dms')}>Ver mis reels</Button></CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Publicar</CardDescription>
            <CardTitle className="text-2xl">
              {next.posts[0] ? when(next.posts[0].scheduledAt, tz) : next.repost ? `Resubida ${next.repost.next}` : 'Nada programado'}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1">
            <ul className={item}>
              {next.posts.slice(0, 2).map((p) => (
                <li key={p.id}>{KIND[p.kind] || 'Publicación'}{p.caption ? ` · «${p.caption.split('\n')[0].slice(0, 40)}»` : ''}{p.status === 'publishing' ? ' · publicando' : ''}</li>
              ))}
              {next.repost && <li>Resubida diaria {next.repost.next}{next.repost.dryRun ? ' (prueba)' : ''}</li>}
              {next.empty && publish && <li>No tienes publicaciones programadas.</li>}
            </ul>
          </CardContent>
          <CardFooter><Button variant="outline" onClick={() => go('publicar')}>Programar algo</Button></CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Medir · 7 días</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{hint ? <>{hint.big} <span className="text-sm font-normal text-muted-foreground">{hint.label}</span></> : '—'}</CardTitle>
          </CardHeader>
          <CardContent className="flex-1">
            <ul className={item}>
              <li>{hint ? hint.detail : insights || insightsError ? 'Meta no entregó métricas de la semana.' : 'Cargando…'}</li>
            </ul>
          </CardContent>
          <CardFooter><Button variant="outline" onClick={() => go('cuenta')}>Ver métricas</Button></CardFooter>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Accesos rápidos</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => go('publicar')}>Nueva publicación</Button>
          <Button variant="outline" disabled={busy} onClick={() => go('dms', { pick: true })}>Configurar reel</Button>
          <Button variant="outline" onClick={() => go('descargas')}>Páginas de descarga</Button>
        </CardContent>
      </Card>
    </div>
  );
}
