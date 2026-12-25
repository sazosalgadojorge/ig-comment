import { useEffect, useMemo, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { api } from './api.js';
import { usePreference } from './preferences';
import { goodForNew } from './adsData.js';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading } from '@/components/notice';

const METRIC_NAMES = { views: 'Vistas', reach: 'Alcance', likes: 'Me gusta', comments: 'Comentarios', shares: 'Compartidos', saved: 'Guardados' };
const TYPES = { all: 'Todas', reel: 'Reels', photo: 'Fotos', carousel: 'Carruseles' };
const TYPE_LABEL = { reel: 'Reel', photo: 'Foto', carousel: 'Carrusel' };

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// Métricas de cada publicación reciente, en una tabla que se ordena al tocar la columna.
export default function PostMetrics({ go }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [type, setType] = usePreference('postMetrics.type', 'all');
  const [sort, setSort] = usePreference('postMetrics.sort', 'date');

  async function load(fresh = false) {
    setLoading(true);
    setError('');
    try {
      setData(await api.postMetrics({ fresh }));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  const metrics = data?.metrics || [];
  const counts = useMemo(() => {
    const c = { all: 0, reel: 0, photo: 0, carousel: 0 };
    for (const p of data?.posts || []) { c.all++; c[p.type]++; }
    return c;
  }, [data]);
  const posts = useMemo(() => {
    const list = (data?.posts || []).filter((p) => type === 'all' || p.type === type);
    if (sort === 'date') return list.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    return list.sort((a, b) => (b.metrics?.[sort] ?? -1) - (a.metrics?.[sort] ?? -1));
  }, [data, type, sort]);
  const good = useMemo(() => goodForNew(data?.posts || []), [data]);
  const stats = useMemo(() => Object.fromEntries(metrics.map((m) => {
    const vals = posts.map((p) => p.metrics?.[m]).filter((v) => v != null);
    return [m, { avg: vals.length ? Math.round(vals.reduce((t, v) => t + v, 0) / vals.length) : null, max: vals.length ? Math.max(...vals) : null }];
  })), [posts, metrics]);

  const head = (key, label, right = true) => (
    <TableHead key={key} className={right ? 'text-right' : undefined}>
      <button
        type="button"
        onClick={() => setSort(key)}
        className={`inline-flex items-center gap-1 hover:text-foreground ${sort === key ? 'font-semibold text-foreground' : ''}`}
        aria-label={`Ordenar por ${label.toLowerCase()}`}
      >
        {label}
        {sort === key && <ArrowDown className="size-3" />}
      </button>
    </TableHead>
  );

  return (
    <Card className="page-section my-4">
      <CardHeader>
        <CardTitle>Tus publicaciones</CardTitle>
        <CardDescription>Las últimas {counts.all || 50}. Toca una columna para ordenar. Se actualizan cada 10 minutos.</CardDescription>
        <CardAction><Button variant="outline" size="sm" onClick={() => load(true)} disabled={loading}>{loading ? 'Cargando…' : 'Actualizar'}</Button></CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ErrorAlert>{error}</ErrorAlert>
        {!data && loading && <Loading>Cargando métricas de cada publicación…</Loading>}
        {data && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de publicación">
              {Object.entries(TYPES).map(([k, label]) => (
                <Button key={k} size="sm" variant={type === k ? 'default' : 'outline'} onClick={() => setType(k)} disabled={!counts[k]}>
                  {label} <span className="opacity-70">{counts[k]}</span>
                </Button>
              ))}
            </div>

            {posts.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {metrics.map((m) => (
                  <div key={m} className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">{METRIC_NAMES[m] || m} promedio</div>
                    <div className="text-xl font-semibold tabular-nums">{fmt(stats[m]?.avg)}</div>
                  </div>
                ))}
              </div>
            )}

            {posts.length === 0
              ? <p className="m-0 text-sm text-muted-foreground">No hay publicaciones de este tipo.</p>
              : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {head('date', 'Publicación', false)}
                      {metrics.map((m) => head(m, METRIC_NAMES[m] || m))}
                      {go && <TableHead><span className="sr-only">Acciones</span></TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {posts.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="max-w-[22rem]">
                          <a href={p.permalink} target="_blank" rel="noreferrer" className="flex items-center gap-3 hover:underline">
                            {p.thumbnail
                              ? <img src={p.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded object-cover" />
                              : <div className="size-10 shrink-0 rounded bg-muted" />}
                            <div className="min-w-0">
                              <div className="truncate">{p.caption || '(sin texto)'}</div>
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                {day(p.timestamp)} · {TYPE_LABEL[p.type]}
                                {p.repost && <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">resubida</Badge>}
                                {good.has(p.id) && <Badge variant="secondary" className="px-1.5 py-0 text-[10px] text-primary">buena para gente nueva</Badge>}
                              </div>
                            </div>
                          </a>
                          {p.error && <div className="text-xs text-muted-foreground">Sin métricas: {p.error}</div>}
                        </TableCell>
                        {metrics.map((m) => {
                          const v = p.metrics?.[m];
                          const best = v != null && v > 0 && v === stats[m]?.max;
                          const low = v != null && stats[m]?.avg && v < stats[m].avg / 2;
                          return (
                            <TableCell key={m} className={`text-right tabular-nums ${best ? 'font-semibold text-primary' : low ? 'text-muted-foreground' : ''} ${sort === m ? 'bg-muted/40' : ''}`}>
                              {fmt(v)}
                            </TableCell>
                          );
                        })}
                        {go && (
                          <TableCell className="text-right">
                            <Button variant="outline" size="sm" onClick={() => go('promocionar', { target: { mediaId: p.id } })}>Promocionar</Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            <p className="m-0 text-xs text-muted-foreground">En color, la mejor de cada columna; en gris, las que no llegan a la mitad del promedio.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
