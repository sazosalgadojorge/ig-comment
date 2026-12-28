import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ArrowUpRight, Check, Clock, Plus, Search, Wallet, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { ErrorAlert, Loading } from '@/components/notice';
import { cn } from '@/lib/utils';
import { api } from './api.js';
import { daysSince, formatMoney, localTime } from './calendarData.js';
import { clientSummary, feeRows, mainCurrency, matchesClient, moneyText, monthlySummary, sumByCurrency, years } from './feesData.js';
import { selectClass } from './Views';

// Colores de estado: verde pagado, ámbar pendiente y gris para lo que aún no ocurre.
const chartConfig = {
  paid: { label: 'Cobrado', color: '#0aac23' },
  due: { label: 'Por cobrar', color: '#fbb315' },
  upcoming: { label: 'Próximo', color: '#8c8c8c' },
};
const STATUS = {
  paid: { label: 'Pagado', icon: Check, className: 'text-emerald-600 dark:text-emerald-400' },
  due: { label: 'Por cobrar', icon: Wallet, className: 'text-amber-600 dark:text-amber-400' },
  upcoming: { label: 'Próximo', icon: Clock, className: 'text-muted-foreground' },
};
const TABS = [['due', 'Por cobrar'], ['upcoming', 'Próximos'], ['paid', 'Pagados'], ['all', 'Todos']];

const dayLabel = (day, year = false) => new Date(day).toLocaleDateString('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
const ago = (days) => days <= 0 ? 'terminó hoy' : days === 1 ? 'hace 1 día' : 'hace ' + days + ' días';
const compact = (v) => v >= 1e6 ? Math.round(v / 1e5) / 10 + 'M' : v >= 1e3 ? Math.round(v / 100) / 10 + 'K' : String(v);

function Stat({ label, value, children }) {
  return <Card className="gap-1 border-0 bg-muted/70 py-4">
    <CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-2xl tabular-nums wrap-anywhere">{value}</CardTitle></CardHeader>
    <CardContent className="text-sm text-muted-foreground">{children}</CardContent>
  </Card>;
}

function StatusTag({ status }) {
  const { label, icon: Icon, className } = STATUS[status];
  return <span className={cn('inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap', className)}><Icon aria-hidden className="size-3" />{label}</span>;
}

function MonthChart({ months, currency }) {
  const data = months.map((m) => ({ label: m.label, ...Object.fromEntries(Object.keys(chartConfig).map((k) => [k, m.totals[currency]?.[k] || 0])) }));
  return <ChartContainer config={chartConfig} className="aspect-auto h-60 w-full">
    <BarChart data={data} accessibilityLayer margin={{ left: 4, right: 4 }}>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
      <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={compact} allowDecimals={false} />
      <ChartTooltip cursor={{ fillOpacity: 0.4 }} content={<ChartTooltipContent formatter={(value, name, item) => <>
        <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} />
        <span className="flex flex-1 justify-between gap-3"><span className="text-muted-foreground">{chartConfig[name].label}</span>
          <span className="font-medium tabular-nums">{formatMoney(value, currency)}</span></span>
      </>} />} />
      <ChartLegend content={<ChartLegendContent />} />
      {Object.keys(chartConfig).map((key) => <Bar key={key} dataKey={key} stackId="fees" fill={'var(--color-' + key + ')'}
        maxBarSize={24} radius={[4, 4, 0, 0]} stroke="var(--card)" strokeWidth={2} />)}
    </BarChart>
  </ChartContainer>;
}

