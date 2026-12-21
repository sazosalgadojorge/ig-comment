import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Panel } from '@/components/panel';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';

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

  const apply = (d) => {
    setS(d);
    setHooksText(d.hooks.join('\n'));
    setDirty(false);
  };
  useEffect(() => { api.repostSchedule().then(apply).catch((e) => setError(e.message)); }, []);
  if (!s) return error ? <Panel><h2>Resubida automática diaria</h2><p className="error">{error}</p></Panel> : null;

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
    if (next.enabled && !next.dryRun && !(s.enabled && !s.dryRun)
      && !window.confirm(`Se publicará un reel de prueba REAL cada día a las ${next.time}, tomado de tu cola. ¿Activar?`)) return;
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
    if (!s.dryRun && !window.confirm('Modo prueba desactivado: si un reel de la cola cumple las reglas, se publicará DE VERDAD ahora y cuenta como la resubida de hoy. ¿Seguir?')) return;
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
    <Panel>
      <h2>Resubida automática diaria {s.enabled ? (s.dryRun ? '· activa (prueba)' : '· activa') : '· apagada'}</h2>
      <p className="muted">
        Una vez al día toma el primer reel de la cola que las reglas de arriba permitan y lo resube como reel de prueba con
        un <strong>gancho</strong> de tu lista + la descripción original. Cada reel usa un gancho distinto cada vez y, al publicarse, pasa al final de la cola.
        {s.next && <> Próxima: <strong>{s.next}</strong> ({s.timeZone}).</>}
      </p>
      {error && <p className="error">{error}</p>}

      <div className="actions">
        <label className="check">
          A las
          <Input type="time" value={s.time} onChange={(e) => change('time', e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.dryRun} onChange={(e) => change('dryRun', e.target.checked)} />
          Modo prueba (revisa sin publicar)
        </label>
        <select value={s.graduation} onChange={(e) => change('graduation', e.target.value)}>
          {Object.entries(GRADUATION).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>

      <label className="field">
        Ganchos <span className="muted">(uno por línea; van como primera línea antes de la descripción original)</span>
        <Textarea rows={4} value={hooksText} placeholder={'Nadie habla de esto 👀\nGuarda esto para después'} onChange={(e) => { setHooksText(e.target.value); setDirty(true); }} />
      </label>

      <div className="field">
        Cola <span className="muted">({s.queue.length} reels, en orden)</span>
        {s.queue.length > 0 && (
          <ol className="queue">
            {s.queue.map((id, i) => (
              <li key={id}>
                <span className="queue-caption">{byId(id) ? (byId(id).caption || '(sin texto)').slice(0, 70) : `Reel ${id}`}</span>
                <Button
                  variant="outline"
                  title="Subir"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}>↑</Button>
                <Button
                  variant="outline"
                  title="Bajar"
                  onClick={() => move(i, 1)}
                  disabled={i === s.queue.length - 1}>↓</Button>
                <Button
                  variant="outline"
                  title="Quitar"
                  onClick={() => change('queue', s.queue.filter((x) => x !== id))}>✕</Button>
              </li>
            ))}
          </ol>
        )}
        <div className="actions">
          <select value={add} onChange={(e) => setAdd(e.target.value)}>
            <option value="">Agregar un reel a la cola…</option>
            {available.map((m) => (
              <option key={m.id} value={m.id}>{new Date(m.timestamp).toLocaleDateString()} · {(m.caption || '(sin texto)').slice(0, 60)}</option>
            ))}
          </select>
          <Button
            variant="outline"
            onClick={() => { if (add) { change('queue', [...s.queue, add]); setAdd(''); } }}
            disabled={!add}>Agregar</Button>
        </div>
      </div>

      <div className="actions">
        <Button
          variant="outline"
          onClick={() => save()}
          disabled={Boolean(busy) || !dirty}>{busy === 'save' ? 'Guardando…' : 'Guardar cambios'}</Button>
        {s.enabled
          ? <Button variant={s.dryRun ? 'outline' : 'destructive'} onClick={() => save({ enabled: false })} disabled={Boolean(busy)}>Apagar</Button>
          : <Button
          onClick={() => save({ enabled: true })}
          disabled={Boolean(busy) || !s.queue.length || !hooks.length}>{s.dryRun ? 'Activar en modo prueba' : 'Activar (publica de verdad)'}</Button>}
        <Button
          variant="outline"
          onClick={runNow}
          disabled={Boolean(busy) || !s.queue.length || !hooks.length}>{busy === 'run' ? 'Revisando…' : 'Probar ahora'}</Button>
      </div>

      {last && (
        <div className={last.status === 'error' || last.status === 'failed' ? 'error' : 'banner'}>
          <strong>{RUN_STATUS[last.status] || last.status}</strong> · {date(last.at)}
          {last.message && <> · {last.message}</>}
          {last.error && <> · {last.error}</>}
          {last.permalink && <> · <a href={last.permalink} target="_blank" rel="noreferrer">ver ↗</a></>}
          {last.caption && <div className="msg">{last.caption.slice(0, 160)}</div>}
          {last.skipped?.length > 0 && (
            <ul className="muted small">
              {last.skipped.map((x) => <li key={x.id}>Saltado «{x.caption || x.id}»: {x.reason}</li>)}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

// Resubir un reel propio como reel de prueba y ver cuánto suman las resubidas.
// part: 'repost' (resubir, resubida diaria e historial), 'metrics' (cuánto suman) o nada (todo, como antes).
export default function Reposts({ part }) {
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

  const showRepost = part !== 'metrics';
  const showMetrics = part !== 'repost';

  return (
    <>
      {showRepost && <Panel>
        <h2>Resubir como reel de prueba</h2>
        <p className="muted">
          El reel se sube de nuevo como <strong>reel de prueba</strong>: Instagram lo muestra primero solo a personas que <strong>no te siguen</strong>,
          así tus seguidores no ven contenido repetido. Lo que logre cada resubida (vistas, alcance, me gusta) lo ves sumado en Medir › Publicaciones.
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
            {original.permalink && <p><Button variant="outline" asChild><a href={original.permalink} target="_blank" rel="noreferrer">Ver original en Instagram ↗</a></Button></p>}
            <label className="field">
              Descripción nueva <span className="muted">({caption.length}/2200)</span>
              <Textarea rows={5} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={running} />
            </label>
            <label className="field">
              Portada: segundo del video <span className="muted">(opcional; usar otro cuadro que el original ayuda a que no se vea igual)</span>
              <Input type="text" inputMode="decimal" value={thumb} placeholder="p. ej. 2.5" onChange={(e) => setThumb(e.target.value.replace(',', '.'))} disabled={running} />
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
              <Button onClick={submit} disabled={busy || running}>
                {dryRun ? 'Revisar' : 'Publicar reel de prueba'}
              </Button>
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
      </Panel>}

      {showRepost && <Schedule reels={reels} repostIds={repostIds} onRan={() => refresh().catch(() => {})} />}

      {showMetrics && <Panel>
        <h2>Métricas: cuánto suman las resubidas</h2>
        <div className="actions">
          <Button variant="outline" onClick={loadMetrics} disabled={loadingMetrics}>{loadingMetrics ? 'Cargando…' : 'Actualizar métricas'}</Button>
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
      </Panel>}

      {showRepost && data?.entries.length > 0 && (
        <Panel>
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
        </Panel>
      )}
    </>
  );
}
