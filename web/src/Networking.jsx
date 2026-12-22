import { useEffect, useState } from 'react';
import { CalendarClock, ContactRound, Download, ExternalLink, Pencil, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { ErrorAlert, Loading } from '@/components/notice';
import { cn } from '@/lib/utils';
import { csvCell, downloadCsv } from './lib/csv.js';
import { roles, stages } from '../../server/src/contactFields.js';
import { api } from './api.js';
import { localTime } from './calendarData.js';
import ContactEditor, { Options } from './ContactEditor.jsx';

const clean = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const date = (day) => new Date(day).toLocaleDateString('es-CL', { dateStyle: 'medium', timeZone: 'UTC' });
const due = (person, today) => person.followUp && person.followUp <= today;

function exportContacts(contacts) {
  const columns = {
    name: 'Nombre', role: 'Rol', genre: 'Géneros', company: 'Sello o empresa', city: 'Ciudad', country: 'País',
    instagram: 'Instagram', email: 'Correo', phone: 'Teléfono', link: 'Enlace', stage: 'Estado',
    lastContact: 'Último contacto', followUp: 'Próximo seguimiento', notes: 'Notas',
  };
  const lines = contacts.map((contact) => Object.keys(columns).map((key) => csvCell(contact[key])).join(','));
  downloadCsv('\uFEFF' + [Object.values(columns).join(','), ...lines].join('\r\n') + '\r\n', 'networking');
}

const layout = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_10rem_10rem_2rem]';
function ContactRow({ person, today, edit }) {
  const location = [person.city, person.country].filter(Boolean).join(', ');
  return (
    <li className={cn(layout, 'py-4 text-sm hover:bg-muted/40')}>
      <button className="flex min-w-0 items-center gap-3 text-left" onClick={edit}>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sidebar-accent font-semibold text-sidebar-accent-foreground">
          {person.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()}
        </span>
        <span className="grid min-w-0 gap-1">
          <span className="truncate font-semibold hover:underline">{person.name}</span>
          <span className="truncate text-xs text-muted-foreground">{[person.role, person.company].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
      <div className="col-span-full grid min-w-0 gap-1 empty:hidden xl:col-auto xl:empty:block">
        {person.genre && <span className="truncate">{person.genre}</span>}
        {location && <span className="truncate text-xs text-muted-foreground">{location}</span>}
      </div>
      <div className="col-span-full grid min-w-0 justify-items-start gap-1 empty:hidden xl:col-auto xl:empty:block">
        {person.instagram && <a className="max-w-full truncate hover:underline" href={'https://www.instagram.com/' + person.instagram + '/'} target="_blank" rel="noreferrer">@{person.instagram}</a>}
        {person.email && <a className="max-w-full truncate text-muted-foreground hover:underline" href={'mailto:' + encodeURIComponent(person.email)}>{person.email}</a>}
        {person.phone && <span className="max-w-full truncate">{person.phone}</span>}
        {person.link && <a className="flex items-center gap-1 text-xs text-primary hover:underline" href={person.link} target="_blank" rel="noreferrer">Ver enlace <ExternalLink className="size-3" /></a>}
      </div>
      <div className="grid justify-items-start gap-1">
        <Badge variant="secondary">{person.stage}</Badge>
        {person.lastContact && <span className="text-xs text-muted-foreground">Último · {date(person.lastContact)}</span>}
      </div>
      <div className="max-xl:col-span-full">
        {person.followUp ? <button className={cn('flex items-center gap-2 hover:underline', due(person, today) && 'font-medium text-primary')} onClick={edit}>
          <CalendarClock className="size-4" />
          {person.followUp === today ? 'Hoy' : date(person.followUp)}
        </button> : <span className="hidden text-muted-foreground xl:block">—</span>}
      </div>
      <Button size="icon-sm" variant="ghost" className="max-xl:col-start-2 max-xl:row-start-1" aria-label={'Editar ' + person.name} onClick={edit}><Pencil /></Button>
    </li>
  );
}

export default function Networking() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [stage, setStage] = useState('all');
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    api.contacts().then((result) => {
      if (!active) return;
      setData(result);
      const id = window.location.hash.split('/')[2];
      if (id) {
        const contact = result.contacts.find((c) => c.id === id);
        if (contact) setEditing(contact);
        else setError('Este contacto ya no existe.');
        window.history.replaceState(null, '', '#/networking');
      }
    }).catch((e) => {
      if (active) setError(e.message === 'Ruta no encontrada' ? 'El servidor aún no tiene la actualización de Networking.' : e.message);
    });
    return () => { active = false; };
  }, [refresh]);

  if (!data && !error) return <Loading>Cargando contactos…</Loading>;
  if (!data) return <div className="grid justify-items-start gap-3"><ErrorAlert>{error}</ErrorAlert>
    <Button onClick={() => setRefresh(refresh + 1)}>Reintentar</Button></div>;

  const today = localTime(Date.now(), data.timeZone).slice(0, 10);
  const contacts = data.contacts;
  const count = contacts.filter((c) => due(c, today)).length;
  const terms = clean(query.trim()).replace(/^@/, '').split(/\s+/);
  const shown = contacts.filter((c) => {
    if ((role !== 'all' && c.role !== role) || (stage !== 'all' && c.stage !== stage) || (pending && !due(c, today))) return false;
    const text = clean([c.name, c.role, c.genre, c.company, c.city, c.country, c.instagram, c.email, c.phone, c.notes].join(' '));
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => (a.followUp || '9999').localeCompare(b.followUp || '9999') || a.name.localeCompare(b.name, 'es'));

  function clear() {
    setQuery('');
    setRole('all');
    setStage('all');
    setPending(false);
  }
  function changed(saved) {
    const next = contacts.filter((c) => c.id !== editing.id);
    if (saved) {
      next.push(saved);
      clear();
    }
    setData({ ...data, contacts: next });
    setEditing(null);
    setError('');
  }

  const add = <Button onClick={() => setEditing({})}><Plus />Nuevo contacto</Button>;
  return (
    <div className="grid min-w-0 gap-5 pt-2">
      <ErrorAlert>{error}</ErrorAlert>
      {!contacts.length ? (
        <Empty className="border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><ContactRound /></EmptyMedia>
            <EmptyTitle>Tu red de contactos</EmptyTitle>
            <EmptyDescription>Guarda productores, DJs y sellos. Anota qué hablaron y cuándo quieres retomar la conversación.</EmptyDescription>
          </EmptyHeader>
          {add}
        </Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-semibold">{contacts.length} {contacts.length === 1 ? 'contacto' : 'contactos'}</h2>
              <Button variant={pending ? 'secondary' : 'ghost'} size="sm" aria-pressed={pending} onClick={() => setPending(!pending)}>
                <CalendarClock />Pendientes hasta hoy ({count})
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => exportContacts(shown)} disabled={!shown.length}><Download />Exportar CSV</Button>
              {add}
            </div>
          </div>
          <div className="flex max-w-5xl flex-wrap gap-2">
            <div className="relative min-w-0 flex-1 basis-72">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input type="search" className="pl-9" aria-label="Buscar contactos" placeholder="Buscar nombre, género, ciudad, notas…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Options label="Filtrar por rol" options={roles} value={role} all="Todos los roles" onChange={setRole} />
            <Options label="Filtrar por estado" options={stages} value={stage} all="Todos los estados" onChange={setStage} />
          </div>
          {(pending || query || role !== 'all' || stage !== 'all') && <div className="flex items-center gap-3 text-sm text-muted-foreground">
            {shown.length} de {contacts.length}<Button variant="link" size="sm" onClick={clear}>Limpiar filtros</Button>
          </div>}
          <div className="min-w-0">
            <div className={cn(layout, 'hidden rounded-lg bg-muted py-3 text-xs font-medium text-muted-foreground xl:grid')}>
              <span>Nombre y rol</span><span>Géneros y ubicación</span><span>Contacto</span><span>Estado</span><span>Seguimiento</span>
            </div>
            <ul className="divide-y">{shown.map((person) => <ContactRow key={person.id} person={person} today={today} edit={() => setEditing(person)} />)}</ul>
            {!shown.length && <p className="py-10 text-center text-sm text-muted-foreground">No hay contactos con estos filtros.</p>}
          </div>
        </>
      )}
      {editing && <ContactEditor contact={editing} onClose={() => setEditing(null)} onChange={changed} />}
    </div>
  );
}
