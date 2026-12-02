import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const METRIC_NAMES = { views: 'Vistas', reach: 'Alcance', likes: 'Me gusta', comments: 'Comentarios', shares: 'Compartidos', saved: 'Guardados' };
const GRADUATION = {
  MANUAL: 'Tú decides en la app de Instagram si se comparte con tus seguidores',
  SS_PERFORMANCE: 'Instagram lo comparte con tus seguidores solo si le va bien',
};
const STATUS = { publishing: 'publicando…', published: 'publicado', failed: 'falló' };

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const date = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

function MetricsTable({ metrics, rows }) {
  return (
    <div className="metrics">
      <table>
        <thead>
          <tr>
            <th />
            {metrics.map((m) => <th key={m}>{METRIC_NAMES[m] || m}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.total ? 'total' : ''}>
              <td>
                {r.link ? <a href={r.link} target="_blank" rel="noreferrer">{r.label} ↗</a> : r.label}
                {r.error && <div className="muted small">Sin métricas: {r.error}</div>}
              </td>
              {metrics.map((m) => <td key={m}>{fmt(r.values?.[m])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Resubir un reel propio como reel de prueba y ver cuánto suman las resubidas.
export default function Reposts() {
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
    if (!dryRun && !window.confirm('Se publicará un reel de prueba REAL en tu cuenta. Lo verán primero personas que no te siguen.\n\n¿Publicar?')) return;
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

  return (
    <>
      <section>
        <h2>Resubir como reel de prueba</h2>
        <p className="muted">
          El reel se sube de nuevo como <strong>reel de prueba</strong>: Instagram lo muestra primero solo a personas que <strong>no te siguen</strong>,
          así tus seguidores no ven contenido repetido. Lo que logre cada resubida (vistas, alcance, me gusta) lo ves sumado abajo.
        </p>
        {rules && (
          <ul className="rules muted">
            <li>Máximo <strong>{rules.maxPerDay}</strong> resubidas cada 24 h y al menos <strong>{rules.minGapHours} h</strong> entre una y otra.</li>
            <li>Solo reels con más de <strong>{rules.minAgeDays} días</strong>, para no competir con su primera vuelta.</li>
            <li>El mismo reel, como mucho <strong>{rules.maxPerOriginal}</strong> veces y cada <strong>{rules.cooldownDays} días</strong>.</li>
            <li>La descripción tiene que ser distinta a la original y a las resubidas anteriores (cambia el gancho de la primera línea).</li>
          </ul>
        )}
        {error && <p className="error">{error}</p>}

        <label className="field">
          Reel original
          <select value={originalId} onChange={(e) => choose(e.target.value)} disabled={running}>
            <option value="">Selecciona un reel…</option>
            {reels.map((m) => (
              <option key={m.id} value={m.id} disabled={repostIds.has(m.id)}>
                {new Date(m.timestamp).toLocaleDateString()} · {repostIds.has(m.id) ? '(resubida) ' : ''}{(m.caption || '(sin texto)').slice(0, 60)}
              </option>
            ))}
          </select>
        </label>

        {original && (
          <>
            {original.permalink && <p><a className="button" href={original.permalink} target="_blank" rel="noreferrer">Ver original en Instagram ↗</a></p>}
            <label className="field">
              Descripción nueva <span className="muted">({caption.length}/2200)</span>
              <textarea rows={5} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={running} />
            </label>
            <label className="field">
              Portada: segundo del video <span className="muted">(opcional; usar otro cuadro que el original ayuda a que no se vea igual)</span>
              <input type="text" inputMode="decimal" value={thumb} placeholder="p. ej. 2.5" onChange={(e) => setThumb(e.target.value.replace(',', '.'))} disabled={running} />
            </label>
            <fieldset className="field">
              <legend>¿Cuándo lo ven tus seguidores?</legend>
              {Object.entries(GRADUATION).map(([k, label]) => (
                <label key={k} className="check">
                  <input type="radio" name="graduation" checked={graduation === k} onChange={() => setGraduation(k)} disabled={running} />
                  {label}{k === 'MANUAL' && ' (recomendado)'}
                </label>
              ))}
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} disabled={running} />
              Modo prueba (revisa las reglas sin publicar nada)
            </label>
            <div className="actions">
              <button className="primary" onClick={submit} disabled={busy || running}>
                {dryRun ? 'Revisar' : 'Publicar reel de prueba'}
              </button>
            </div>
          </>
        )}

        {preview && (
          <p className="banner">
            Todo en orden: se puede resubir.
            {preview.limit?.total ? ` Publicaciones por API en las últimas 24 h: ${preview.limit.used}/${preview.limit.total}.` : ''}
            {' '}Quita el Modo prueba para publicarlo.
          </p>
        )}
        {current && (
          <p className={current.status === 'error' ? 'error' : 'banner'}>
            {current.step}
            {current.status === 'running' && ' (puede tardar unos minutos)'}
            {current.error && `: ${current.error}`}
            {current.permalink && <> · <a href={current.permalink} target="_blank" rel="noreferrer">Ver reel de prueba ↗</a></>}
          </p>
        )}
        <p className="muted">
          Si Meta no puede descargar el video original, el servidor lo ofrece él mismo por un momento; para eso necesita la variable PUBLIC_URL
          {data && (data.publicUrl ? ' (configurada).' : ' (no está configurada).')}
          {' '}Los reels con música de la biblioteca de Instagram pueden no traer el audio.
        </p>
      </section>

      <section>
        <h2>Métricas: cuánto suman las resubidas</h2>
        <div className="actions">
          <button onClick={loadMetrics} disabled={loadingMetrics}>{loadingMetrics ? 'Cargando…' : 'Actualizar métricas'}</button>
        </div>
        {metrics && !metrics.groups.length && <p className="muted">Todavía no hay resubidas publicadas.</p>}
        {metrics?.groups.length > 0 && (
          <>
            <p className="banner">
              En total, las resubidas sumaron <strong>{fmt(metrics.total.views)}</strong> vistas y <strong>{fmt(metrics.total.reach)}</strong> de alcance
              {' '}({fmt(metrics.total.likes)} me gusta, {fmt(metrics.total.shares)} compartidos, {fmt(metrics.total.saved)} guardados).
            </p>
            {metrics.groups.map((g) => (
              <div key={g.originalId} className="metric-group">
                <p className="caption"><strong>{(g.caption || '(sin texto)').slice(0, 80)}</strong></p>
                <MetricsTable
                  metrics={metrics.metrics}
                  rows={[
                    { key: 'o', label: 'Original', link: g.permalink, values: g.original.metrics, error: g.original.error },
                    ...g.reposts.map((r, i) => ({ key: r.id, label: `Resubida ${i + 1} · ${new Date(r.at).toLocaleDateString()}`, link: r.permalink, values: r.metrics, error: r.error })),
                    { key: 't', label: 'Sumado por las resubidas', values: g.gained, total: true },
                  ]}
                />
              </div>
            ))}
            <p className="muted">Las métricas se guardan 10 minutos; Meta puede tardar en actualizarlas.</p>
          </>
        )}
      </section>

      {data?.entries.length > 0 && (
        <section>
          <h2>Historial de resubidas</h2>
          <ul className="results">
            {data.entries.map((e) => (
              <li key={e.key} className={e.status === 'failed' ? 'failed' : ''}>
                {date(e.at)} · {STATUS[e.status] || e.status} · {e.graduation === 'MANUAL' ? 'paso a seguidores manual' : 'paso automático'}
                {e.permalink && <> · <a href={e.permalink} target="_blank" rel="noreferrer">ver ↗</a></>}
                {e.error && <> · {e.error}</>}
                <div className="msg">{(e.caption || '').slice(0, 120)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
