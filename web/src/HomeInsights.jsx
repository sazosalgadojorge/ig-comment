import { useEffect, useState } from 'react';
import { ArrowUpRight, Eye, Radio, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { api } from './api';
import { weekStrip, measureHint, reachBreakdown, fmtNum } from './homeData';
import { InsightsSkeleton } from './HomeSkeletons';
import { usePreference } from './preferences';

const icons = { follows: UserPlus, reach: Radio, profileViews: Eye };
const shortDate = (date) => new Date(date).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Trend({ series }) {
  const [selected, select] = useState('follows');
  const [hover, setHover] = useState(null);
  const { points, name, id } = series.find((s) => s.id === selected) || series[0];
  const peak = Math.max(...points.map((p) => p.value), 1);
  const dense = points.length > 8;
  const showValues = !dense && peak < 1000;
  const current = points[hover];
  return <div className="min-w-0 flex-1">
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
      {series.length === 1 ? <h3 className="text-sm font-medium">{name} por día</h3> :
        <div className="inline-flex gap-0.5 rounded-lg bg-muted p-1" role="group" aria-label="Métrica diaria">
          {series.map((s) => <button key={s.id} onClick={() => { select(s.id); setHover(null); }} aria-pressed={s.id === id}
            className={cn('rounded-md px-2.5 py-1 text-xs font-medium', s.id === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{s.name}</button>)}
        </div>}
      <span className="text-xs text-muted-foreground tabular-nums">{current ? shortDate(current.date) + ' · ' + fmtNum(current.value) : shortDate(points[0].date) + ' – ' + shortDate(points.at(-1).date)}</span>
    </div>
    <div role="group" aria-label={name + ' por día'} className="relative mt-4 flex h-36 items-stretch 2xl:h-44">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-6 bottom-6 flex flex-col justify-between">
        {[0,1,2,3].map((i) => <div key={i} className="border-t border-dashed last:border-solid" />)}
      </div>
      {points.map(({ date, value }, i) => {
        const label = shortDate(date) + ' · ' + fmtNum(value);
        return <button key={date} className="group relative flex min-w-0 flex-1 flex-col items-center justify-end pb-6" aria-label={label}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(i)}>
          <span style={{ height: 'calc((100% - 1.5rem) * ' + value / peak + ')' }}
            className={cn('relative w-[58%] max-w-12 rounded-t-md bg-primary/80 group-hover:bg-primary group-focus-visible:bg-primary', value === 0 && 'bg-transparent')}>
            {showValues && <span className="absolute bottom-full left-1/2 -translate-x-1/2 pb-1.5 text-xs font-medium tabular-nums">{fmtNum(value)}</span>}
          </span>
          {(!dense || i % Math.ceil(points.length / 6) === 0) && <span className="absolute bottom-0 text-xs text-muted-foreground tabular-nums">{Number(date.slice(-2))}</span>}
        </button>;
      })}
    </div>
  </div>;
}

function Audience({ reach, breakdown }) {
  const colors = ['var(--color-primary)', 'var(--color-teal-500)', 'var(--color-muted-foreground)'];
  let offset = 0;
  return <div className="audience min-w-0">
    <h3 className="text-sm font-medium">Cuentas alcanzadas</h3>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div className="relative grid size-28 shrink-0 place-items-center 2xl:size-36">
        <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
          {breakdown.segments.map((s, i) => {
            const ratio = s.value / reach.total * 100;
            const start = offset;
            offset += ratio;
            return <circle key={s.label} cx="50" cy="50" r="44" fill="none" pathLength="100" stroke={colors[i]} strokeWidth="9"
              strokeDasharray={Math.max(0, ratio - (ratio < 100 ? Math.min(0.6, ratio / 3) : 0)) + ' 100'} strokeDashoffset={-start} />;
          })}
        </svg>
        <div className="text-center"><strong className="block text-xl tracking-tight 2xl:text-2xl">{breakdown.percent}%</strong><span className="text-[10px] text-muted-foreground 2xl:text-xs">No seguidores</span></div>
      </div>
      <dl className="grid flex-1 gap-3">
        {breakdown.segments.map((s, i) => <div key={s.label} className="flex flex-wrap justify-between gap-x-3">
          <dt className="flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground 2xl:text-sm"><span style={{ backgroundColor: colors[i] }} className="size-2 rounded-full" />{s.label}</dt>
          <dd className="font-medium tabular-nums">{fmtNum(s.value)}</dd>
        </div>)}
      </dl>
    </div>
  </div>;
}

export default function HomeInsights({ go }) {
  const [period, setPeriod] = usePreference('home.days', '7');
  const [insights, setInsights] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setInsights(null);
    setError('');
    api.accountInsights(Number(period)).then((data) => { if (active) setInsights(data); }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [period]);
  const series = [
    { id: 'follows', name: 'Seguidores nuevos', points: insights?.followerCount },
    { id: 'reach', name: 'Alcance', points: insights?.dailyReach },
  ].map((s) => ({ ...s, points: (s.points || []).filter((p) => Number.isFinite(p.value)) })).filter((s) => s.points.length);
  const breakdown = reachBreakdown(insights?.reach);
  const hint = !breakdown && measureHint(insights);
  return <section className="home-panel insights" aria-busy={!insights && !error} aria-labelledby="ig-performance">
    <div className="home-heading">
      <h2 id="ig-performance">Instagram</h2>
      <div className="flex items-center gap-1 sm:gap-3">
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger size="sm" aria-label="Período de Instagram" className="px-2 text-xs sm:text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>{[7, 14, 28].map((n) => <SelectItem value={String(n)} key={n}>Últimos {n} días</SelectItem>)}</SelectContent>
        </Select>
        <Button size="sm" variant="ghost" aria-label="Ver métricas" className="px-1! text-muted-foreground" onClick={() => go('cuenta')}><span className="hidden sm:inline">Ver métricas</span><ArrowUpRight /></Button>
      </div>
    </div>
    {!insights && !error ? <InsightsSkeleton /> : error || insights?.missingPermission ? <p className="text-sm text-muted-foreground">{error || 'Falta el permiso de métricas. Revisa la conexión en Tu cuenta.'}</p> : <>
      <dl className="grid grid-cols-3 divide-x border-b pb-5 2xl:pb-7">
        {weekStrip(insights).map((s) => {
          const Icon = icons[s.key];
          return <div key={s.key} title={s.error || undefined} className="flex min-w-0 flex-col justify-between gap-2 px-2 first:pl-0 last:pr-0 sm:px-5 2xl:px-8">
            <dt className="flex items-center gap-2 text-xs text-muted-foreground sm:text-sm"><Icon className="hidden size-4 shrink-0 sm:block" />{s.label}</dt>
            <dd className="text-xl font-semibold tracking-tight tabular-nums sm:text-3xl 2xl:text-4xl">{s.text}</dd>
          </div>;
        })}
      </dl>
      {(!!series.length || breakdown) && <div className="insight-charts">
        {!!series.length && <Trend key={period} series={series} />}
        {breakdown && <Audience reach={insights.reach} breakdown={breakdown} />}
      </div>}
      {hint && <p className="text-sm text-muted-foreground" title={hint.detail}><strong className="text-foreground">{hint.big}</strong> {hint.label}.</p>}
    </>}
  </section>;
}
