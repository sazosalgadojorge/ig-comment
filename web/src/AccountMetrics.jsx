import { useEffect, useState } from 'react';
import { api } from './api.js';
import { bestHours, countryShares, EUROPE, pct, sum } from './accountMetricsData.js';
import { Bar, BarChart, CartesianGrid, Cell, XAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorAlert, Loading, Notice } from '@/components/notice';

// Métricas de la cuenta: si llegas a quienes no te siguen, cuántos seguidores ganas, a qué hora conviene
// publicar y de dónde es tu audiencia (para ver si los anuncios a España/Europa suman gente).

const PERIODS = [7, 14, 28];
const GENDER = { F: 'Mujeres', M: 'Hombres', U: 'Sin dato' };

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const pctText = (part, total) => { const p = pct(part, total); return p == null ? '—' : `${p}%`; };

let regionNames = null;
function countryName(code) {
  try {
    regionNames ||= new Intl.DisplayNames(['es'], { type: 'region' });
    return regionNames.of(code) || code;
  } catch {
    return code;
  }
}

// Desplazamiento del navegador para pasar las horas UTC del servidor a la hora local.
const offsetHours = () => Math.round(-new Date().getTimezoneOffset() / 60);
const zoneName = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'tu zona horaria';
  }
};
const hh = (h) => `${String(h).padStart(2, '0')}:00`;

const NoData = () => <p className="m-0 text-sm text-muted-foreground">Sin datos todavía (Meta los da a cuentas con 100 seguidores o más).</p>;

function SectionError({ error }) {
  if (!error) return null;
  // El mensaje de Meta tal cual, para saber la razón real (un error de «permiso» de Meta no siempre es por el token).
  const meta = error.meta && (error.permission || error.meta !== error.message) ? ` (Meta: ${error.meta})` : '';
  const why = error.permission
    ? 'Meta no autoriza esta métrica para tu token. Arriba, en «Por qué Meta rechaza algunas métricas», está lo que se pudo revisar'
    : error.message;
  return <p className="m-0 text-sm text-muted-foreground">Meta no dio este dato: {why}{meta}.</p>;
}

// Lo que se ve del token cuando Meta responde con error 10: la causa más probable y los datos para revisarla.
function Diagnosis({ diagnosis }) {
  if (!diagnosis) return null;
  const { facts, hints } = diagnosis;
  const page = facts.pages?.find((p) => p.igId && p.igId === facts.igUserId);
  return (
    <Notice title="Por qué Meta rechaza algunas métricas">
      <ul className="m-0 list-disc pl-4">{hints.map((h) => <li key={h.kind}>{h.text}</li>)}</ul>
      <Collapsible className="mt-2">
        <CollapsibleTrigger asChild><Button variant="link" className="h-auto p-0">Lo que se revisó del token</Button></CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="m-0 mt-2 list-disc pl-4">
            <li>App con la que se generó: {facts.app?.name || 'no se pudo leer'}</li>
            <li>Permisos concedidos: {facts.permissions ? facts.permissions.filter((p) => p.status === 'granted').map((p) => p.permission).join(', ') || 'ninguno' : 'no se pudieron leer'}</li>
            <li>Página conectada a la cuenta: {page ? `${page.name} (tareas: ${page.tasks.join(', ') || 'ninguna'})` : facts.pages ? 'el token no la ve' : 'no se pudo leer'}</li>
            <li>Páginas que ve el token: {facts.pages ? facts.pages.map((p) => p.name).join(', ') || 'ninguna' : 'no se pudieron leer'}</li>
            <li>API: {facts.host} {facts.version}</li>
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </Notice>
  );
}