function MonthTable({ months }) {
  const rows = months.filter((m) => Object.keys(m.totals).length);
  const text = (m, key) => moneyText(Object.fromEntries(Object.entries(m.totals).map(([c, t]) => [c, t[key]])));
  const total = { totals: {} };
  for (const m of rows) for (const [c, t] of Object.entries(m.totals)) {
    const sum = total.totals[c] ||= { paid: 0, due: 0, upcoming: 0, expenses: 0, net: 0, count: 0 };
    for (const k of Object.keys(sum)) sum[k] += t[k];
  }
  const count = (m) => Object.values(m.totals).reduce((n, t) => n + t.count, 0);
  const cells = (m) => <>
    <TableCell className="text-right tabular-nums">{count(m)}</TableCell>
    {['paid', 'due', 'upcoming', 'expenses', 'net'].map((k) => <TableCell key={k} className={cn('text-right tabular-nums', k === 'net' && 'font-medium')}>{text(m, k)}</TableCell>)}
  </>;
  if (!rows.length) return null;
  return <Table>
    <TableHeader><TableRow>
      <TableHead>Mes</TableHead><TableHead className="text-right">Eventos</TableHead>
      <TableHead className="text-right">Cobrado</TableHead><TableHead className="text-right">Por cobrar</TableHead><TableHead className="text-right">Próximo</TableHead>
      <TableHead className="text-right">Gastos</TableHead><TableHead className="text-right">Ganancia</TableHead>
    </TableRow></TableHeader>
    <TableBody>{rows.map((m) => <TableRow key={m.month}><TableCell className="capitalize">{m.label}</TableCell>{cells(m)}</TableRow>)}</TableBody>
    {rows.length > 1 && <TableFooter><TableRow><TableCell>Total</TableCell>{cells(total)}</TableRow></TableFooter>}
  </Table>;
}

function Clients({ groups, pick, selected }) {
  const [all, setAll] = useState(false);
  const shown = all ? groups : groups.slice(0, 5);
  return <Card className="page-section">
    <CardHeader>
      <CardTitle>Por quién paga</CardTitle>
      <CardDescription>Lo que te debe cada productora, local o persona. Vincula a quién paga con Networking desde el evento.</CardDescription>
    </CardHeader>
    <CardContent>
      <ul className="divide-y">
        {shown.map((g) => <li key={g.key}>
          <button className={cn('flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-2.5 text-left text-sm hover:bg-muted', selected === g.key && 'bg-muted')}
            aria-pressed={selected === g.key} onClick={() => pick(selected === g.key ? '' : g.key)}>
            <span className="grid min-w-0 flex-1 basis-40 gap-0.5">
              <span className="truncate font-medium">{g.name}</span>
              <span className="text-xs text-muted-foreground">{[g.role, g.count === 1 ? '1 evento' : g.count + ' eventos', 'cobrado ' + moneyText(g.paid)].filter(Boolean).join(' · ')}</span>
            </span>
            {g.late > 0 ? <span className="text-right">
              <span className="block font-semibold tabular-nums">{moneyText(g.owed)}</span>
              <span className="text-xs text-amber-600 dark:text-amber-400">por cobrar</span>
            </span> : <span className="text-xs text-muted-foreground">Al día</span>}
          </button>
        </li>)}
      </ul>
      {groups.length > 5 && <Button size="sm" variant="ghost" className="mt-1" onClick={() => setAll(!all)}>{all ? 'Ver menos' : 'Ver los ' + groups.length}</Button>}
    </CardContent>
  </Card>;
}

