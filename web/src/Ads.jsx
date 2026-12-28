import { useEffect, useState } from 'react';
import { adsManagerUrl } from './adsData.js';
import { adsApi, AUDIENCE_TEXT, GOAL_TEXT, money } from './adsApi.js';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

const STATUS = {
  ACTIVE: ['Activa', 'bg-green-500'],
  PAUSED: ['En pausa', 'bg-muted-foreground'],
  CAMPAIGN_PAUSED: ['En pausa', 'bg-muted-foreground'],
  IN_PROCESS: ['En revisión', 'bg-amber-500'],
  PENDING_REVIEW: ['En revisión', 'bg-amber-500'],
  WITH_ISSUES: ['Con problemas', 'bg-red-500'],
  DISAPPROVED: ['Rechazada', 'bg-red-500'],
  ENDED: ['Terminó', 'bg-muted-foreground'],
};
const fmt = (n) => Number(n || 0).toLocaleString();

function Tile({ label, value, hint }) {
  return (
    <div className="min-w-0 flex-[1_1_180px] rounded-lg border p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

// Promociones creadas desde la app: resultados y pausar/activar.
export default function Ads({ go }) {
  const [confirm, confirmDialog] = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');

  async function load(fresh = false) {
    setLoading(true);
    setError('');
    try {
      setData(await adsApi.list({ fresh }));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function toggle(p) {
    const active = p.status !== 'ACTIVE';
    if (active && !(await confirm({
      title: '¿Activar esta promoción?',
      description: `Empieza a gastar hasta ${money(p.daily, p.currency)} por día hasta completar ${p.days} días desde que la creaste.`,
      confirmLabel: 'Activar',
    }))) return;
    setBusyId(p.id);
    setError('');
    try {
      await adsApi.setActive(p.id, active);
      await load(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId('');
    }
  }

  const list = data?.promotions || [];
  const currency = list[0]?.currency || 'USD';
  const spend = list.reduce((t, p) => t + p.spend, 0);
  const reachNew = list.filter((p) => p.audience === 'new').reduce((t, p) => t + p.reach, 0);
  const spendNew = list.filter((p) => p.audience === 'new').reduce((t, p) => t + p.spend, 0);

  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle>Tus promociones</CardTitle>
        <CardDescription>Los números vienen de Meta y se actualizan cada 10 minutos.</CardDescription>
        <CardAction className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={loading}>{loading ? 'Cargando…' : 'Actualizar'}</Button>
          <Button size="sm" onClick={() => go('promocionar')}>Promocionar</Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ErrorAlert>{error}</ErrorAlert>
        {!data && loading && <Loading>Cargando tus promociones…</Loading>}
        {data && !list.length && (
          <Notice title="Todavía no has promocionado nada">
            Elige una publicación en «Promocionar» o desde la tabla de «Publicaciones».
          </Notice>
        )}
        {list.length > 0 && (
          <>
            <div className="flex flex-wrap gap-3">
              <Tile label="Gastado" value={money(Math.round(spend * 100) / 100, currency)} />
              <Tile label="Personas nuevas alcanzadas" value={fmt(reachNew)} hint="con «Gente que no me conoce»" />
              <Tile label="Costo por 1.000 personas nuevas" value={reachNew ? money(Math.round((spendNew / reachNew) * 1000 * 100) / 100, currency) : '—'} />
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Promoción</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Gastado</TableHead>
                    <TableHead className="text-right">Alcance</TableHead>
                    <TableHead className="text-right">Resultado</TableHead>
                    <TableHead className="text-right">Costo c/u</TableHead>
                    <TableHead className="text-right" title="Veces que la vio cada persona, en promedio">Frecuencia</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((p) => {
                    const [label, dot] = STATUS[p.status] || [p.status, 'bg-muted-foreground'];
                    const canToggle = p.status === 'ACTIVE' || (!p.needsAd && ['PAUSED', 'CAMPAIGN_PAUSED'].includes(p.status));
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="max-w-[18rem] whitespace-normal">
                          {p.permalink ? <a href={p.permalink} target="_blank" rel="noreferrer" className="font-medium hover:underline">{p.caption || '(sin texto)'}</a> : <span className="font-medium">{p.caption || '(sin texto)'}</span>}
                          <div className="text-xs text-muted-foreground">{AUDIENCE_TEXT[p.audience]} · {GOAL_TEXT[p.goal]} · {money(p.daily, p.currency)}/día · {p.days} días</div>
                          {p.needsAd && <a className="text-xs font-semibold text-primary hover:underline" href={adsManagerUrl(p)} target="_blank" rel="noreferrer">
                            {p.status === 'ACTIVE' ? 'Gestionar en Meta' : 'Revisar y terminar en Meta'} · Conjunto {p.adsetId}
                          </a>}
                          {p.error && <div className="text-xs text-destructive">{p.error}</div>}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="outline" size="sm" className="rounded-full" disabled={!canToggle || busyId === p.id}
                            onClick={() => toggle(p)} aria-label={canToggle ? `${label}: tocar para ${p.status === 'ACTIVE' ? 'pausar' : 'activar'}` : label}
                          >
                            <span className={`size-2 rounded-full ${dot}`} />{busyId === p.id ? '…' : label}
                          </Button>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(p.spend, p.currency)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(p.reach)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(p.result.value)} <span className="text-xs text-muted-foreground">{p.result.label}</span></TableCell>
                        <TableCell className="text-right tabular-nums">{p.result.value && p.goal !== 'reach' ? money(Math.round((p.spend / p.result.value) * 100) / 100, p.currency) : '—'}</TableCell>
                        <TableCell className={`text-right tabular-nums ${p.frequency > 2.5 ? 'font-semibold text-primary' : ''}`}>{p.frequency ? p.frequency.toFixed(1) : '—'}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <p className="m-0 text-xs text-muted-foreground">Frecuencia en color: la misma gente ya la vio varias veces; conviene promocionar otra publicación.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
