import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/panel';
import { Input } from '@/components/ui/input';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const pct = (n) => (n == null ? '' : ` (${n}%)`);
const date = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '—');
const COOLDOWNS = [1, 3, 7, 14, 30];

const KIND = { mention: 'Mención', reply: 'Respuesta' };
const STATUS = {
  pending: 'En cola',
  sent: 'DM enviado',
  'dry-run': 'Prueba (no enviado)',
  skipped: 'No se envió',
  ignored: 'Ignorado',
  failed: 'Falló',
};

// Mensajes con variantes: a cada persona le llega una al azar.
function Variants({ list, onChange, placeholder, disabled }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="variants">
      {list.map((t, i) => (
        <div className="variant" key={i}>
          <Textarea rows={2} value={t} maxLength={1000} placeholder={placeholder} disabled={disabled} onChange={(e) => set(i, e.target.value)} aria-label={`Mensaje ${i + 1}`} />
          {list.length > 1 && <Button
            variant="outline"
            type="button"
            onClick={() => onChange(list.filter((_, j) => j !== i))}
            disabled={disabled}>Quitar</Button>}
        </div>
      ))}
      {list.length < 10 && <Button
        variant="outline"
        type="button"
        onClick={() => onChange([...list, ''])}
        disabled={disabled}>+ Otra variante</Button>}
    </div>
  );
}

// Lo mínimo para que lleguen los avisos de Meta: URL pública, token de verificación y secreto de la app.
export const webhookReady = (webhook) => Boolean(webhook?.url && webhook.verifyToken && webhook.secret);

