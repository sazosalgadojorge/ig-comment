import { usePreference } from './preferences';
import { Views, selectClass, useColumns } from './Views';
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
import Labels from './Labels.jsx';

const clean = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const date = (day) => new Date(day).toLocaleDateString('es-CL', { dateStyle: 'medium', timeZone: 'UTC' });
const due = (person, today) => person.followUp && person.followUp <= today;

function exportContacts(contacts, labels = false) {
  const columns = {
    name: 'Nombre', role: 'Rol', genre: 'Géneros', company: 'Sello o empresa', city: 'Ciudad', country: 'País',
    instagram: 'Instagram', email: 'Correo', phone: 'Teléfono', link: 'Enlace', stage: 'Estado',
    lastContact: 'Último contacto', followUp: 'Próximo seguimiento', tags: 'Etiquetas', notes: 'Notas',
    ...(labels || contacts.some((c) => c.role === 'Sello') ? {
      arContact: 'Contacto de A&R', demoPolicy: 'Recepción de demos', demoUrl: 'Enlace para demos', requirements: 'Requisitos',
    } : {}),
  };
  const lines = contacts.map((contact) => Object.keys(columns).map((key) => csvCell(contact[key])).join(','));
  downloadCsv('\uFEFF' + [Object.values(columns).join(','), ...lines].join('\r\n') + '\r\n', labels ? 'sellos' : 'networking');
}

