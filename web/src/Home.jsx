import { useEffect, useState } from 'react';
import { api } from './api.js';
import { weekStrip, measureHint, upcoming, fmtNum } from './homeData.js';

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

  return (
    <div className="home">
      <p className="home-hello">Hola{me?.username ? `, @${me.username}` : ''}. Esto es lo que hay para hoy, {today()}.</p>

      <div className="kpi-strip" role="group" aria-label="Números de los últimos 7 días">
        {strip.map((s) => (
          <button key={s.key} className="kpi" onClick={() => go('cuenta')} title={s.error || undefined}>
            <span className="kpi-label">{s.label} <span className="muted">· 7 días</span></span>
            <span className={`kpi-value${s.positive && s.value > 0 ? ' up' : ''}`}>{insights || insightsError ? s.text : '…'}</span>
          </button>
        ))}
      </div>
      {insightsError && <p className="muted small">No pude traer las métricas: {insightsError}</p>}
      {insights?.missingPermission && <p className="muted small">Al token le falta el permiso de métricas. En Medir › Tu cuenta está qué hacer.</p>}

      {active.length > 0 && (
        <div className={`home-autos${live.length ? ' live' : ''}`}>
          <span>
            <span className="status-dot on" /> <strong>{active.length} automático{active.length > 1 ? 's' : ''} activo{active.length > 1 ? 's' : ''}</strong>
            <span className="muted"> · {live.length ? `${live.length} envía${live.length > 1 ? 'n' : ''} de verdad` : 'en modo prueba'}</span>
          </span>
          <button className={live.length ? 'danger' : ''} onClick={onStopAll} disabled={Boolean(stopping)}>
            {stopping === 'all' ? 'Deteniendo…' : active.length > 1 ? 'Detener todos' : 'Detener'}
          </button>
        </div>
      )}

      <div className="home-cards">
        <section className="home-card">
          <span className="home-eyebrow">Responder</span>
          <p className="home-big">{active.length} <span className="muted">automático{active.length === 1 ? '' : 's'} activo{active.length === 1 ? '' : 's'}</span></p>
          <ul className="home-lines">
            {active.slice(0, 2).map((a) => (
              <li key={a.mediaId}>«{title(a.mediaId)}» · {a.dryRun ? 'simulados' : a.mode === 'reply' ? 'respondidos' : 'enviados'}: {fmtNum(a.sent)}</li>
            ))}
            {active.length === 0 && <li>Ningún reel está respondiendo solo ahora.</li>}
            {pendingStories > 0 && <li>{pendingStories} aviso{pendingStories > 1 ? 's' : ''} de historias por responder</li>}
          </ul>
          <button className="primary" onClick={() => go(pendingStories && !active.length ? 'historias' : 'dms')}>Ir a responder</button>
        </section>

        <section className="home-card">
          <span className="home-eyebrow">Publicar</span>
          {next.posts[0]
            ? <p className="home-big">{when(next.posts[0].scheduledAt, tz)}</p>
            : <p className="home-big">{next.repost ? 'Resubida' : 'Nada'} <span className="muted">{next.repost ? next.repost.next : 'programado'}</span></p>}
          <ul className="home-lines">
            {next.posts.slice(0, 2).map((p) => (
              <li key={p.id}>{KIND[p.kind] || 'Publicación'}{p.caption ? ` · «${p.caption.split('\n')[0].slice(0, 40)}»` : ''}{p.status === 'publishing' ? ' · publicando' : ''}</li>
            ))}
            {next.repost && <li>Resubida diaria {next.repost.next}{next.repost.dryRun ? ' (prueba)' : ''}</li>}
            {next.empty && publish && <li>No tienes publicaciones programadas.</li>}
          </ul>
          <button onClick={() => go('publicar')}>Programar algo</button>
        </section>

        <section className="home-card">
          <span className="home-eyebrow">Medir · 7 días</span>
          {hint
            ? <><p className="home-big">{hint.big} <span className="muted">{hint.label}</span></p><ul className="home-lines"><li>{hint.detail}</li></ul></>
            : <ul className="home-lines"><li>{insights || insightsError ? 'Meta no entregó métricas de la semana.' : 'Cargando…'}</li></ul>}
          <button onClick={() => go('cuenta')}>Ver métricas</button>
        </section>
      </div>

      <section className="home-quick">
        <h2>Accesos rápidos</h2>
        <div className="actions">
          <button onClick={() => go('publicar')}>Nueva publicación</button>
          <button onClick={() => go('dms', { pick: true })}>Configurar un reel para DMs</button>
          <button onClick={() => go('descargas')}>Páginas de descarga</button>
        </div>
      </section>
    </div>
  );
}