export function Setup({ webhook, lastWebhookAt, onSubscribed }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const items = [
    { ok: Boolean(webhook.url), label: 'URL pública', detail: webhook.url || 'Falta PUBLIC_URL en las variables de Railway' },
    { ok: webhook.verifyToken, label: 'Token de verificación', detail: webhook.verifyToken ? 'IG_WEBHOOK_VERIFY_TOKEN listo' : 'Falta IG_WEBHOOK_VERIFY_TOKEN' },
    { ok: webhook.secret, label: 'Secreto de la app', detail: webhook.secret ? 'IG_APP_SECRET listo' : 'Falta IG_APP_SECRET (sin él se ignoran los avisos)' },
    { ok: Boolean(lastWebhookAt), label: 'Avisos de Meta', detail: lastWebhookAt ? `Último: ${date(lastWebhookAt)}` : 'Todavía no llega ninguno desde que arrancó el servidor' },
  ];
  const ready = items.slice(0, 3).every((i) => i.ok);

  async function subscribe() {
    setBusy(true);
    setMsg('');
    try {
      await api.subscribeStories();
      setMsg('Listo: tu cuenta quedó suscrita a los avisos de mensajes.');
      onSubscribed?.();
    } catch (e) {
      setMsg(`No se pudo: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="setup" open={!ready}>
      <summary>Conexión con Meta {ready ? '· lista' : '· falta configurar'}</summary>
      <ul className="checklist">
        {items.map((i) => (
          <li key={i.label} className={i.ok ? 'ok' : 'todo'}>
            <span aria-hidden="true">{i.ok ? '✓' : '○'}</span>
            <div><strong>{i.label}</strong><div className="muted small mono">{i.detail}</div></div>
          </li>
        ))}
      </ul>
      <p className="muted">
        En tu app de Meta: <strong>Instagram → Webhooks</strong>, pega la URL y el token de verificación y suscribe el campo <strong>messages</strong>.
        La app tiene que estar en modo <strong>Live</strong> para que Meta mande avisos.
      </p>
      {webhook.canSubscribe && (
        <div className="actions">
          <Button variant="outline" onClick={subscribe} disabled={busy || !ready}>{busy ? 'Activando…' : 'Activar avisos en mi cuenta'}</Button>
          {msg && <span className="muted">{msg}</span>}
        </div>
      )}
    </details>
  );
}

function Replies({ data, webhook, mock, onChange, onReload }) {
  const [c, setC] = useState(data.config);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => {
    if (!dirty) setC(data.config);
  }, [data.config]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (patch) => { setC((p) => ({ ...p, ...patch })); setDirty(true); setSaved(''); };
  const kind = (k, patch) => change({ [k]: { ...c[k], ...patch } });

  async function save() {
    const real = c.enabled && !c.dryRun;
    const wasReal = data.config.enabled && !data.config.dryRun;
    if (real && !wasReal && !window.confirm('Modo prueba apagado: desde ahora se enviarán DMs REALES a quienes te mencionen o respondan tus historias. ¿Seguir?')) return;
    setBusy(true);
    setError('');
    try {
      const clean = (list) => list.map((t) => t.trim()).filter(Boolean);
      const next = { ...c, mention: { ...c.mention, templates: clean(c.mention.templates) }, reply: { ...c.reply, templates: clean(c.reply.templates) } };
      const r = await api.saveStoryReplies(next);
      setC(r.config);
      setDirty(false);
      setSaved('Guardado');
      onChange(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function simulate(k, same) {
    setError('');
    try {
      onChange(await api.simulateStory(k, same));
    } catch (e) {
      setError(e.message);
    }
  }

  const state = !data.config.enabled ? 'apagadas' : data.config.dryRun ? 'encendidas (modo prueba)' : 'encendidas';
  const t = data.totals;
  return (
    <Panel>
      <h2>Respuestas automáticas a historias <span className={data.config.enabled ? 'accent' : 'muted'}>· {state}</span></h2>
      <p className="muted">
        Le manda un DM a quien te menciona en su historia o responde una historia tuya. Meta solo deja escribirle dentro de las 24 h siguientes,
        y a la misma persona no se le vuelve a escribir hasta que pasen los días que elijas. Máximo {data.limit} DMs por hora.
      </p>

      {/* Ya conectado, la configuración vive en Ajustes; aquí solo aparece si falta algo. */}
      {!webhookReady(webhook) && <Setup webhook={webhook} lastWebhookAt={data.lastWebhookAt} />}

      {error && <p className="error">{error}</p>}

      <div className="actions">
        <label className="check">
          <input type="checkbox" checked={c.enabled} onChange={(e) => change({ enabled: e.target.checked })} />
          Encendidas
        </label>
        <label className="check">
          <input type="checkbox" checked={c.dryRun} onChange={(e) => change({ dryRun: e.target.checked })} />
          Modo prueba (registra sin enviar)
        </label>
        <label className="check">
          No repetir a la misma persona por
          <select value={c.cooldownDays} onChange={(e) => change({ cooldownDays: Number(e.target.value) })}>
            {COOLDOWNS.map((d) => <option key={d} value={d}>{d} {d === 1 ? 'día' : 'días'}</option>)}
          </select>
        </label>
      </div>

      <div className="story-cards">
        <fieldset className="story-card">
          <legend>
            <label className="check">
              <input type="checkbox" checked={c.mention.on} onChange={(e) => kind('mention', { on: e.target.checked })} />
              Cuando te mencionan en una historia
            </label>
          </legend>
          <Variants list={c.mention.templates.length ? c.mention.templates : ['']} placeholder="¡Gracias por mencionarme, {username}!" onChange={(templates) => kind('mention', { templates })} />
          <p className="muted small">{'{username}'} se cambia por su usuario.</p>
        </fieldset>

        <fieldset className="story-card">
          <legend>
            <label className="check">
              <input type="checkbox" checked={c.reply.on} onChange={(e) => kind('reply', { on: e.target.checked })} />
              Cuando responden una historia tuya
            </label>
          </legend>
          <Variants list={c.reply.templates.length ? c.reply.templates : ['']} placeholder="¡Gracias por responder!" onChange={(templates) => kind('reply', { templates })} />
          <label className="field">
            Solo si la respuesta dice <span className="muted">(opcional, separadas por coma; vacío = a todas)</span>
            <Input value={c.reply.keywords} placeholder="link, info" onChange={(e) => kind('reply', { keywords: e.target.value })} />
          </label>
        </fieldset>
      </div>

      {c.enabled && !c.mention.on && !c.reply.on && (
        <p className="banner">Están encendidas pero sin ningún tipo marcado: marca menciones, respuestas o ambas.</p>
      )}

      <div className="actions">
        <Button onClick={save} disabled={busy || !dirty}>{busy ? 'Guardando…' : 'Guardar'}</Button>
        {dirty ? <span className="muted">Cambios sin guardar</span> : saved && <span className="muted">{saved}</span>}
      </div>

      {mock && (
        <div className="actions">
          <span className="muted small">Datos simulados:</span>
          <Button variant="outline" onClick={() => simulate('mention')}>Simular mención</Button>
          <Button variant="outline" onClick={() => simulate('reply')}>Simular respuesta</Button>
          <Button variant="outline" onClick={() => simulate('mention', true)}>Simular misma persona</Button>
        </div>
      )}

      <div className="section-head">
        <h3>Últimos avisos</h3>
        <Button variant="outline" onClick={onReload}>Recargar</Button>
      </div>
      <p className="muted small">
        {fmt(t.sent)} enviados · {fmt(t.dryRun)} en prueba · {fmt(t.skipped)} sin enviar · {fmt(t.failed)} fallidos{t.pending ? ` · ${t.pending} en cola` : ''}
      </p>
      {data.events.length === 0
        ? <p className="muted">Todavía no llegan menciones ni respuestas a tus historias.</p>
        : (
          <ul className="story-events">
            {data.events.map((e) => (
              <li key={e.mid}>
                <div className="story-event-head">
                  <span className={`kind ${e.status}`}>{STATUS[e.status] || e.status}</span>
                  <span>{KIND[e.kind]}{e.username ? ` de @${e.username}` : ''}</span>
                  <span className="date">{date(e.at)}</span>
                </div>
                {e.text && <div className="muted small">Escribió: «{e.text}»</div>}
                {e.message && <div className="small">DM: {e.message}</div>}
                {e.reason && <div className={`small ${e.status === 'failed' ? 'reel-error' : 'muted'}`}>{e.reason}</div>}
              </li>
            ))}
          </ul>
        )}
    </Panel>
  );
}

function Insights({ data, onChange }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function run(fn, key) {
    setBusy(key);
    setError('');
    try {
      onChange(await fn());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <Panel>
      <h2>Métricas de tus historias</h2>
      <p className="muted">
        Meta solo entrega las métricas mientras la historia está activa (24 h). Con la captura encendida, el servidor las guarda cada hora
        y quedan aquí después de que la historia vence. Si la vieron menos de 5 personas, Meta no muestra métricas.
      </p>
      {error && <p className="error">{error}</p>}
      {data.lastError && <p className="error">Última captura: {data.lastError}</p>}
      <div className="actions">
        <label className="check">
          <input type="checkbox" checked={data.enabled} disabled={Boolean(busy)} onChange={(e) => run(() => api.setStoryInsights(e.target.checked), 'toggle')} />
          Guardar métricas cada hora
        </label>
        <Button
          variant="outline"
          onClick={() => run(api.runStoryInsights, 'run')}
          disabled={Boolean(busy)}>{busy === 'run' ? 'Actualizando…' : 'Actualizar ahora'}</Button>
        {data.lastRun && <span className="muted small">Última vez: {date(data.lastRun)}</span>}
      </div>

      {data.stories.length === 0
        ? <p className="muted">{data.enabled ? 'No hay historias guardadas todavía. Sube una y vuelve en un rato.' : 'Enciende la captura para empezar a guardar las métricas de tus historias.'}</p>
        : (
          <div className="metrics">
            <table className="story-table">
              <thead>
                <tr>
                  <th>Historia</th>
                  <th title="Cuentas únicas que la vieron">Alcance</th>
                  <th>Vistas</th>
                  <th title="Tocaron para salir de tus historias">Salieron</th>
                  <th title="Tocaron para pasar a la siguiente">Siguiente</th>
                  <th title="Tocaron para volver a la anterior">Volvieron</th>
                  <th>Respuestas</th>
                  <th>Compartida</th>
                  <th title="Visitas a tu perfil desde la historia">Perfil</th>
                  <th title="Te siguieron desde la historia">Seguidores</th>
                </tr>
              </thead>
              <tbody>
                {data.stories.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.permalink ? <a href={s.permalink} target="_blank" rel="noreferrer">{date(s.timestamp)} ↗</a> : date(s.timestamp)}
                      <div className="muted small">{s.mediaType === 'VIDEO' ? 'Video' : 'Foto'} · {s.active ? 'activa' : 'vencida'}</div>
                      {s.note && <div className="muted small">{s.note}</div>}
                    </td>
                    <td>{fmt(s.metrics?.reach)}</td>
                    <td>{fmt(s.metrics?.views)}</td>
                    <td>{fmt(s.navigation?.tapExit)}<span className="muted small">{pct(s.exitRate)}</span></td>
                    <td>{fmt(s.navigation?.tapForward)}<span className="muted small">{pct(s.forwardRate)}</span></td>
                    <td>{fmt(s.navigation?.tapBack)}</td>
                    <td>{fmt(s.metrics?.replies)}</td>
                    <td>{fmt(s.metrics?.shares)}</td>
                    <td>{fmt(s.metrics?.profile_visits)}</td>
                    <td>{fmt(s.metrics?.follows)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </Panel>
  );
}

// part: 'replies' (respuestas automáticas), 'metrics' (métricas) o nada (todo, como antes).
export default function Stories({ part }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.stories().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  // Mientras hay avisos en cola, refresca para ver cuándo salen.
  useEffect(() => {
    if (!data?.replies.totals.pending) return undefined;
    const t = setTimeout(load, 5000);
    return () => clearTimeout(t);
  }, [data]);

  if (!data) return error ? <Panel><p className="error">{error}</p></Panel> : <p className="muted pad">Cargando…</p>;
  return (
    <>
      {part !== 'metrics' && <Replies data={data.replies} webhook={data.webhook} mock={data.mock} onReload={load} onChange={(replies) => setData((d) => ({ ...d, replies }))} />}
      {part !== 'replies' && <Insights data={data.insights} onChange={(insights) => setData((d) => ({ ...d, insights }))} />}
    </>
  );
}
