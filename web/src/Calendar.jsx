import { usePreference } from './preferences';
import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, Check, ChevronLeft, ChevronRight, List, Plus, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorAlert, Loading } from '@/components/notice';
import { cn } from '@/lib/utils';
import { api } from './api.js';
import { categories, releaseEvents, calendarItems, localTime, monthDays, onDay, shiftDay, weekDays, shiftMonth, daysSince, feeStatus, feeTotals, formatMoney, pendingFees } from './calendarData.js';
import CalendarSync from './CalendarSync';
import CalendarEditor from './CalendarEditor.jsx';

function format(day, options = { weekday: 'long', day: 'numeric', month: 'long' }) {
  return new Date(day).toLocaleDateString('es-CL', { timeZone: 'UTC', ...options });
}

function interval(event) {
  const { start, end, allDay, category } = event;
  if (category === 'post') return start.slice(11);
  const short = (date) => format(date.slice(0, 10), { day: 'numeric', month: 'short' }) + (allDay ? '' : ' ' + date.slice(11));
  if (start.slice(0, 10) !== end.slice(0, 10)) return short(start) + ' – ' + short(end);
  return allDay ? 'Todo el día' : start.slice(11) + ' – ' + end.slice(11);
}

function Dot({ category }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', categories[category].color)} />;
}

