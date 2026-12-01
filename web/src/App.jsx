import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';

const DEFAULT_TEMPLATE = 'Hola {username}! Aquí está el enlace que pediste: https://';

const isEligible = (c) => !c.expired && !c.alreadySent && !c.userAlreadySent && !c.duplicateUser;

function reason(c) {
  if (c.alreadySent) return 'Ya enviado';
  if (c.userAlreadySent) return 'Usuario ya recibió';
  if (c.expired) return 'Más de 7 días';
  if (c.duplicateUser) return 'Comentario repetido del usuario';
  return '';
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [me, setMe] = useState(null);
  const [media, setMedia] = useState([]);
  const [mediaId, setMediaId] = useState('');
  const [comments, setComments] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [dryRun, setDryRun] = useState(true);
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        setStatus(await api.status());
        setMe(await api.me());
        setMedia(await api.media());
      } catch (e) {
        setError(e.message);
      }
    })();
    return () => clearInterval(timer.current);
  }, []);

  async function loadComments(id) {
    setMediaId(id);
    setComments([]);
    setSelected(new Set());
    setJob(null);
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const list = await api.comments(id);
      setComments(list);
      setSelected(new Set(list.filter(isEligible).map((c) => c.id)));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  const stats = useMemo(() => ({
    total: comments.length,
    eligible: comments.filter(isEligible).length,
    expired: comments.filter((c) => c.expired).length,
    noText: comments.filter((c) => c.noText).length,
  }), [comments]);

  const chosen = comments.filter((c) => selected.has(c.id) && isEligible(c));

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function start(limit) {
    const items = (limit ? chosen.slice(0, limit) : chosen).map(({ id, username, timestamp }) => ({ id, username, timestamp }));
    if (!items.length) return;
    if (!dryRun && !window.confirm(`Se enviará un DM real a ${items.length} persona(s). Esto no se puede deshacer. ¿Continuar?`)) return;
    setError('');
    try {
      const { id } = await api.startJob({ items, template, dryRun });
      clearInterval(timer.current);
      timer.current = setInterval(async () => {
        try {
          const j = await api.job(id);
          setJob(j);
          if (j.status !== 'running') {
            clearInterval(timer.current);
            if (!j.dryRun) loadComments(mediaId);
          }
        } catch (e) {
          clearInterval(timer.current);
          setError(e.message);
        }
      }, 1000);
    } catch (e) {
      setError(e.message);
    }
  }

  const running = job?.status === 'running';
  const preview = template.replaceAll('{username}', chosen[0]?.username || 'usuario');

  return (
    <main>
      <h1>Respuestas privadas a comentarios</h1>
      {status?.mock && <p className="banner">Modo simulación: no se llama a Meta ni se envía nada.</p>}
      {me && <p className="muted">Cuenta: <strong>@{me.username}</strong></p>}
      {error && <p className="error">{error}</p>}

      <section>
        <h2>1. Elige la publicación</h2>
        <select value={mediaId} onChange={(e) => loadComments(e.target.value)} disabled={running}>
          <option value="">Selecciona un reel o post…</option>
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {new Date(m.timestamp).toLocaleDateString()} · {m.media_type} · {m.comments_count ?? '?'} comentarios · {(m.caption || '').slice(0, 50)}
            </option>
          ))}
        </select>
        {loading && <p className="muted">Cargando comentarios…</p>}
      </section>

      {comments.length > 0 && (
        <>
          <section>
            <h2>2. Comentarios</h2>
            <p className="muted">
              {stats.total} cargados · {stats.eligible} enviables · {stats.expired} con más de 7 días · {stats.noText} sin texto (posible GIF)
            </p>
            <div className="actions">
              <button onClick={() => setSelected(new Set(comments.filter(isEligible).map((c) => c.id)))}>Seleccionar enviables</button>
              <button onClick={() => setSelected(new Set())}>Quitar selección</button>
            </div>
            <div className="table">
              {comments.map((c) => {
                const ok = isEligible(c);
                return (
                  <label key={c.id} className={`row ${ok ? '' : 'disabled'}`}>
                    <input type="checkbox" disabled={!ok || running} checked={selected.has(c.id) && ok} onChange={() => toggle(c.id)} />
                    <span className="user">@{c.username || '?'}</span>
                    <span className="text">{c.noText ? <em>(sin texto)</em> : c.text}</span>
                    <span className="date">{new Date(c.timestamp).toLocaleString()}</span>
                    <span className="tag">{reason(c)}</span>
                  </label>
                );
              })}
            </div>
          </section>

          <section>
            <h2>3. Mensaje</h2>
            <textarea rows={4} maxLength={1000} value={template} onChange={(e) => setTemplate(e.target.value)} disabled={running} />
            <p className="muted">Usa {'{username}'} para el nombre. Vista previa: <em>{preview}</em></p>
            <p className="muted">Meta permite un solo mensaje por comentario: el enlace tiene que ir aquí.</p>
          </section>

          <section>
            <h2>4. Enviar</h2>
            <label className="check">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} disabled={running} />
              Modo prueba (simula el envío, no manda nada)
            </label>
            <div className="actions">
              <button disabled={running || !chosen.length} onClick={() => start(1)}>Enviar solo 1</button>
              <button className="primary" disabled={running || !chosen.length} onClick={() => start()}>
                {dryRun ? 'Simular' : 'Enviar'} a {chosen.length}
              </button>
              {running && <button onClick={() => api.cancelJob(job.id)}>Cancelar</button>}
            </div>
          </section>
        </>
      )}

      {job && (
        <section>
          <h2>Progreso {job.dryRun && '(simulación)'}</h2>
          <progress value={job.done} max={job.total} />
          <p>
            {job.done}/{job.total} · {job.dryRun ? 'simulados' : 'enviados'}: {job.sent} · fallidos: {job.failed} · omitidos: {job.skipped} · estado: {job.status}
          </p>
          {job.error && <p className="error">{job.error}</p>}
          <ul className="results">
            {job.results.filter((r) => r.status === 'failed' || r.status === 'skipped').map((r) => (
              <li key={r.commentId}>@{r.username}: {r.error}</li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
