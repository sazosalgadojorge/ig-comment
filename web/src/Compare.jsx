import { Chart, Views, useColumns, selectClass } from './Views';
import { usePreference } from './preferences';
import { ActionsMenu } from '@/components/workspace';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { ArrowDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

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
    <svg className="text-primary" viewBox="0 0 80 20" width="80" height="20" aria-label={`Seguidores desde el ${dayLabel(pts[0].date)}`}>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export default function Compare() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const [sort, setSort] = usePreference('compare.sort', 'followers');
  const [metric, setMetric] = usePreference('compare.metric', 'followers');
  const [period, setPeriod] = usePreference('compare.period', 'change7');
  const cols = useColumns('compare', [null, ...COLUMNS.map((c) => c.label), 'Tendencia']);
  const [confirm, confirmDialog] = useConfirm();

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
    if (!(await confirm({ title: `¿Quitar @${username} de la comparación?`, description: 'También se borra su historial guardado.', confirmLabel: 'Quitar', destructive: true }))) return;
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
  const ranking = rows.filter((r) => Number.isFinite(r[period]?.diff)).sort((a, b) => b[period].diff - a[period].diff);
  rows.sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity));

  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">Compara las métricas públicas de cuentas profesionales de Instagram.</p>
        {mode && !mode.ok && (
          <Notice title="Con tu token actual no se puede comparar">
            {mode.message} El resto de la app sigue funcionando igual. Puedes ir armando la lista: los números aparecen cuando el token esté listo.
            Los pasos están en el README, en «Comparar cuentas».
          </Notice>
        )}
        <ErrorAlert>{error}</ErrorAlert>

        <form className="flex max-w-5xl flex-wrap gap-2 [&_input]:basis-48" onSubmit={add}>
          <Input
            type="text"
            className="min-w-0 flex-1"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={input}
            onChange={(e) => { setInput(e.target.value); setError(''); }}
            placeholder="@usuario o enlace"
            aria-label="Cuenta para comparar"
            maxLength={120}
          />
          <Button type="submit" disabled={busy === 'add' || !input.trim()}>{busy === 'add' ? 'Buscando…' : 'Agregar'}</Button>
          <Button variant="outline" type="button" onClick={() => load(true)} disabled={Boolean(busy) || !mode?.ok}>{busy === 'refresh' ? 'Actualizando…' : 'Actualizar números'}</Button>
          {rows.length > 0 && <Views name="compare" control={cols.control} />}
        </form>

        {busy === 'load' && !data && <Loading />}
        {data && rows.length === 0 && <p className="m-0 text-sm text-muted-foreground">Agrega la primera cuenta para comparar.</p>}

        {rows.length > 0 && (
          <Table className={cols.className}>
            <TableHeader>
              <TableRow>
                <TableHead>Cuenta</TableHead>
                {COLUMNS.map((c) => (
                  <TableHead key={c.key} title={c.title} className={c.opt ? 'hidden text-right lg:table-cell' : 'text-right'}>
                    <Button variant="ghost" size="sm" type="button" className="-mr-3" onClick={() => setSort(c.key)} aria-pressed={sort === c.key}>
                      {c.label}{sort === c.key && <ArrowDown />}
                    </Button>
                  </TableHead>
                ))}
                <TableHead className="hidden lg:table-cell">Tendencia</TableHead>
                <TableHead><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.username} data-state={r.own ? 'selected' : undefined}>
                  <TableCell>
                    <a href={`https://www.instagram.com/${r.username}/`} target="_blank" rel="noreferrer" className="font-medium hover:underline">@{r.username}</a>
                    {r.own && <span className="text-muted-foreground"> (tú)</span>}
                    {r.error && <div className="text-xs text-muted-foreground">{r.error}</div>}
                  </TableCell>
                  {COLUMNS.map((c) => (
                    <TableCell key={c.key} className={c.opt ? 'hidden text-right tabular-nums lg:table-cell' : 'text-right tabular-nums'}>
                      {r.error || !mode?.ok ? '—' : c.render ? c.render(r) : fmt(r[c.key])}
                    </TableCell>
                  ))}
                  <TableCell className="hidden lg:table-cell"><Spark list={data.history?.[r.username]} /></TableCell>
                  <TableCell className="text-right">
                    {!r.own && <ActionsMenu label={`Acciones de @${r.username}`} disabled={busy === `rm:${r.username}`}>
                      <DropdownMenuItem variant="destructive" onSelect={() => remove(r.username)}>Quitar de la lista</DropdownMenuItem>
                    </ActionsMenu>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {rows.length > 0 && mode?.ok && (
          <>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto font-semibold">Ranking de crecimiento</h3>
            <select className={selectClass} value={period} aria-label="Período del ranking" onChange={(e) => setPeriod(e.target.value)}>
              <option value="change7">7 días</option><option value="change30">30 días</option>
            </select>
            <select className={selectClass} value={metric} aria-label="Métrica histórica" onChange={(e) => setMetric(e.target.value)}>
              {COLUMNS.filter((c) => ['followers', 'avgLikes', 'avgViews', 'avgComments', 'engagement'].includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          {!ranking.length && <p className="text-sm text-muted-foreground">El ranking aparecerá cuando haya dos mediciones en días distintos.</p>}
          <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ranking.map((r, i) => <Chart key={r.username} title={(i + 1) + '. @' + r.username + ' · ' + signed(r[period]) + ' seguidores'}
              points={(data.history?.[r.username] || []).filter((s) => s.date >= r[period].since).map((s) => ({ date: s.date, value: s[metric] }))} />)}
          </div>
          <section className="grid gap-2 border-t pt-4 text-sm">
            <h3 className="font-medium">Cómo se calculan las métricas</h3>
            <div className="grid gap-2 text-muted-foreground md:grid-cols-2 md:gap-6">
              <p>Los promedios usan las últimas 25 publicaciones de cada cuenta. Si una cuenta oculta los Me gusta, su interacción queda en blanco.</p>
              <p>Los datos se actualizan cada 30 minutos. La tendencia y los cambios a 7 y 30 días usan una medición por cada día que abras esta sección.</p>
            </div>
          </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