// Partes de un total (países, edad, género) en una tabla con su barra.
function ShareTable({ label, rows, total, highlight }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{label}</TableHead>
          <TableHead className="w-1/2"><span className="sr-only">Proporción</span></TableHead>
          <TableHead className="text-right">%</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            <TableCell>{r.label}{highlight?.(r.key) && <Badge variant="secondary" className="ml-2">Europa</Badge>}</TableCell>
            <TableCell><Progress value={total ? (r.value / total) * 100 : 0} /></TableCell>
            <TableCell className="text-right tabular-nums">{pctText(r.value, total)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PermissionHelp({ tokenType }) {
  return (
    <Notice title="Tu token no tiene el permiso de métricas de Instagram">
      <p className="m-0">Sin él, Meta no entrega estas cifras.</p>
      {tokenType === 'facebook' ? (
        <ol className="m-0 mt-2 list-decimal pl-4">
          <li>En developers.facebook.com, abre tu app y agrega los permisos instagram_manage_insights y pages_read_engagement (y ads_read si manejas la página de Facebook desde Business Manager).</li>
          <li>Genera un token nuevo (o el del usuario del sistema) marcando esos permisos además de los que ya tenías.</li>
          <li>Reemplaza IG_ACCESS_TOKEN en las variables de Railway (o en tu .env) y vuelve a cargar esta pestaña.</li>
        </ol>
      ) : (
        <ol className="m-0 mt-2 list-decimal pl-4">
          <li>En developers.facebook.com, abre tu app, entra al caso de uso de Instagram (API con inicio de sesión de Instagram) y agrega el permiso instagram_business_manage_insights.</li>
          <li>Genera un token nuevo para tu cuenta con ese permiso además de los que ya tenías (comentarios, mensajes y publicar).</li>
          <li>Reemplaza IG_ACCESS_TOKEN en las variables de Railway (o en tu .env) y vuelve a cargar esta pestaña.</li>
        </ol>
      )}
    </Notice>
  );
}

const shortDay = (date) => new Date(`${date}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' });

function StatCard({ label, value, children }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1 text-sm text-muted-foreground">{children}</CardContent>
    </Card>
  );
}

// Lo que se ve con las métricas ya cargadas (separado para poder probarlo sin Meta).
export function MetricsView({ data }) {
  const errors = data.errors || {};
  const reach = data.reach;
  const views = data.views;
  const follows = data.follows;
  const net = follows?.follows != null && follows?.unfollows != null ? follows.follows - follows.unfollows : null;
  const daily = (data.followerCount || []).map((d) => ({ ...d, label: shortDay(d.date) }));

  // Horas en la zona del navegador, con las 3 de más seguidores conectados.
  const { hours, top } = bestHours(data.online?.hoursUtc, offsetHours());
  const hourRows = hours.map((h) => ({ ...h, label: hh(h.hour).slice(0, 2) }));

  const countries = data.demographics?.country || [];
  const countryTotal = sum(countries);
  const shares = countryShares(countries);
  const ages = data.demographics?.age || [];
  const genders = data.demographics?.gender || [];

  return (
    <div className="grid gap-4">
      <p className="m-0 text-sm text-muted-foreground">
        @{data.account.username} · {fmt(data.account.followers)} seguidores hoy · últimos {data.range.days} días
        {' '}· actualizado {new Date(data.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
        Si el alcance a quienes no te siguen es bajo, Instagram casi no te está mostrando a gente nueva y es difícil ganar seguidores.
      </p>

      <Diagnosis diagnosis={data.diagnosis} />

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Alcance a quienes no te siguen" value={reach?.splitError ? '—' : pctText(reach?.nonFollowers, reach?.total)}>
          {reach?.splitError ? (
            <>
              <span>Alcanzaste {fmt(reach.total)} cuentas, pero Meta no separó cuántas no te siguen. Mira «Vistas de quienes no te siguen».</span>
              <SectionError error={reach.splitError} />
            </>
          ) : <span>{fmt(reach?.nonFollowers)} de {fmt(reach?.total)} cuentas alcanzadas</span>}
          <SectionError error={errors.reach} />
        </StatCard>
        <StatCard label="Vistas de quienes no te siguen" value={pctText(views?.nonFollowers, views?.total)}>
          <span>{fmt(views?.nonFollowers)} de {fmt(views?.total)} vistas</span>
          <SectionError error={errors.views} />
        </StatCard>
        <StatCard label="Seguidores en el período" value={net == null ? '—' : `${net > 0 ? '+' : ''}${fmt(net)}`}>
          <span>{fmt(follows?.follows)} te siguieron · {fmt(follows?.unfollows)} dejaron de seguirte</span>
          <SectionError error={errors.follows} />
        </StatCard>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Seguidores nuevos por día</CardTitle>
          {daily.length > 0 && (
            <CardDescription>{fmt(sum(daily))} en {daily.length} días · del {daily[0].label} al {daily.at(-1).label}. Meta no incluye hoy.</CardDescription>
          )}
        </CardHeader>
        <CardContent className="grid gap-2">
          {daily.length > 0 ? (
            <ChartContainer config={{ value: { label: 'Seguidores nuevos', color: 'var(--color-primary)' } }} className="aspect-auto h-48 w-full">
              <BarChart data={daily} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="value" fill="var(--color-value)" radius={4} />
              </BarChart>
            </ChartContainer>
          ) : !errors.followerCount && <p className="m-0 text-sm text-muted-foreground">Sin datos (Meta solo lo da a cuentas con 100 seguidores o más).</p>}
          <SectionError error={errors.followerCount} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Mejor hora para publicar</CardTitle>
          {hours.length > 0 && (
            <CardDescription>
              Tus seguidores están más conectados a las {top.map(hh).join(', ')} ({zoneName()}, promedio de {data.online.days} días). Publica un poco antes.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="grid gap-2">
          {hours.length > 0 ? (
            <ChartContainer config={{ value: { label: 'Conectados', color: 'var(--color-primary)' } }} className="aspect-auto h-48 w-full">
              <BarChart data={hourRows} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval={2} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="value" fill="var(--color-value)" radius={4}>
                  {hourRows.map((h) => <Cell key={h.hour} fillOpacity={top.includes(h.hour) ? 1 : 0.35} />)}
                </Bar>
              </BarChart>
            </ChartContainer>
          ) : !errors.online && <p className="m-0 text-sm text-muted-foreground">Sin datos todavía (Meta solo lo da a cuentas con 100 seguidores o más).</p>}
          <SectionError error={errors.online} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>De dónde son tus seguidores</CardTitle>
          {shares && <CardDescription>España: {shares.spain}% · Europa: {shares.europe}% de los países que muestra Meta (los 45 principales).</CardDescription>}
        </CardHeader>
        <CardContent className="grid gap-2">
          {shares
            ? <ShareTable label="País" rows={countries.slice(0, 10).map((c) => ({ key: c.key, label: countryName(c.key), value: c.value }))} total={countryTotal} highlight={(k) => EUROPE.has(k)} />
            : !errors.demographics_country && <NoData />}
          <SectionError error={errors.demographics_country} />
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Edad</CardTitle></CardHeader>
          <CardContent className="grid gap-2">
            {ages.length > 0
              ? <ShareTable label="Edad" rows={[...ages].sort((a, b) => a.key.localeCompare(b.key)).map((a) => ({ key: a.key, label: a.key, value: a.value }))} total={sum(ages)} />
              : !errors.demographics_age && <NoData />}
            <SectionError error={errors.demographics_age} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Género</CardTitle></CardHeader>
          <CardContent className="grid gap-2">
            {genders.length > 0
              ? <ShareTable label="Género" rows={genders.map((g) => ({ key: g.key, label: GENDER[g.key] || g.key, value: g.value }))} total={sum(genders)} />
              : !errors.demographics_gender && <NoData />}
            <SectionError error={errors.demographics_gender} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AccountMetrics() {
  const [days, setDays] = useState(28);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load(d = days, fresh = false) {
    setLoading(true);
    setError('');
    try {
      setData(await api.accountInsights(d, fresh));
    } catch (e) {
      setError(e.message);
      // No dejar a la vista cifras de otro período bajo el botón del período nuevo.
      setData((prev) => (prev?.range?.days === d ? prev : null));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(days); }, [days]);

  return (
    <div className="my-4 grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Métricas de la cuenta</CardTitle>
          <CardDescription>Alcance, seguidores, mejor hora para publicar y de dónde es tu audiencia.</CardDescription>
          <CardAction><Button variant="outline" size="sm" onClick={() => load(days, true)} disabled={loading}>{loading ? 'Cargando…' : 'Actualizar'}</Button></CardAction>
        </CardHeader>
        <CardContent>
          <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v))}>
            <TabsList aria-label="Período">
              {PERIODS.map((p) => <TabsTrigger key={p} value={String(p)} disabled={loading}>{p} días</TabsTrigger>)}
            </TabsList>
          </Tabs>
        </CardContent>
      </Card>

      <ErrorAlert>{error}</ErrorAlert>
      {!data && loading && <Loading>Pidiendo tus métricas a Instagram…</Loading>}
      {data?.missingPermission && <PermissionHelp tokenType={data.tokenType} />}

      {data && !data.missingPermission && (
        <div className={loading ? 'opacity-60' : undefined} aria-busy={loading}>
          <MetricsView data={data} />
        </div>
      )}
    </div>
  );
}
