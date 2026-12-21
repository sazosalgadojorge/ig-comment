import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Panel } from '@/components/panel';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const pct = (n) => (n == null ? '—' : `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} %`);
const signed = (c) => (c == null ? '—' : `${c.diff > 0 ? '+' : ''}${c.diff.toLocaleString()}`);
const dayLabel = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString() : '');

const COLUMNS = [
  { key: 'followers', label: 'Seguidores', title: 'Seguidores hoy' },
  { key: 'change7', label: '7 días', title: 'Cambio de seguidores desde la foto guardada de hace 7 días (o la más vieja)', render: (r) => signed(r.change7) },
  { key: 'change30', opt: true, label: '30 días', title: 'Cambio de seguidores desde la foto guardada de hace 30 días (o la más vieja)', render: (r) => signed(r.change30) },
  { key: 'postsLast30', label: 'Publ. 30 días', title: 'Publicaciones en los últimos 30 días', render: (r) => (r.postsLast30 == null ? '—' : `${r.postsLast30}${r.postsLast30Capped ? '+' : ''}`) },
  { key: 'avgViews', label: 'Vistas prom.', title: 'Vistas promedio de sus reels recientes' },
  { key: 'avgLikes', label: 'Me gusta prom.', title: 'Me gusta promedio de sus últimas publicaciones', render: (r) => (r.likesHidden ? 'ocultos' : fmt(r.avgLikes)) },
  { key: 'avgComments', opt: true, label: 'Coment. prom.', title: 'Comentarios promedio de sus últimas publicaciones' },
  { key: 'engagement', label: 'Interacción', title: '(Me gusta + comentarios promedio) ÷ seguidores', render: (r) => (r.likesHidden ? '—' : pct(r.engagement)) },
];

// Mini gráfico de seguidores con las fotos guardadas (una por día).
function Spark({ list }) {
  const pts = (list || []).filter((s) => Number.isFinite(s.followers));
  if (pts.length < 2) return null;
  const vals = pts.map((s) => s.followers);
  const min = Math.min(...vals);
  const span = Math.max(...vals) - min || 1;
  const d = pts.map((s, i) => `${(i / (pts.length - 1)) * 80},${18 - ((s.followers - min) / span) * 16}`).join(' ');
  return (
    <svg className="spark" viewBox="0 0 80 20" width="80" height="20" aria-label={`Seguidores desde el ${dayLabel(pts[0].date)}`}>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export default function Compare() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const [sort, setSort] = useState('followers');

  async function load(fresh = false) {
    setBusy(fresh ? 'refresh' : 'load');
    setError('');
    try {
      setData(await api.compare({ fresh }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    if (!input.trim()) return;
    setBusy('add');
    setError('');
    try {
      await api.addCompareAccount(input);
      setInput('');
      setData(await api.compare());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function remove(username) {
    if (!window.confirm(`¿Quitar @${username} de la comparación? También se borra su historial guardado.`)) return;
    setBusy(`rm:${username}`);
    setError('');
    try {
      await api.removeCompareAccount(username);
      setData(await api.compare());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const mode = data?.mode;
  const rows = data ? [data.own, ...data.accounts].filter(Boolean) : [];
  const value = (r) => {
    const v = r[sort];
    return sort.startsWith('change') ? v?.diff : v;
  };
  rows.sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity));

  return (
    <Panel>
      <h2>Comparar cuentas</h2>
      <p className="muted">
        Tus números públicos al lado de otros DJs o productores. Solo funciona con cuentas profesionales (Business o Creator)
        y muestra lo que cualquiera ve en su perfil, no su alcance ni su audiencia.
      </p>

      {mode && !mode.ok && (
        <div className="banner">
          <strong>Con tu token actual no se puede comparar.</strong> {mode.message}
          {' '}El resto de la app sigue funcionando igual. Puedes ir armando la lista: los números aparecen cuando el token esté listo.
          Los pasos están en el README, en «Comparar cuentas».
        </div>
      )}
      {mode?.mock && <p className="muted small">Datos simulados (MOCK_META=1).</p>}
      {error && <p className="error">{error}</p>}

      <form className="actions compare-add" onSubmit={add}>
        <Input
          type="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={input}
          onChange={(e) => { setInput(e.target.value); setError(''); }}
          placeholder="@usuario o enlace de Instagram"
          aria-label="Cuenta para comparar"
          maxLength={120}
        />
        <Button type="submit" disabled={busy === 'add' || !input.trim()}>{busy === 'add' ? 'Buscando…' : 'Agregar'}</Button>
        <Button
          variant="outline"
          type="button"
          onClick={() => load(true)}
          disabled={Boolean(busy) || !mode?.ok}>{busy === 'refresh' ? 'Actualizando…' : 'Actualizar números'}</Button>
      </form>

      {busy === 'load' && !data && <p className="muted">Cargando…</p>}

      {data && rows.length === 0 && <p className="muted">Agrega la primera cuenta para comparar.</p>}

      {rows.length > 0 && (
        <div className="metrics">
          <table>
            <thead>
              <tr>
                <th>Cuenta</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} title={c.title} className={c.opt ? 'opt' : undefined}>
                    <Button
                      variant="link"
                      type="button"
                      onClick={() => setSort(c.key)}
                      aria-pressed={sort === c.key}
                      className="h-auto p-0 text-xs">
                      {c.label}{sort === c.key ? ' ↓' : ''}
                    </Button>
                  </th>
                ))}
                <th className="opt">Tendencia</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.username} className={r.own ? 'own' : ''}>
                  <td>
                    <a href={`https://www.instagram.com/${r.username}/`} target="_blank" rel="noreferrer">@{r.username} ↗</a>
                    {r.own && <span className="muted small"> (tú)</span>}
                    {r.error && <div className="muted small">{r.error}</div>}
                  </td>
                  {COLUMNS.map((c) => <td key={c.key} className={c.opt ? 'opt' : undefined}>{r.error || !mode?.ok ? '—' : c.render ? c.render(r) : fmt(r[c.key])}</td>)}
                  <td className="opt"><Spark list={data.history?.[r.username]} /></td>
                  <td>
                    {!r.own && (
                      <Button
                        variant="link"
                        onClick={() => remove(r.username)}
                        disabled={busy === `rm:${r.username}`}
                        className="h-auto p-0 text-xs">Quitar</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && mode?.ok && (
        <p className="muted small">
          Promedios de las últimas 25 publicaciones de cada cuenta. «7 días», «30 días» y la tendencia salen de una foto por día
          que se guarda al abrir esta pestaña, así que se llenan con el uso. Los números se renuevan cada 30 minutos para no gastar
          el límite de consultas de Meta. Si una cuenta oculta los me gusta, su interacción queda en blanco.
        </p>
      )}
    </Panel>
  );
}