const layout = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 xl:grid-cols-[var(--contact-columns)]';
const fields = [null, 'Géneros y ubicación', 'Contacto', 'Estado', 'Seguimiento'];
function ContactRow({ person, today, edit, visible }) {
  const location = [person.city, person.country].filter(Boolean).join(', ');
  return (
    <li className={cn(layout, 'py-4 text-sm hover:bg-muted/40')}>
      <button className="flex min-w-0 items-center gap-3 text-left" onClick={edit}>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sidebar-accent font-semibold text-sidebar-accent-foreground">
          {person.photo && <img className="absolute size-10 rounded-full object-cover" referrerPolicy="no-referrer" src={person.photo} alt="" onError={(e) => { e.target.hidden = true; }} />}
          {person.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()}
        </span>
        <span className="grid min-w-0 gap-1">
          <span className="truncate font-semibold hover:underline">{person.favorite && '★ '}{person.name}</span>
          {person.tags && <span className="truncate text-xs text-primary">{person.tags}</span>}
          <span className="truncate text-xs text-muted-foreground">{[person.role, person.company].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
      {visible(1) && <div className="col-span-full grid min-w-0 gap-1 empty:hidden xl:col-auto xl:empty:block">
        {person.genre && <span className="truncate">{person.genre}</span>}
        {location && <span className="truncate text-xs text-muted-foreground">{location}</span>}
      </div>}
      {visible(2) && <div className="col-span-full grid min-w-0 justify-items-start gap-1 empty:hidden xl:col-auto xl:empty:block">
        {person.instagram && <a className="max-w-full truncate hover:underline" href={'https://www.instagram.com/' + person.instagram + '/'} target="_blank" rel="noreferrer">@{person.instagram}</a>}
        {person.email && <a className="max-w-full truncate text-muted-foreground hover:underline" href={'mailto:' + encodeURIComponent(person.email)}>{person.email}</a>}
        {person.phone && <span className="max-w-full truncate">{person.phone}</span>}
        {person.link && <a className="flex items-center gap-1 text-xs text-primary hover:underline" href={person.link} target="_blank" rel="noreferrer">Ver enlace <ExternalLink className="size-3" /></a>}
      </div>}
      {visible(3) && <div className="grid justify-items-start gap-1">
        <Badge variant="secondary">{person.stage}</Badge>
        {person.lastContact && <span className="text-xs text-muted-foreground">Último · {date(person.lastContact)}</span>}
      </div>}
      {visible(4) && <div className="max-xl:col-span-full">
        {person.followUp ? <button className={cn('flex items-center gap-2 hover:underline', due(person, today) && 'font-medium text-primary')} onClick={edit}>
          <CalendarClock className="size-4" />
          {person.followUp === today ? 'Hoy' : date(person.followUp)}
        </button> : <span className="hidden text-muted-foreground xl:block">—</span>}
      </div>}
      <Button size="icon-sm" variant="ghost" className="max-xl:col-start-2 max-xl:row-start-1" aria-label={'Editar ' + person.name} onClick={edit}><Pencil /></Button>
    </li>
  );
}

export default function Networking({ target, labelsOnly = false, go }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState('');
  const [role, setRole] = usePreference('net.role', 'all');
  const [stage, setStage] = usePreference('net.stage', 'all');
  const [pending, setPending] = usePreference('net.pending', false);
  const [favorites, setFavorites] = usePreference('net.stars', false);
  const columns = useColumns('net', fields);
  const visible = (i) => !columns.control.hidden.includes(fields[i]);
  const template = ['minmax(0,1.3fr)', 'minmax(0,1fr)', 'minmax(0,1fr)', '10rem', '10rem', '2rem'].filter((v, i) => visible(i)).join(' ');
  const [board, setBoard] = usePreference('net.board', false);
  const [sort, setSort] = usePreference('net.sort', 'followUp');
  const [producers, setProducers] = useState(!!target?.producers);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    api.contacts().then((result) => {
      if (!active) return;
      setData(result);
      const id = target?.id;
      if (target?.create) setEditing(labelsOnly ? { role: 'Sello' } : {});
      else if (id) {
        const contact = result.contacts.find((c) => c.id === id && (!labelsOnly || c.role === 'Sello'));
        if (contact) setEditing(contact);
        else setError('Este contacto ya no existe.');
      }
    }).catch((e) => {
      if (active) setError(e.message === 'Ruta no encontrada' ? 'El servidor aún no tiene la actualización de Networking.' : e.message);
    });
    return () => { active = false; };
  }, [refresh]);

  if (!data && !error) return <Loading>{labelsOnly ? 'Cargando sellos…' : 'Cargando contactos…'}</Loading>;
  if (!data) return <div className="grid justify-items-start gap-3"><ErrorAlert>{error}</ErrorAlert>
    <Button onClick={() => setRefresh(refresh + 1)}>Reintentar</Button></div>;

  const today = localTime(Date.now(), data.timeZone).slice(0, 10);
  const contacts = data.contacts;
  const count = contacts.filter((c) => due(c, today)).length;
  const terms = clean(query.trim()).replace(/^@/, '').split(/\s+/);
  const shown = labelsOnly ? [] : contacts.filter((c) => {
    if (producers) return !c.followUp && c.role === 'Productor' && c.stage === 'Por contactar';
    if ((favorites && !c.favorite) || (role !== 'all' && c.role !== role) || (stage !== 'all' && c.stage !== stage) || (pending && !due(c, today))) return false;
    const text = clean([c.name, c.tags, c.role, c.genre, c.company, c.city, c.country, c.instagram, c.email, c.phone, c.notes, c.arContact].join(' '));
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => (sort === 'name' ? 0 : sort === 'recent' ? (b.updatedAt || '').localeCompare(a.updatedAt || '') :
    (a.followUp || '9999').localeCompare(b.followUp || '9999')) || a.name.localeCompare(b.name, 'es'));

  function clear() {
    setProducers(false);
    setQuery('');
    setRole('all');
    setStage('all');
    setPending(false); setFavorites(false);
  }
  function closeEditor() {
    setEditing(null);
    if (target?.id) go(labelsOnly ? 'sellos' : 'networking', { replace: true });
  }
  function changed(saved) {
    const next = contacts.filter((c) => c.id !== editing.id);
    if (saved) {
      next.push(saved);
      if (!editing.id && !labelsOnly) clear();
    }
    setData({ ...data, contacts: next });
    closeEditor();
    setError('');
  }

  async function move(person, stage) {
    if (!person || person.stage === stage) return;
    try {
      const updated = await api.saveContact({ ...person, stage });
      setData((prev) => ({ ...prev, contacts: prev.contacts.map((c) => c.id === person.id ? updated : c) }));
    } catch (e) { setError(e.message); }
  }

  const editor = editing && <ContactEditor labelsOnly={labelsOnly} today={today} contact={editing} onClose={closeEditor} onChange={changed} go={go} />;
  if (labelsOnly) return <>
    <ErrorAlert>{error}</ErrorAlert>
    <Labels labels={contacts.filter((c) => c.role === 'Sello')} today={today} edit={setEditing} download={(rows) => exportContacts(rows, true)} />
    {editor}
  </>;
  const add = <Button className="max-sm:px-3" onClick={() => setEditing({})}><Plus />Nuevo contacto</Button>;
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
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">{contacts.length} {contacts.length === 1 ? 'contacto' : 'contactos'}</h2>
              <Button variant={pending ? 'secondary' : 'ghost'} size="sm" aria-pressed={pending} onClick={() => setPending(!pending)}>
                <CalendarClock />Pendientes ({count})
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={favorites ? 'secondary' : 'ghost'} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}>★ Favoritos</Button>
              <Button size="sm" variant="outline" onClick={() => setBoard(!board)}>{board ? 'Lista' : 'Kanban'}</Button>
              <Views name="net" control={columns.control} filters={{ role, stage, favorites, pending, query, sort, board }}
                apply={(f) => { setRole(f.role); setStage(f.stage); setFavorites(f.favorites); setPending(f.pending); setQuery(f.query); setSort(f.sort); setBoard(f.board); }}>
                <select className={selectClass} aria-label="Ordenar contactos" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="followUp">Próximo seguimiento</option><option value="name">Nombre A–Z</option><option value="recent">Cambios recientes</option>
                </select>
              </Views>
              <Button variant="outline" className="max-sm:px-2" onClick={() => exportContacts(shown)} disabled={!shown.length}><Download />Exportar CSV</Button>
              {add}
            </div>
          </div>
          {producers ? <div className="flex flex-wrap items-center gap-2 text-sm">Productores sin seguimiento por contactar <Button size="sm" variant="outline" onClick={() => setProducers(false)}>Volver a mi vista</Button></div> : <div className="flex max-w-5xl flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2 max-sm:[&_button]:w-full">
            <div className="relative col-span-full min-w-0 flex-1 basis-72">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input type="search" className="pl-9" aria-label="Buscar contactos" placeholder="Nombre, género, ciudad…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Options label="Filtrar por rol" options={roles} value={role} all="Roles" onChange={setRole} />
            <Options label="Filtrar por estado" options={stages} value={stage} all="Estados" onChange={setStage} />
          </div>}
          {!producers && (favorites || pending || query || role !== 'all' || stage !== 'all') && <div className="flex items-center gap-3 text-sm text-muted-foreground">
            {shown.length} de {contacts.length}<Button variant="link" size="sm" onClick={clear}>Limpiar filtros</Button>
          </div>}
          {board ? <div className="grid min-w-0 auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-4">
            {stages.map((s) => <section key={s} className="min-h-52 rounded-lg bg-muted/60 p-3" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); move(shown.find((c) => c.id === e.dataTransfer.getData('application/x-contact')), s); }}>
              <h3 className="mb-3 text-sm font-semibold">{s} · {shown.filter((c) => c.stage === s).length}</h3>
              {shown.filter((c) => c.stage === s).map((c) => <article key={c.id} draggable onDragStart={(e) => e.dataTransfer.setData('application/x-contact', c.id)}
                className="mb-2 grid gap-2 rounded-lg border bg-card p-3 text-xs">
                <button className="truncate text-left text-sm font-semibold hover:underline" onClick={() => setEditing(c)}>{c.favorite && '★ '}{c.name}</button>
                <p className="truncate text-muted-foreground">{[c.role, c.city, c.tags].filter(Boolean).join(' · ')}</p>
                {c.followUp && <span className={due(c, today) ? 'text-primary' : ''}>{date(c.followUp)}</span>}
                <select className={selectClass} value={s} aria-label={'Mover a ' + c.name} onChange={(e) => move(c, e.target.value)}>
                  {stages.map((stage) => <option key={stage}>{stage}</option>)}
                </select>
              </article>)}
            </section>)}
          </div> : <div className="min-w-0" style={{ '--contact-columns': template }}>
            <div className={cn(layout, 'hidden rounded-lg bg-muted py-3 text-xs font-medium text-muted-foreground xl:grid')}>
              <span>Nombre y rol</span>{fields.map((title, i) => title && visible(i) && <span key={title}>{title}</span>)}
            </div>
            <ul className="divide-y">{shown.map((person) => <ContactRow visible={visible} key={person.id} person={person} today={today} edit={() => setEditing(person)} />)}</ul>
            {!shown.length && <p className="py-10 text-center text-sm text-muted-foreground">No hay contactos con estos filtros.</p>}
          </div>}
        </>
      )}
      {editor}
    </div>
  );
}