export default function Fees({ go, target }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [year, setYear] = useState('');
  const [tab, setTab] = useState('due');
  const [query, setQuery] = useState('');
  const [paying, setPaying] = useState('');
  const [payError, setPayError] = useState('');
  const [contacts, setContacts] = useState([]);
  const [client, setClient] = useState(target?.contactId ? 'id:' + target.contactId : '');

  useEffect(() => {
    let active = true;
    setError('');
    api.calendar().then((result) => { if (active) setData(result); }).catch((e) => { if (active) setError(e.message); });
    api.contacts().then((result) => { if (active) setContacts(result.contacts); }).catch(() => {});
    return () => { active = false; };
  }, [refresh]);

  const local = data && localTime(Date.now(), data.timeZone);
  const rows = useMemo(() => data ? feeRows(data.events, data.timeZone, local) : [], [data, local?.slice(0, 13)]);

  if (error) return <div className="grid justify-items-start gap-2 pt-2"><ErrorAlert>{error}</ErrorAlert><Button onClick={() => setRefresh(refresh + 1)}>Reintentar</Button></div>;
  if (!data) return <Loading>Cargando cobros…</Loading>;

  const today = local.slice(0, 10);
  const selected = year || today.slice(0, 4);
  const months = monthlySummary(rows, selected);
  const inYear = rows.filter((r) => r.day.startsWith(selected + '-'));
  const due = rows.filter((r) => r.status === 'due').sort((a, b) => a.day.localeCompare(b.day));
  const upcoming = rows.filter((r) => r.status === 'upcoming');
  const currency = mainCurrency(inYear);
  const others = [...new Set(inYear.map((r) => r.currency))].filter((c) => c !== currency);
  const create = () => go('calendario', { target: { create: true, fee: true, day: today } });
  const groups = clientSummary(rows, contacts);
  const clientName = client && groups.find((g) => g.key === client)?.name;

  // Lo pendiente se muestra de todos los años; el resto, del año elegido.
  const needle = query.trim().toLowerCase();
  const listed = (tab === 'due' ? due : inYear.filter((r) => tab === 'all' || r.status === tab))
    .filter((r) => matchesClient(r, client) && (!needle || (r.title + ' ' + r.client).toLowerCase().includes(needle)))
    .sort((a, b) => tab === 'due' ? 0 : tab === 'upcoming' ? a.day.localeCompare(b.day) : b.day.localeCompare(a.day));

  async function markPaid(row) {
    setPaying(row.id);
    setPayError('');
    try {
      const saved = await api.saveEvent({ ...row.event, fee: { ...row.event.fee, paidAt: today } });
      setData((d) => ({ ...d, events: d.events.map((e) => e.id === saved.id ? saved : e) }));
    } catch (e) { setPayError(e.message); }
    setPaying('');
  }

  if (!rows.length) return <div className="grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-14 text-center text-sm text-muted-foreground">
    <Wallet className="size-6" />
    <p className="m-0 max-w-sm">Todavía no tienes cobros. Al crear un show o cualquier evento del calendario, activa «Cobro» para anotar el monto y quién paga.</p>
    <Button onClick={create}><Plus />Nuevo cobro</Button>
  </div>;

  const oldest = due[0] && daysSince(due[0].event.end, today);
  return <div className="grid min-w-0 gap-5 pt-2">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <label className="flex items-center gap-2 text-sm text-muted-foreground">Año
        <select className={selectClass + ' w-auto'} value={selected} onChange={(e) => setYear(e.target.value)}>
          {years(rows, today.slice(0, 4)).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
      <Button onClick={create}><Plus />Nuevo cobro</Button>
    </div>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Por cobrar" value={moneyText(sumByCurrency(due, 'balance'))}>
        {due.length ? (due.length === 1 ? '1 evento' : due.length + ' eventos') + (oldest > 0 ? ' · el más antiguo, ' + ago(oldest) : '') : 'Nada pendiente'}
      </Stat>
      <Stat label={'Cobrado en ' + selected} value={moneyText(sumByCurrency(inYear, 'paid'))}>
        De {moneyText(sumByCurrency(inYear))} en {inYear.length === 1 ? '1 evento' : inYear.length + ' eventos'}
      </Stat>
      <Stat label={'Ganancia en ' + selected} value={moneyText(sumByCurrency(inYear, (r) => r.amount - r.expenses))}>
        {inYear.some((r) => r.expenses) ? 'Gastos ' + moneyText(sumByCurrency(inYear, 'expenses')) : 'Sin gastos anotados'}
      </Stat>
      <Stat label="Próximos" value={moneyText(sumByCurrency(upcoming, 'balance'))}>
        {upcoming.length ? (upcoming.length === 1 ? '1 fecha por venir' : upcoming.length + ' fechas por venir') : 'Sin fechas por venir'}
      </Stat>
    </div>

    <Card className="page-section">
      <CardHeader>
        <CardTitle>Por mes · {selected}</CardTitle>
        <CardDescription>Cada cobro cuenta en el mes del evento.{inYear.length > 0 && others.length > 0 && ' El gráfico muestra ' + currency + '; los montos en ' + others.join(' y ') + ' están en la tabla.'}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {inYear.length ? <>
          <MonthChart months={months} currency={currency} />
          <MonthTable months={months} />
        </> : <p className="m-0 text-sm text-muted-foreground">Sin cobros en {selected}.</p>}
      </CardContent>
    </Card>

    <Clients groups={groups} selected={client} pick={setClient} />

    <Card className="page-section">
      <CardHeader className="gap-3">
        <CardTitle>Eventos con cobro</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList aria-label="Filtrar por estado">
              {TABS.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}{id === 'due' && due.length > 0 && ' (' + due.length + ')'}</TabsTrigger>)}
            </TabsList>
          </Tabs>
          <div className="relative min-w-40 flex-1 sm:max-w-64">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="pl-8" placeholder="Buscar evento o quién paga" aria-label="Buscar cobros" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        {(tab !== 'due' || clientName) && <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {tab !== 'due' && <span>Eventos de {selected}.</span>}
          {clientName && <Button size="xs" variant="secondary" className="rounded-full" onClick={() => setClient('')}>{clientName}<X /></Button>}
        </div>}
      </CardHeader>
      <CardContent className="grid gap-2">
        <ErrorAlert>{payError}</ErrorAlert>
        {listed.length ? <ul className="divide-y">
          {listed.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
            <button className="group grid min-w-0 flex-1 basis-56 gap-0.5 text-left" onClick={() => go('calendario', { target: { id: r.id, day: r.day } })}>
              <span className="flex min-w-0 items-center gap-1 font-medium"><span className="truncate group-hover:underline">{r.client || r.title}</span><ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /></span>
              <span className="truncate text-xs text-muted-foreground">
                {r.client ? r.title + ' · ' : ''}{dayLabel(r.day, !r.day.startsWith(selected))}
                {r.status === 'due' && ' · ' + ago(daysSince(r.event.end, today))}
                {r.paidAt && ' · pagado el ' + dayLabel(r.paidAt)}
                {r.status !== 'paid' && r.paid > 0 && ' · abonado ' + formatMoney(r.paid, r.currency)}
              </span>
            </button>
            <StatusTag status={r.status} />
            <span className="grid w-28 text-right">
              <span className="font-semibold tabular-nums">{formatMoney(r.status === 'paid' ? r.amount : r.balance, r.currency)}</span>
              {r.status !== 'paid' && r.paid > 0 && <span className="text-xs text-muted-foreground tabular-nums">de {formatMoney(r.amount, r.currency)}</span>}
              {r.expenses > 0 && <span className="text-xs text-muted-foreground tabular-nums">gastos {formatMoney(r.expenses, r.currency)}</span>}
            </span>
            {r.status !== 'paid' ? <Button size="sm" variant="outline" className="w-36" disabled={Boolean(paying)} onClick={() => markPaid(r)}>
              <Check />{paying === r.id ? 'Guardando…' : r.paid > 0 ? 'Pagar saldo' : 'Marcar pagado'}
            </Button> : <span className="hidden w-36 sm:block" />}
          </li>)}
        </ul> : <p className="m-0 py-6 text-center text-sm text-muted-foreground">
          {needle ? 'Sin resultados para «' + query.trim() + '».' : tab === 'due' ? 'No tienes cobros pendientes.' : 'Sin cobros en esta vista.'}
        </p>}
      </CardContent>
    </Card>
  </div>;
}
