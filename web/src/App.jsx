import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { matchesKeywords } from '../../server/src/keywords.js';

const DEFAULTS = {
  templates: ['Hola {username}! Aquí está el enlace que pediste: https://'],
  publicOn: false,
  publicReplies: ['@{username} ¡te lo mandé por DM! 📩', '¡Listo! Revisa tus mensajes 📩⚡️', '@{username} te escribí por privado 🙌'],
  buttonOn: false,
  buttonTitle: 'Ver link',
  buttonUrl: 'https://',
  keywords: '',
  includeMedia: true,
  intervalMin: 2,
};
const MAX_VARIANTS = 10;

// Preferencias del mensaje guardadas en este navegador; si no hay almacenamiento, se usan los valores por defecto.
function loadPrefs() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('ig-comment-prefs') || '{}') };
  } catch {
    return DEFAULTS;
  }
}

// El servidor calcula `eligible` (server/src/comments.js).
const isEligible = (c) => c.eligible;

// Enlace web al comentario a partir del permalink de la publicación.
const commentUrl = (permalink, id) => (permalink ? `${permalink.replace(/\/?$/, '/')}c/${id}/` : '');

const fill = (t, username) => t.replaceAll('{username}', username || 'usuario');
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString() : '—');

function toCsv(rows) {
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // evita que Excel lo interprete como fórmula
    return `"${s.replaceAll('"', '""')}"`;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function reason(c, matches) {
  if (c.alreadySent) return 'Ya enviado';
  if (c.userAlreadySent) return 'Usuario ya recibió';
  if (c.expired) return 'Más de 7 días';
  if (c.duplicateUser) return 'Comentario repetido del usuario';
  if (!matches) return 'No coincide con el filtro';
  return '';
}

const STATUS = { 'dry-run': 'simulado', sent: 'enviado', failed: 'falló', skipped: 'omitido' };
const FORMAT = { button: 'con botón', text: 'texto', 'text-fallback': 'texto (Meta rechazó el botón)' };

function Results({ results }) {
  if (!results?.length) return null;
  return (
    <ul className="results">
      {results.slice(0, 50).map((r, i) => (
        <li key={`${r.commentId}-${i}`} className={r.status}>
          <strong>@{r.username || '?'}</strong> · {STATUS[r.status] || r.status}
          {r.format && r.format !== 'text' && ` · ${FORMAT[r.format]}`}
          {r.publicReply && ` · respuesta pública ${r.publicReply === 'sent' ? 'publicada' : 'falló'}`}
          {r.error && <> · {r.error}</>}
          {r.message && <div className="msg">DM: {r.message}</div>}
          {r.reply && <div className="msg">Pública: {r.reply}</div>}
        </li>
      ))}
    </ul>
  );
}

function Variants({ list, onChange, disabled, multiline, maxLength }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="variants">
      {list.map((t, i) => (
        <div key={i} className="variant">
          {multiline
            ? <textarea rows={3} maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} />
            : <input type="text" maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} />}
          {list.length > 1 && (
            <button title="Quitar variante" onClick={() => onChange(list.filter((_, j) => j !== i))} disabled={disabled}>✕</button>
          )}
        </div>
      ))}
      {list.length < MAX_VARIANTS && (
        <button onClick={() => onChange([...list, ''])} disabled={disabled}>+ Agregar variante</button>
      )}
    </div>
  );
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [me, setMe] = useState(null);
  const [media, setMedia] = useState([]);
  const [mediaId, setMediaId] = useState('');
  const [comments, setComments] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [prefs, setPrefs] = useState(loadPrefs);
  const [dryRun, setDryRun] = useState(true);
  const [job, setJob] = useState(null);
  const [auto, setAuto] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);

  const setPref = (k) => (v) => setPrefs((p) => ({ ...p, [k]: v }));
  useEffect(() => {
    try {
      localStorage.setItem('ig-comment-prefs', JSON.stringify(prefs));
    } catch {}
  }, [prefs]);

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

  // Estado del envío automático: cada 3 s mientras corre, cada 15 s si no.
  useEffect(() => {
    let alive = true;
    let t;
    const poll = async () => {
      try {
        const a = await api.automation();
        if (alive) setAuto(a);
        t = setTimeout(poll, a?.status === 'running' ? 3000 : 15000);
      } catch {
        t = setTimeout(poll, 15000);
      }
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(t);
    };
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

  const matches = (c) => matchesKeywords(c, prefs.keywords, prefs.includeMedia);
  const sendable = (c) => isEligible(c) && matches(c);

  const stats = useMemo(() => ({
    total: comments.length,
    eligible: comments.filter(isEligible).length,
    matching: comments.filter((c) => isEligible(c) && matchesKeywords(c, prefs.keywords, prefs.includeMedia)).length,
    expired: comments.filter((c) => c.expired).length,
    noText: comments.filter((c) => c.noText).length,
    mediaOnly: comments.filter((c) => c.mediaOnly).length,
  }), [comments, prefs.keywords, prefs.includeMedia]);

  const permalink = media.find((m) => m.id === mediaId)?.permalink;
  const chosen = comments.filter((c) => selected.has(c.id) && sendable(c));
  const button = prefs.buttonOn ? { title: prefs.buttonTitle, url: prefs.buttonUrl } : null;
  const messages = { templates: prefs.templates, publicReplies: prefs.publicOn ? prefs.publicReplies : [], button };
  const hasMessage = prefs.templates.some((t) => t.trim());

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function exportLog() {
    setError('');
    try {
      const log = await api.log();
      const rows = Object.entries(log)
        .map(([commentId, e]) => [e.at, commentId, e.username, e.status, e.error, e.source, e.format, e.publicReply, e.publicError, e.mediaId])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      download(
        `envios-${new Date().toISOString().slice(0, 10)}.csv`,
        toCsv([['fecha', 'comment_id', 'usuario', 'estado', 'error', 'origen', 'formato', 'respuesta_publica', 'error_publica', 'media_id'], ...rows]),
      );
    } catch (e) {
      setError(e.message);
    }
  }

  const publicNote = prefs.publicOn ? ' y una respuesta pública debajo de cada comentario' : '';

  async function start(limit) {
    const items = (limit ? chosen.slice(0, limit) : chosen).map(({ id, username, timestamp }) => ({ id, username, timestamp }));
    if (!items.length) return;
    if (!dryRun && !window.confirm(`Se enviará un DM real a ${items.length} persona(s)${publicNote}. Esto no se puede deshacer. ¿Continuar?`)) return;
    setError('');
    try {
      const { id } = await api.startJob({ items, mediaId, ...messages, dryRun });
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

  async function startAuto() {
    if (!dryRun && !window.confirm(`El envío automático mandará DMs reales${publicNote} a cada comentario nuevo que cumpla el filtro, cada ${prefs.intervalMin} min, hasta que lo detengas. ¿Activar?`)) return;
    setError('');
    try {
      setAuto(await api.startAutomation({
        mediaId, keywords: prefs.keywords, includeMedia: prefs.includeMedia, intervalMin: prefs.intervalMin, ...messages, dryRun,
      }));
    } catch (e) {
      setError(e.message);
    }
  }

  async function stopAuto() {
    try {
      await api.stopAutomation();
      setAuto(await api.automation());
    } catch (e) {
      setError(e.message);
    }
  }

  const running = job?.status === 'running';
  const autoRunning = auto?.status === 'running';
  const autoMedia = auto && media.find((m) => m.id === auto.mediaId);
  const sample = chosen[0]?.username;

  return (
    <main>
      <h1>Respuestas privadas a comentarios</h1>
      {status?.mock && <p className="banner">Modo simulación: no se llama a Meta ni se envía nada.</p>}
      {me && (
        <div className="account">
          <p className="muted">Cuenta: <strong>@{me.username}</strong></p>
          <button onClick={exportLog}>Exportar registro de envíos (CSV)</button>
        </div>
      )}
      {autoRunning && (
        <p className={`banner ${auto.dryRun ? '' : 'live'}`}>
          Envío automático {auto.dryRun ? 'en modo prueba' : 'ACTIVO (envía de verdad)'} en «{(autoMedia?.caption || auto.mediaId).slice(0, 40)}».
          Próxima revisión: {time(auto.nextCheck)}.
        </p>
      )}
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

      {mediaId && !loading && (
        <>
          <section>
            <h2>2. Comentarios y filtro</h2>
            <div className="filters">
              <label>
                Palabras clave <span className="muted">(separadas por coma; vacío = todos)</span>
                <input type="text" value={prefs.keywords} placeholder="link, info, quiero" onChange={(e) => setPref('keywords')(e.target.value)} />
              </label>
              <label className="check">
                <input type="checkbox" checked={prefs.includeMedia} onChange={(e) => setPref('includeMedia')(e.target.checked)} />
                Incluir GIF/sticker (comentarios sin texto)
              </label>
            </div>
            <p className="muted">
              {stats.total} cargados · {stats.eligible} enviables · <strong>{stats.matching} pasan el filtro</strong> · {stats.expired} con más de 7 días · {stats.noText} sin texto ({stats.mediaOnly} GIF/sticker)
            </p>
            <div className="actions">
              <button onClick={() => setSelected(new Set(comments.filter(sendable).map((c) => c.id)))}>Seleccionar enviables</button>
              <button onClick={() => setSelected(new Set())}>Quitar selección</button>
              <button onClick={() => loadComments(mediaId)} disabled={running}>Recargar</button>
            </div>
            <div className="table">
              {comments.map((c) => {
                const m = matches(c);
                const ok = isEligible(c) && m;
                return (
                  <label key={c.id} className={`row ${ok ? '' : 'disabled'}`}>
                    <input type="checkbox" disabled={!ok || running} checked={selected.has(c.id) && ok} onChange={() => toggle(c.id)} />
                    <span className="user">@{c.username || '?'}</span>
                    <span className="text">
                      {c.mediaOnly ? <span className="kind" title="Meta no envía el texto de los comentarios con GIF o sticker">GIF/sticker</span>
                        : c.noText ? <em>(sin texto)</em> : c.text}
                    </span>
                    <span className="date">
                      {permalink ? (
                        <a href={commentUrl(permalink, c.id)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                          {new Date(c.timestamp).toLocaleString()} ↗
                        </a>
                      ) : new Date(c.timestamp).toLocaleString()}
                    </span>
                    <span className="tag">{reason(c, m)}</span>
                  </label>
                );
              })}
              {!comments.length && <p className="muted pad">Esta publicación no tiene comentarios todavía.</p>}
            </div>
          </section>

          <section>
            <h2>3. Mensaje privado (DM)</h2>
            <p className="muted">Si pones varias variantes, a cada persona le llega una al azar. Usa {'{username}'} para el nombre.</p>
            <Variants list={prefs.templates} onChange={setPref('templates')} disabled={running} multiline maxLength={prefs.buttonOn ? 640 : 1000} />
            <label className="check">
              <input type="checkbox" checked={prefs.buttonOn} onChange={(e) => setPref('buttonOn')(e.target.checked)} disabled={running} />
              Enviar el enlace como botón (estilo ManyChat)
            </label>
            {prefs.buttonOn && (
              <div className="button-fields">
                <label>
                  Texto del botón <span className="muted">({prefs.buttonTitle.length}/20)</span>
                  <input type="text" maxLength={20} value={prefs.buttonTitle} onChange={(e) => setPref('buttonTitle')(e.target.value)} disabled={running} />
                </label>
                <label>
                  Enlace
                  <input type="text" value={prefs.buttonUrl} placeholder="https://" onChange={(e) => setPref('buttonUrl')(e.target.value)} disabled={running} />
                </label>
              </div>
            )}
            <div className="bubble">
              <div className="bubble-text">{fill(prefs.templates[0] || '', sample)}</div>
              {prefs.buttonOn && <div className="bubble-button">{prefs.buttonTitle || 'Botón'}</div>}
            </div>
            {prefs.buttonOn ? (
              <p className="muted">
                Meta no documenta botones en respuestas privadas: prueba primero con <strong>Enviar solo 1</strong> y míralo en el celular
                (en Instagram web los botones no se ven). Si Meta rechaza el botón, se manda como texto con el enlace al final.
              </p>
            ) : (
              <p className="muted">Meta permite un solo mensaje por comentario: el enlace tiene que ir aquí.</p>
            )}
          </section>

          <section>
            <h2>4. Respuesta pública en el comentario</h2>
            <label className="check">
              <input type="checkbox" checked={prefs.publicOn} onChange={(e) => setPref('publicOn')(e.target.checked)} disabled={running} />
              Responder también en público después de mandar el DM
            </label>
            {prefs.publicOn && (
              <>
                <Variants list={prefs.publicReplies} onChange={setPref('publicReplies')} disabled={running} maxLength={300} />
                <p className="muted">
                  Queda visible para todos. Solo se publica si el DM salió bien. Vista previa: <em>{fill(prefs.publicReplies[0] || '', sample)}</em>
                </p>
              </>
            )}
          </section>

          <section>
            <h2>5. Enviar</h2>
            <label className="check">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} disabled={running} />
              Modo prueba (simula el envío, no manda nada)
            </label>
            <div className="actions">
              <button disabled={running || !chosen.length || !hasMessage} onClick={() => start(1)}>{dryRun ? 'Simular' : 'Enviar'} solo 1</button>
              <button className="primary" disabled={running || !chosen.length || !hasMessage} onClick={() => start()}>
                {dryRun ? 'Simular' : 'Enviar'} a {chosen.length}
              </button>
              {running && <button onClick={() => api.cancelJob(job.id)}>Cancelar</button>}
            </div>
          </section>

          <section>
            <h2>6. Envío automático</h2>
            <p className="muted">
              Revisa esta publicación cada cierto tiempo y responde solo a los comentarios <strong>nuevos</strong> (desde que lo activas) que pasen el filtro,
              con el mensaje y la respuesta pública de arriba. Respeta el Modo prueba. Si reinicias el servidor, se detiene.
            </p>
            <div className="actions">
              <label className="check">
                Revisar cada
                <select value={prefs.intervalMin} onChange={(e) => setPref('intervalMin')(Number(e.target.value))} disabled={autoRunning}>
                  {[1, 2, 5, 10].map((n) => <option key={n} value={n}>{n} min</option>)}
                </select>
              </label>
              {autoRunning
                ? <button onClick={stopAuto}>Detener automático</button>
                : <button className="primary" onClick={startAuto} disabled={!hasMessage}>{dryRun ? 'Activar en modo prueba' : 'Activar (envío real)'}</button>}
            </div>
            {autoRunning && auto.mediaId !== mediaId && (
              <p className="muted">Está activo en otra publicación. Activarlo aquí lo detiene allá.</p>
            )}
            {autoRunning && <p className="muted">Para cambiar mensaje o filtro, detenlo y vuelve a activarlo.</p>}
          </section>
        </>
      )}

      {job && (
        <section>
          <h2>Progreso {job.dryRun && '(simulación)'}</h2>
          <progress value={job.done} max={job.total} />
          <p>
            {job.done}/{job.total} · {job.dryRun ? 'simulados' : 'enviados'}: {job.sent}
            {job.publicReplies && !job.dryRun && <> · públicas: {job.publicSent}</>} · fallidos: {job.failed + job.publicFailed} · omitidos: {job.skipped} · estado: {job.status}
          </p>
          {job.error && <p className="error">{job.error}</p>}
          <Results results={job.results} />
        </section>
      )}

      {auto && (
        <section>
          <h2>Automático {auto.dryRun && '(modo prueba)'}: {{ running: 'activo', stopped: 'detenido', error: 'detenido por error' }[auto.status]}</h2>
          <p className="muted">
            Desde {time(auto.startedAt)} · {auto.checks} revisiones · última {time(auto.lastCheck)}
            {autoRunning && <> · próxima {time(auto.nextCheck)}</>}
            {auto.keywords?.length ? <> · palabras: {auto.keywords.join(', ')}</> : <> · sin palabras clave</>}
            {!auto.includeMedia && ' · sin GIF/sticker'}
          </p>
          <p>
            {auto.dryRun ? 'Simulados' : 'Enviados'}: {auto.sent}
            {auto.publicReplies?.length > 0 && !auto.dryRun && <> · públicas: {auto.publicSent}</>} · fallidos: {auto.failed + auto.publicFailed} · omitidos: {auto.skipped}
          </p>
          {auto.error && <p className="error">{auto.error}</p>}
          {auto.lastError && !auto.error && <p className="error">Última revisión falló: {auto.lastError}. Se reintenta en la próxima.</p>}
          <Results results={auto.recent} />
        </section>
      )}
    </main>
  );
}
