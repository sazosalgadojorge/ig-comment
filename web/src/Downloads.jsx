// Pestaña «Descargas y fans»: páginas de descarga de remixes que mandan primero a SoundCloud
// (comentar, like, repost, seguir) y después ofrecen el archivo, y la lista de fans.
import { useEffect, useMemo, useState } from 'react';
import { call } from './api.js';
import { Spinner } from './Flash.jsx';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Panel } from '@/components/panel';

export const gatesApi = {
  list: () => call('/gates'),
  info: (url) => call(`/gates/soundcloud-info?url=${encodeURIComponent(url)}`),
  create: (body) => call('/gates', { method: 'POST', body }),
  update: (id, body) => call(`/gates/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => call(`/gates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  fans: () => call('/fans'),
  removeFan: (id) => call(`/fans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

const STEPS = [
  ['comment', 'Comentar', 'el paso principal: botón grande'],
  ['like', 'Dar like', ''],
  ['repost', 'Repostear', ''],
  ['follow', 'Seguir tu perfil', ''],
];
const EMPTY = {
  soundcloudUrl: '',
  title: '',
  artist: '',
  description: '',
  downloadUrl: '',
  artworkUrl: '',
  commentPrompt: '',
  slug: '',
  steps: { comment: true, like: true, repost: true, follow: true },
  askEmail: true,
  showPlayer: true,
  enabled: true,
};
const fmt = (n) => Number(n || 0).toLocaleString('es-CL');
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

function CopyField({ label, value, hint }) {
  const [done, setDone] = useState(false);
  return (
    <div className="dl-copy">
      <span className="muted small">{label}</span>
      <div className="dl-copy-row">
        <Input type="text" readOnly value={value} onFocus={(e) => e.target.select()} aria-label={label} />
        <Button
          variant="outline"
          type="button"
          onClick={async () => { setDone(await copy(value)); setTimeout(() => setDone(false), 1800); }}>{done ? 'Copiado ✓' : 'Copiar'}</Button>
      </div>
      {hint && <span className="muted small">{hint}</span>}
    </div>
  );
}

function GateForm({ initial, onSaved, onCancel }) {
  const [g, setG] = useState(() => ({ ...EMPTY, ...initial, steps: { ...EMPTY.steps, ...initial?.steps } }));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [infoNote, setInfoNote] = useState('');
  const set = (k) => (v) => setG((x) => ({ ...x, [k]: v }));
  const editing = Boolean(initial?.id);

  async function fetchInfo() {
    setBusy('info');
    setError('');
    setInfoNote('');
    try {
      const info = await gatesApi.info(g.soundcloudUrl);
      setG((x) => ({ ...x, soundcloudUrl: info.soundcloudUrl, title: x.title || info.title, artist: x.artist || info.artist, artworkUrl: x.artworkUrl || info.artworkUrl }));
      setInfoNote('Listo: completé lo que estaba vacío con los datos del tema.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function save(e) {
    e.preventDefault();
    setBusy('save');
    setError('');
    try {
      const saved = editing ? await gatesApi.update(initial.id, g) : await gatesApi.create(g);
      onSaved(saved, !editing);
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  }

  return (
    <Panel className="dl-form">
      <h2>{editing ? 'Editar página' : 'Nueva página de descarga'}</h2>
      <form onSubmit={save}>
        <label className="field">
          Enlace del tema en SoundCloud
          <div className="dl-copy-row">
            <Input type="url" inputMode="url" required value={g.soundcloudUrl} placeholder="https://soundcloud.com/doblesmusic/tu-remix" onChange={(e) => set('soundcloudUrl')(e.target.value)} />
            <Button
              variant="outline"
              type="button"
              onClick={fetchInfo}
              disabled={!g.soundcloudUrl.trim() || Boolean(busy)}>{busy === 'info' ? 'Buscando…' : 'Traer título y carátula'}</Button>
          </div>
          <span className="muted small">Los botones de comentar, like y repost abren este tema; «Seguir» abre tu perfil.</span>
        </label>
        {infoNote && <p className="dl-ok small">{infoNote}</p>}

        <div className="dl-grid">
          <label className="field">
            Título
            <Input type="text" required maxLength={120} value={g.title} placeholder="Tema (Doble S Remix)" onChange={(e) => set('title')(e.target.value)} />
          </label>
          <label className="field">
            Artista <span className="muted">(cómo firmas)</span>
            <Input type="text" maxLength={80} value={g.artist} placeholder="Doble S" onChange={(e) => set('artist')(e.target.value)} />
          </label>
        </div>

        <label className="field">
          Enlace del archivo
          <Input type="url" inputMode="url" required value={g.downloadUrl} placeholder="https://drive.google.com/…" onChange={(e) => set('downloadUrl')(e.target.value)} />
          <span className="muted small">Google Drive, Dropbox o donde lo tengas, con acceso para cualquiera que tenga el enlace. No se muestra en la página: se abre al tocar «Descargar».</span>
        </label>

        <div className="dl-grid">
          <label className="field">
            Carátula <span className="muted">(enlace a la imagen, opcional)</span>
            <Input type="url" inputMode="url" value={g.artworkUrl} placeholder="https://…jpg" onChange={(e) => set('artworkUrl')(e.target.value)} />
          </label>
          {g.artworkUrl.startsWith('https://') && <img className="dl-art-preview" src={g.artworkUrl} alt="Vista previa de la carátula" />}
        </div>

        <label className="field">
          Texto bajo el título <span className="muted">(opcional)</span>
          <Input type="text" maxLength={500} value={g.description} placeholder={g.artist ? `Descarga gratis de ${g.artist}` : 'Descarga gratis'} onChange={(e) => set('description')(e.target.value)} />
        </label>

        <fieldset className="field">
          <legend>Paso 1: pasar por SoundCloud</legend>
          <p className="muted small dl-legend-note">Son invitaciones: la descarga queda disponible igual, porque SoundCloud no permite exigirlas a cambio de un archivo.</p>
          {STEPS.map(([k, label, note]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={g.steps[k]} onChange={(e) => setG((x) => ({ ...x, steps: { ...x.steps, [k]: e.target.checked } }))} />
              {label} {note && <span className="muted small">({note})</span>}
            </label>
          ))}
          {g.steps.comment && (
            <label className="field">
              Frase que invita a comentar
              <Input type="text" maxLength={160} value={g.commentPrompt} placeholder="Déjame un comentario con lo que te pareció. Los leo todos." onChange={(e) => set('commentPrompt')(e.target.value)} />
            </label>
          )}
        </fieldset>

        <fieldset className="field">
          <legend>Paso 2: descarga</legend>
          <label className="check">
            <input type="checkbox" checked={g.askEmail} onChange={(e) => set('askEmail')(e.target.checked)} />
            Ofrecer dejar correo, Instagram y SoundCloud para avisarle de nuevos remixes (opcional para el fan, con casilla de aceptación)
          </label>
          <label className="check">
            <input type="checkbox" checked={g.showPlayer} onChange={(e) => set('showPlayer')(e.target.checked)} />
            Mostrar el reproductor de SoundCloud arriba
          </label>
        </fieldset>

        <details className="dl-more">
          <summary>Más opciones</summary>
          <label className="field">
            Nombre del enlace <span className="muted">(…/d/<b>{g.slug || 'se-crea-del-titulo'}</b>)</span>
            <Input type="text" maxLength={60} value={g.slug} placeholder="se crea del título" onChange={(e) => set('slug')(e.target.value.toLowerCase().replace(/\s+/g, '-'))} />
          </label>
          <label className="check">
            <input type="checkbox" checked={g.enabled} onChange={(e) => set('enabled')(e.target.checked)} />
            Página activa
          </label>
        </details>

        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <Button disabled={Boolean(busy)}>{busy === 'save' ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear página'}</Button>
          <Button
            variant="outline"
            type="button"
            onClick={onCancel}
            disabled={busy === 'save'}>Cancelar</Button>
        </div>
      </form>
    </Panel>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="dl-stat">
      <strong>{value}</strong>
      <span>{label}</span>
      {sub && <em>{sub}</em>}
    </div>
  );
}

function GateCard({ gate, base, justCreated, onEdit, onToggle, onDelete, busy }) {
  const s = gate.stats || {};
  const url = `${base}/d/${gate.slug}`;
  const [confirming, setConfirming] = useState(false);
  return (
    <Panel className={`dl-card${gate.enabled ? '' : ' off'}`}>
      <div className="dl-card-head">
        {gate.artworkUrl ? <img src={gate.artworkUrl} alt="" /> : <div className="dl-art-empty" aria-hidden="true">♪</div>}
        <div className="dl-card-title">
          <h3>{gate.title}</h3>
          <p className="muted small">
            {gate.enabled ? <span className="chip strong">Activa</span> : <span className="chip">Pausada</span>}{' '}
            Creada el {day(gate.createdAt)}
          </p>
        </div>
      </div>

      {justCreated && <p className="dl-ok">Página creada. Copia el enlace para el DM y pégalo en el botón de tu reel.</p>}

      <div className="dl-stats">
        <Stat label="Visitas" value={fmt(s.visits)} />
        <Stat label="Comentar" value={fmt(s.comment)} sub={pct(s.comment, s.visits)} />
        <Stat label="Like" value={fmt(s.like)} />
        <Stat label="Repost" value={fmt(s.repost)} />
        <Stat label="Seguir" value={fmt(s.follow)} />
        <Stat label="Descargas" value={fmt(s.downloads)} sub={pct(s.downloads, s.visits)} />
        <Stat label="Dejaron datos" value={fmt(s.signups)} />
      </div>
      <p className="muted small">Cuenta toques en los botones, no si la persona terminó comentando: SoundCloud no lo informa. Cada persona cuenta una vez cada 30 min.</p>

      <CopyField label="Enlace para el botón del DM" value={`${url}?ig={username}`} hint="En «DMs a comentarios», activa el botón y pega este enlace. FlashReply cambia {username} por el usuario de cada persona y su Instagram aparece ya escrito en la página." />
      <CopyField label="Enlace para compartir (bio, historias)" value={url} />

      <div className="actions">
        <Button variant="outline" asChild><a href={url} target="_blank" rel="noreferrer">Ver página ↗</a></Button>
        <Button variant="outline" onClick={onEdit} disabled={busy}>Editar</Button>
        <Button variant="outline" onClick={onToggle} disabled={busy}>{gate.enabled ? 'Pausar' : 'Activar'}</Button>
        {confirming ? (
          <>
            <Button variant="destructive" onClick={onDelete} disabled={busy}>Sí, borrar</Button>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>No</Button>
          </>
        ) : (
          <Button variant="outline" onClick={() => setConfirming(true)} disabled={busy}>Borrar</Button>
        )}
      </div>
    </Panel>
  );
}

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // que Excel no lo lea como fórmula
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function fansCsv(rows) {
  const head = ['instagram', 'soundcloud', 'correo', 'descargas', 'temas', 'comentarios_ig', 'primera_vez', 'ultima_vez', 'acepto_avisos'];
  const lines = rows.map((r) => [r.instagram, r.soundcloud, r.email, r.downloads.length, [...new Set(r.downloads.map((d) => d.title))].join(' | '), r.comments, r.firstSeen, r.lastSeen, r.consentAt].map(csvCell).join(','));
  return `\uFEFF${[head.join(','), ...lines].join('\r\n')}\r\n`;
}

const SOURCE = { both: 'Comentó y descargó', download: 'Descargó', instagram: 'Comentó en Instagram' };

function Fans() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('all');
  const [confirm, setConfirm] = useState('');

  const load = () => gatesApi.fans().then((r) => setRows(r.fans)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^@/, '');
    return (rows || []).filter((r) =>
      (only === 'all' || (only === 'email' ? r.email : only === 'download' ? r.downloads.length : r.comments)) &&
      (!t || [r.instagram, r.soundcloud, r.email].some((v) => v.includes(t))));
  }, [rows, q, only]);

  function exportCsv() {
    const blob = new Blob([fansCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fans-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function remove(id) {
    setError('');
    try {
      await gatesApi.removeFan(id);
      setConfirm('');
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!rows) return error ? <p className="error">{error}</p> : <Spinner hint="tus fans" />;
  const emails = rows.filter((r) => r.email).length;
  return (
    <Panel>
      <div className="section-head">
        <h2>Fans <span className="muted">({fmt(rows.length)})</span></h2>
        <Button variant="outline" onClick={exportCsv} disabled={!shown.length}>Exportar CSV</Button>
      </div>
      <p className="muted">
        Quienes comentaron tus reels y recibieron algo desde FlashReply, más quienes dejaron sus datos al descargar. {fmt(emails)} con correo.
        La app no lee tu bandeja de DMs, así que quien solo te escribió por mensaje no aparece.
      </p>
      <div className="dl-filters">
        <Input type="search" value={q} placeholder="Buscar por usuario o correo" onChange={(e) => setQ(e.target.value)} aria-label="Buscar fans" />
        <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Filtrar">
          <option value="all">Todos</option>
          <option value="email">Con correo</option>
          <option value="download">Descargaron</option>
          <option value="comments">Comentaron</option>
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {!rows.length ? (
        <p className="muted pad">Todavía no hay fans. Aparecen cuando FlashReply le responde a alguien o cuando alguien deja sus datos en una página de descarga.</p>
      ) : !shown.length ? (
        <p className="muted pad">Nadie coincide con la búsqueda.</p>
      ) : (
        <div className="dl-table-wrap">
          <table className="dl-table">
            <thead>
              <tr><th>Instagram</th><th>SoundCloud</th><th>Correo</th><th>Descargas</th><th>Comentarios</th><th>Última vez</th><th /></tr>
            </thead>
            <tbody>
              {shown.slice(0, 500).map((r) => (
                <tr key={r.id || `ig:${r.instagram}`}>
                  <td data-label="Instagram">{r.instagram ? <a href={`https://www.instagram.com/${r.instagram}/`} target="_blank" rel="noreferrer">@{r.instagram}</a> : '—'}<div className="muted small">{SOURCE[r.source]}</div></td>
                  <td data-label="SoundCloud">{r.soundcloud ? <a href={`https://soundcloud.com/${r.soundcloud}`} target="_blank" rel="noreferrer">{r.soundcloud}</a> : '—'}</td>
                  <td data-label="Correo">{r.email || '—'}</td>
                  <td data-label="Descargas" title={[...new Set(r.downloads.map((d) => d.title))].join('\n')}>{fmt(r.downloads.length)}</td>
                  <td data-label="Comentarios">{fmt(r.comments)}</td>
                  <td data-label="Última vez">{day(r.lastSeen)}</td>
                  <td className="dl-row-action">
                    {r.id && (confirm === r.id ? (
                      <span className="dl-confirm"><Button variant="destructive" onClick={() => remove(r.id)}>Borrar datos</Button><Button variant="outline" onClick={() => setConfirm('')}>No</Button></span>
                    ) : (
                      <Button
                        variant="link"
                        onClick={() => setConfirm(r.id)}
                        title="Borra correo, Instagram y SoundCloud que dejó al descargar"
                        className="h-auto p-0 text-xs">Borrar</Button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > 500 && <p className="muted small pad">Se muestran 500 de {fmt(shown.length)}. Exporta el CSV para ver todos.</p>}
        </div>
      )}
    </Panel>
  );
}

// part: 'pages' o 'fans' muestra solo esa parte (la navegación lateral ya las separa); sin part, con pestañas como antes.
export default function Downloads({ part }) {
  const [tabView, setView] = useState('pages');
  const view = part || tabView;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null · {} (nueva) · gate
  const [created, setCreated] = useState('');
  const [busy, setBusy] = useState('');

  const load = () => gatesApi.list().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function toggle(gate) {
    setBusy(gate.id);
    setError('');
    try {
      await gatesApi.update(gate.id, { ...gate, enabled: !gate.enabled });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function remove(gate) {
    setBusy(gate.id);
    setError('');
    try {
      await gatesApi.remove(gate.id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="downloads">
      {!part && (
        <Tabs value={view} onValueChange={setView} className="mt-2">
          <TabsList aria-label="Descargas y fans">
            <TabsTrigger value="pages">Páginas de descarga</TabsTrigger>
            <TabsTrigger value="fans">Fans</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {view === 'fans' && <Fans />}

      {view === 'pages' && (
        <>
          {editing ? (
            <GateForm
              initial={editing}
              onCancel={() => setEditing(null)}
              onSaved={async (g, isNew) => {
                setEditing(null);
                setCreated(isNew ? g.id : '');
                await load();
              }}
            />
          ) : (
            <Panel className="dl-intro">
              <div className="section-head">
                <h2>Páginas de descarga</h2>
                <Button onClick={() => { setCreated(''); setEditing({}); }}>+ Nueva página</Button>
              </div>
              <p className="muted">
                Cada remix tiene su página: primero invita a comentar, dar like o repostear en SoundCloud, y abajo está la descarga.
                Mándala desde el botón del DM de tu reel. SoundCloud no permite exigir esos pasos, así que la descarga nunca se bloquea.
              </p>
            </Panel>
          )}
          {error && <p className="error">{error}</p>}
          {!data && !error && <Spinner hint="tus páginas" />}
          {data && !data.gates.length && !editing && <p className="muted pad">Todavía no tienes páginas. Crea la primera con el enlace de tu remix en SoundCloud.</p>}
          {data && !editing && [...data.gates].reverse().map((g) => (
            <GateCard
              key={g.id}
              gate={g}
              base={data.base}
              justCreated={created === g.id}
              busy={busy === g.id}
              onEdit={() => { setCreated(''); setEditing(g); }}
              onToggle={() => toggle(g)}
              onDelete={() => remove(g)}
            />
          ))}
        </>
      )}
    </div>
  );
}