function FeeTag({ event, local }) {
  const status = feeStatus(event, local);
  if (!status) return null;
  const amount = formatMoney(event.fee.amount, event.fee.currency);
  return <span className={cn('flex items-center gap-1 text-xs font-medium', status === 'paid' ? 'text-emerald-600 dark:text-emerald-400' : status === 'due' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}>
    {status === 'paid' ? <Check aria-hidden className="size-3" /> : <Wallet aria-hidden className="size-3" />}
    {{ paid: 'Pagado', due: 'Por cobrar', upcoming: 'Cobro' }[status]} · {amount}{event.fee.client && <span className="truncate font-normal text-muted-foreground"> · {event.fee.client}</span>}
  </span>;
}

function ago(days) {
  return days <= 0 ? 'Terminó hoy' : days === 1 ? 'Hace 1 día' : 'Hace ' + days + ' días';
}

function PendingFees({ due, today, open, markPaid, paying }) {
  const [all, setAll] = useState(false);
  if (!due.length) return null;
  const shown = all ? due : due.slice(0, 3);
  return <section aria-label="Cobros pendientes" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 sm:px-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex flex-wrap items-center gap-x-2 text-sm">
        <Wallet aria-hidden className="size-4 text-amber-600 dark:text-amber-400" />
        <span className="font-semibold">Por cobrar</span>
        <span className="text-muted-foreground">{due.length === 1 ? '1 evento' : due.length + ' eventos'} · {feeTotals(due)}</span>
      </h3>
      {due.length > 3 && <Button size="xs" variant="ghost" onClick={() => setAll(!all)}>{all ? 'Ver menos' : 'Ver los ' + due.length}</Button>}
    </div>
    <ul className="mt-1 divide-y divide-amber-500/20">
      {shown.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-sm">
        <button className="grid min-w-0 flex-1 basis-48 gap-0.5 text-left hover:underline" onClick={() => open(e)}>
          <span className="truncate font-medium">{e.fee.client || e.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {e.fee.client ? e.title + ' · ' : ''}{format(e.start.slice(0, 10), { day: 'numeric', month: 'short' })} · {ago(daysSince(e.end, today))}
          </span>
        </button>
        <span className="font-semibold tabular-nums">{formatMoney(e.fee.amount, e.fee.currency)}</span>
        <Button size="sm" variant="outline" disabled={Boolean(paying)} onClick={() => markPaid(e)}>
          <Check />{paying === e.id ? 'Guardando…' : 'Marcar pagado'}
        </Button>
      </li>)}
    </ul>
  </section>;
}

function Entries({ items, open, local }) {
  return <div className="divide-y">
    {items.map((event) => (
      <button key={event.id + event.start} className="flex w-full items-start gap-2.5 rounded-md p-3 text-left text-sm hover:bg-muted" onClick={() => open(event)}>
        <span className="flex h-4 items-center"><Dot category={event.category} /></span>
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="text-xs text-muted-foreground">{categories[event.category].label} · {interval(event)}</span>
          <span className="line-clamp-2 font-medium wrap-anywhere">{event.title}</span>
          {event.location && <span className="truncate text-xs text-muted-foreground">{event.location}</span>}
          <FeeTag event={event} local={local} />
        </span>
        {event.category === 'post' || event.contactId || event.releaseId ? <ArrowUpRight className="size-4" /> : <ChevronRight className="size-4 text-muted-foreground" />}
      </button>
    ))}
  </div>;
}

export default function Calendar({ go, target }) {
  const [data, setData] = useState(null);
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  const [postError, setPostError] = useState('');
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = usePreference('calendar.type', '');
  const [view, setView] = usePreference('calendar.view', 0);
  const [moveError, setMoveError] = useState('');
  const weekly = view === 1;
  const navigate = (n) => setSelected(weekly ? shiftDay(selected, n * 7) : shiftMonth(selected, n));
  const [editing, setEditing] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [paying, setPaying] = useState('');
  const [feeError, setFeeError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    api.calendar().then((result) => {
      if (active) {
        const event = result.events.find((e) => e.id === target?.id);
        const start = target?.day || localTime(Date.now(), result.timeZone).slice(0, 10);
        if (target?.create) setEditing({ start, end: start, allDay: true, category: 'release' });
        else if (event) setEditing(calendarItems([event], [], result.timeZone)[0]);
        setSelected((day) => day || start);
        setData(result);
      }
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await api.publishList();
        if (active) {
          setPosts(result.scheduled);
          setPostError('');
        }
      } catch (e) {
        if (active) setPostError('No se pudieron actualizar las publicaciones. ' + e.message);
      }
    }
    load();
    const timer = setInterval(load, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [refresh]);

  if (error) return <div className="grid justify-items-start gap-2"><ErrorAlert>{error}</ErrorAlert><Button onClick={() => setRefresh(refresh + 1)}>Reintentar</Button></div>;
  if (!data) return <Loading>Cargando calendario…</Loading>;

  const local = localTime(Date.now(), data.timeZone);
  const today = local.slice(0, 10);
  const due = pendingFees(calendarItems(data.events, [], data.timeZone), local);
  const month = selected.slice(0, 7);
  const range = weekly ? weekDays(selected) : monthDays(selected);
  const launches = releaseEvents(data.releases);
  const items = calendarItems([...data.events, ...launches, ...(data.followUps || [])], posts, data.timeZone, range[0], range.at(-1));
  const visible = filter ? items.filter((e) => e.category === filter) : items;
  const days = range.map((day) => ({ day, events: visible.filter((e) => onDay(e, day)) }));
  const daily = days.find((d) => d.day === selected).events;
  const groups = days.filter((d) => d.day.startsWith(month)).map(({ day, events }) => ({
    day, events: events.filter((e) => day.endsWith('-01') || e.start.startsWith(day)),
  })).filter((group) => group.events.length);

  function create(day) {
    setEditing({ start: day, end: day, category: filter && !['post', 'followUp'].includes(filter) ? filter : 'release', allDay: true });
  }
  function open(event) {
    if (event.releaseId) return go('lanzamientos', { target: { id: event.releaseId } });
    if (event.contactId) {
      go(event.isLabel ? 'sellos' : 'networking', { target: { id: event.contactId } });
      return;
    }
    if (event.category === 'post') go('programadas');
    else setEditing(event.series || event);
  }
  async function drop(ev, day) {
    ev.preventDefault();
    const item = items.find((e) => e.id === ev.dataTransfer.getData('application/x-flash-event'));
    if (!item || item.category === 'post' || item.releaseId || item.contactId || item.series) return;
    const delta = (Date.parse(day) - Date.parse(item.start.slice(0, 10))) / 86400000;
    if (!delta) return;
    setMoveError('');
    try {
      const saved = await api.saveEvent({ ...item, start: shiftDay(item.start, delta), end: shiftDay(item.end, delta) });
      setData((d) => ({ ...d, events: d.events.map((e) => e.id === saved.id ? saved : e) }));
      setSelected(day);
    } catch (e) { setMoveError(e.message); }
  }
  async function markPaid(item) {
    setPaying(item.id);
    setFeeError('');
    try {
      const saved = await api.saveEvent({ ...item, fee: { ...item.fee, paidAt: today } });
      setData((d) => ({ ...d, events: d.events.map((e) => e.id === saved.id ? saved : e) }));
    } catch (e) { setFeeError(e.message); }
    setPaying('');
  }
  function changed(saved) {
    const events = data.events.filter((event) => event.id !== editing.id);
    if (saved) {
      events.push(saved);
      setSelected(saved.allDay ? saved.start : localTime(saved.start, data.timeZone).slice(0, 10));
      if (filter !== saved.category) setFilter('');
    }
    setData({ ...data, events });
    setEditing(null);
  }

  return <div className="grid min-w-0 gap-5 pt-2">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" className="mr-1" onClick={() => setSelected(today)}>Hoy</Button>
        <Button size="icon-sm" variant="ghost" aria-label={(weekly ? 'Semana ' : 'Mes ') + 'anterior'} onClick={() => navigate(-1)}><ChevronLeft /></Button>
        <Button size="icon-sm" variant="ghost" aria-label={(weekly ? 'Semana ' : 'Mes ') + 'siguiente'} onClick={() => navigate(1)}><ChevronRight /></Button>
        <h2 aria-live="polite" className="ml-1 font-semibold first-letter:uppercase sm:text-lg">{format(selected, { month: 'long', year: 'numeric' })}</h2>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-muted p-1">
          {['Mes', 'Semana', 'Agenda'].map((label, i) => <Button key={label} size="sm" variant={view === i ? 'outline' : 'ghost'}
            className="h-7 px-2" aria-pressed={view === i} onClick={() => setView(i)}>
            {i === 2 ? <List /> : <CalendarDays />}{label}
          </Button>)}
        </div>
        <CalendarSync />
        <Button onClick={() => create(selected)}><Plus />Nuevo evento</Button>
      </div>
    </div>
    <PendingFees due={due} today={today} open={open} markPaid={markPaid} paying={paying} />
    <ErrorAlert>{feeError}</ErrorAlert>
    <div className="sm:hidden">
      <Select value={filter || 'all'} onValueChange={(value) => setFilter(value === 'all' ? '' : value)}>
        <SelectTrigger size="sm" aria-label="Filtrar por tipo"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos los tipos</SelectItem>
          {Object.entries(categories).map(([id, cat]) => <SelectItem key={id} value={id}><Dot category={id} />{cat.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    <div className="hidden flex-wrap gap-1 sm:flex" role="group" aria-label="Filtrar por tipo">
      {Object.entries({ '': { label: 'Todos' }, ...categories }).map(([id, cat]) => (
        <Button key={id} size="xs" className="rounded-full px-2.5" variant={filter === id ? 'secondary' : 'ghost'} aria-pressed={filter === id}
          onClick={() => setFilter(filter === id ? '' : id)}>{id && <Dot category={id} />}{cat.label}</Button>
      ))}
    </div>
    <ErrorAlert>{postError}</ErrorAlert>
    {data.followUps === null && <ErrorAlert>No se pudieron cargar los seguimientos de Networking.</ErrorAlert>}
    <ErrorAlert>{moveError}</ErrorAlert>
    {view === 2 ? <div className="grid gap-5">
      {!groups.length && <div className="grid justify-items-center gap-3 rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">
        <CalendarDays className="size-6" />No hay eventos este mes{filter ? ' con este filtro' : ''}.
        <Button variant="outline" onClick={() => filter ? setFilter('') : create(selected)}>{filter ? 'Quitar filtro' : 'Agregar evento'}</Button>
      </div>}
      {groups.map(({ day, events }) => <section key={day}>
        <h3 className="rounded-md bg-muted px-3 py-2 text-sm font-medium first-letter:uppercase">{format(day)}</h3>
        <Entries items={events} open={open} local={local} />
      </section>)}
    </div> : <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_clamp(17rem,22%,26rem)] 2xl:gap-7">
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border bg-border xl:min-h-[min(68rem,calc(100svh-17rem))] xl:auto-rows-[minmax(max-content,1fr)] xl:grid-rows-[auto]">
        {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((name) => (
          <div key={name} className="bg-muted py-2 text-center text-xs font-medium text-muted-foreground">{name}</div>
        ))}
        {days.map(({ day, events }) => (
          <button key={day} onDragOver={(ev) => ev.preventDefault()} onDrop={(ev) => drop(ev, day)} aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
            aria-label={format(day) + ', ' + events.length + ' eventos'} onClick={() => setSelected(day)}
            className={cn('flex min-h-14 min-w-0 flex-col items-center gap-1 bg-card p-1 text-sm hover:bg-accent focus-visible:z-10 lg:min-h-24 lg:items-start lg:p-2 2xl:p-3',
              !day.startsWith(month) && 'bg-muted text-muted-foreground', day === selected && 'bg-sidebar-accent ring-2 ring-primary ring-inset')}>
            <span className={cn('grid size-7 place-items-center rounded-full tabular-nums', day === today && 'bg-primary font-semibold text-primary-foreground')}>{Number(day.slice(-2))}</span>
            <span className="flex gap-0.5 lg:hidden">{events.slice(0, 3).map((e) => <Dot key={e.id + e.start} category={e.category} />)}</span>
            {events.slice(0, 4).map((e, index) => <span key={e.id + e.start} draggable={!e.series && !e.releaseId && !e.contactId && e.category !== 'post'}
              onDragStart={(ev) => ev.dataTransfer.setData('application/x-flash-event', e.id)}
              title={e.title} onClick={(ev) => { ev.stopPropagation(); open(e); }}
              className={cn('hidden w-full items-center gap-1 text-xs 2xl:gap-1.5 2xl:text-sm', index < 2 ? 'lg:flex' : 'calendar-extra')}>
              <Dot category={e.category} /><span className="truncate">{e.series && '↻ '}{e.title}</span>
              {feeStatus(e, local) === 'due' && <Wallet aria-label="Por cobrar" className="size-3 shrink-0 text-amber-500" />}
            </span>)}
            {events.length > 2 && <span className="calendar-more hidden text-xs text-muted-foreground lg:block">+{events.length - 2} más</span>}
            {events.length > 4 && <span className="calendar-extra hidden text-xs text-muted-foreground">+{events.length - 4} más</span>}
          </button>
        ))}
      </div>
      <section className="min-w-0 rounded-xl border bg-card p-2 2xl:p-4" aria-live="polite">
        <div className="flex items-center justify-between gap-2 px-2 py-2">
          <h3 className="text-sm font-semibold first-letter:uppercase">{format(selected)}</h3>
          <Button size="icon-sm" variant="ghost" aria-label="Agregar evento este día" onClick={() => create(selected)}><Plus /></Button>
        </div>
        {daily.length ? <Entries items={daily} open={open} local={local} /> : <div className="grid justify-items-center gap-2 py-7 text-center text-sm text-muted-foreground">
          <CalendarDays className="size-6" />
          {filter ? 'Sin eventos de este tipo' : 'Sin eventos este día'}
          <Button variant="link" size="sm" onClick={() => create(selected)}>Agregar evento</Button>
        </div>}
      </section>
    </div>}
    <p className="text-xs text-muted-foreground">Zona horaria · {data.timeZone}{view !== 2 && <span className="hidden md:inline"> · Arrastra una cita individual a otro día para moverla.</span>}</p>
    {editing && <CalendarEditor event={editing} categories={categories} zone={data.timeZone} onClose={() => setEditing(null)} onChange={changed} />}
  </div>;
}
