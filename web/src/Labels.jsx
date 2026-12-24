import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Disc3, Download, ExternalLink, Pencil, Plus, Search, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from '@/components/ui/empty';
import { demoPolicies } from '../../server/src/contactFields';
import { Options } from './ContactEditor';
import { usePreference } from './preferences';
import { cn } from '@/lib/utils';

const clean = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const date = (day) => new Date(day).toLocaleDateString('es-CL', { dateStyle: 'medium', timeZone: 'UTC' });
const policyOf = (label) => label.demoPolicy || demoPolicies[0];

function LabelCard({ label, edit, today }) {
  const policy = policyOf(label);
  const location = [label.city, label.country].filter(Boolean).join(', ');
  return <li className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 text-sm wrap-anywhere sm:p-5">
    <div className="flex items-start gap-3">
      <div className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-sidebar-accent text-sidebar-accent-foreground">
        <Disc3 aria-hidden />
        {label.photo && <img className="absolute size-full object-cover" src={label.photo} alt="" referrerPolicy="no-referrer" onError={(e) => { e.target.hidden = true; }} />}
      </div>
      <div className="min-w-0 flex-1">
        <button onClick={edit} className="text-left text-base font-semibold tracking-tight hover:underline">
          {label.favorite && <Star aria-label="Favorito" className="mr-1 inline size-4 fill-primary text-primary" />}{label.name}
        </button>
        <p className="text-muted-foreground">{[label.genre, location].filter(Boolean).join(' · ')}</p>
      </div>
      <Button size="icon-sm" variant="ghost" onClick={edit} aria-label={'Editar ' + label.name}><Pencil /></Button>
    </div>
    <div className="flex flex-wrap gap-2">
      <Badge variant="secondary" className={policy === demoPolicies[1] ? 'bg-sidebar-accent text-sidebar-accent-foreground' : ''}>{policy}</Badge>
      <Badge variant="outline">{label.stage}</Badge>
    </div>
    {label.requirements && <p className="line-clamp-3 whitespace-pre-line text-muted-foreground">{label.requirements}</p>}
    <div className="grid gap-1 empty:hidden">
      {label.arContact && <p><span className="text-muted-foreground">A&amp;R · </span>{label.arContact}</p>}
      {label.email && <a className="w-fit text-primary hover:underline" href={'mailto:' + encodeURIComponent(label.email)}>{label.email}</a>}
      {label.phone && <p>{label.phone}</p>}
      {label.followUp && <button onClick={edit} className={cn('mt-1 flex w-fit items-center gap-2 text-left text-xs hover:underline', label.followUp <= today && 'font-medium text-primary')}>
        <CalendarClock className="size-4" />Seguimiento · {label.followUp === today ? 'Hoy' : date(label.followUp)}
      </button>}
    </div>
    <div className="mt-auto flex flex-wrap items-center gap-2 border-t pt-3">
      {label.demoUrl && <Button asChild variant="outline" size="sm"><a href={label.demoUrl} target="_blank" rel="noreferrer">Portal de demos <ExternalLink /></a></Button>}
      {label.link && <Button asChild variant="ghost" size="sm"><a href={label.link} target="_blank" rel="noreferrer">Web <ExternalLink /></a></Button>}
      {label.instagram && <Button asChild variant="ghost" size="sm"><a href={'https://www.instagram.com/' + label.instagram + '/'} target="_blank" rel="noreferrer">Instagram <ExternalLink /></a></Button>}
      {!label.demoUrl && !label.link && !label.instagram && <Button variant="outline" size="sm" onClick={edit}>Completar ficha</Button>}
    </div>
  </li>;
}

export default function Labels({ labels, today, edit, download }) {
  const [query, setQuery] = useState('');
  const [policy, setPolicy] = usePreference('labels.policy', 'all');
  const [favorites, setFavorites] = usePreference('labels.favorites', false);
  const [pending, setPending] = usePreference('labels.pending', false);
  const previousCount = useRef(labels.length);
  const due = (c) => c.followUp && c.followUp <= today;
  const terms = clean(query.trim()).replace(/^@/, '').split(/\s+/);
  const visible = labels.filter((c) => {
    if ((favorites && !c.favorite) || (pending && !due(c)) || (policy !== 'all' && policy !== policyOf(c))) return false;
    const text = clean([c.name, c.company, c.genre, c.arContact, c.email, c.country, c.city, c.instagram, c.tags, c.requirements, c.notes, c.stage].join(' '));
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name, 'es'));
  function clear() {
    setQuery(''); setFavorites(false); setPending(false); setPolicy('all');
  }
  useEffect(() => {
    if (labels.length > previousCount.current) clear();
    previousCount.current = labels.length;
  }, [labels.length]);
  const add = <Button onClick={() => edit({ role: 'Sello' })}><Plus />Nuevo sello</Button>;
  if (!labels.length) return <Empty className="my-4 border">
    <EmptyHeader>
      <EmptyMedia variant="icon"><Disc3 /></EmptyMedia>
      <EmptyTitle>Tu directorio de sellos</EmptyTitle>
      <EmptyDescription>Guarda contactos de A&amp;R, géneros y requisitos para enviar música. Aquí también aparecen los contactos con el rol Sello de Networking.</EmptyDescription>
    </EmptyHeader>
    {add}
  </Empty>;
  return <div className="grid min-w-0 gap-5 pt-2">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-semibold">{labels.length} {labels.length === 1 ? 'sello' : 'sellos'}</h2>
        <span className="text-sm text-muted-foreground">Con recepción abierta · {labels.filter((c) => policyOf(c) === demoPolicies[1]).length}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!visible.length} onClick={() => download(visible)}><Download />Exportar CSV</Button>
        {add}
      </div>
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 basis-72">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input type="search" className="pl-9" placeholder="Sello, género, país, A&R…" aria-label="Buscar sellos" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <Options label="Filtrar recepción de demos" options={demoPolicies} all="Todas las políticas" value={policy} onChange={setPolicy} />
      <Button variant={favorites ? 'secondary' : 'ghost'} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Star />Favoritos</Button>
      <Button variant={pending ? 'secondary' : 'ghost'} aria-pressed={pending} onClick={() => setPending(!pending)}><CalendarClock />Pendientes ({labels.filter(due).length})</Button>
    </div>
    {(query || favorites || pending || policy !== 'all') && <div className="flex items-center gap-3 text-sm text-muted-foreground">
      {visible.length} de {labels.length}<Button variant="link" size="sm" onClick={clear}>Limpiar filtros</Button>
    </div>}
    {visible.length ? <ul className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-4">
      {visible.map((c) => <LabelCard key={c.id} label={c} today={today} edit={() => edit(c)} />)}
    </ul> : <Empty className="border"><EmptyTitle>Sin sellos con estos filtros</EmptyTitle><Button variant="outline" onClick={clear}>Mostrar todos</Button></Empty>}
  </div>;
}
