import { useEffect, useState } from 'react';
import { ArrowUpRight, Trash2, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/confirm';
import { ErrorAlert } from '@/components/notice';
import { limits, roles, stages, demoPolicies } from '../../server/src/contactFields.js';
import { api } from './api.js';
import LocationFields from './LocationFields';
import { localTime } from './calendarData.js';
import { feeRows, moneyText, sumByCurrency } from './feesData.js';

// Resumen de los cobros vinculados a este contacto desde el calendario.
function ContactFees({ id, go }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let active = true;
    api.calendar().then((data) => {
      if (active) setRows(feeRows(data.events, data.timeZone, localTime(Date.now(), data.timeZone)).filter((r) => r.contactId === id));
    }).catch(() => {});
    return () => { active = false; };
  }, [id]);
  if (!rows?.length) return null;
  const due = rows.filter((r) => r.status === 'due');
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-3 text-sm">
    <Wallet aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span>Cobros · {rows.length === 1 ? '1 evento' : rows.length + ' eventos'}</span>
      <span className="text-xs font-normal text-muted-foreground">
        Cobrado {moneyText(sumByCurrency(rows, 'paid'))}{due.length > 0 && ' · por cobrar ' + moneyText(sumByCurrency(due, 'balance'))}
      </span>
    </span>
    {go && <Button type="button" size="sm" variant="outline" onClick={() => go('cobros', { target: { contactId: id } })}>Ver cobros <ArrowUpRight /></Button>}
  </div>;
}

export function Options({ label, options, value, onChange, all }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={all ? 'min-w-0' : 'w-full'}><SelectValue /></SelectTrigger>
      <SelectContent>
        {all && <SelectItem value="all">{all}</SelectItem>}
        {options.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export default function ContactEditor({ today, contact, onClose, onChange, labelsOnly, go }) {
  const [draft, setDraft] = useState({ role: roles[0], stage: stages[0], ...contact });
  const label = draft.role === 'Sello';
  const entries = draft.conversations || [];
  const changeEntry = (i, patch) => set('conversations', entries.map((entry, index) => index === i ? { ...entry, ...patch } : entry));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, dialog] = useConfirm();
  const set = (key, value) => setDraft((old) => ({ ...old, [key]: value }));
  const field = (key) => ({ value: draft[key] || '', maxLength: limits[key], onChange: (e) => set(key, e.target.value) });
  function input(key, title, placeholder, type = 'text') {
    return <label className="grid min-w-0 gap-2">{title}
      <Input type={type} placeholder={placeholder} required={key === 'name'} {...field(key)} />
    </label>;
  }

  async function submit(remove) {
    if (busy) return;
    if (remove && !await confirm({
      title: '¿Eliminar a ' + contact.name + '?', description: contact.role === 'Sello'
        ? 'Se eliminará el sello de Networking y Sellos discográficos, junto con su seguimiento del calendario.'
        : 'Se borrarán su ficha y el seguimiento del calendario.',
      confirmLabel: 'Eliminar', destructive: true,
    })) return;
    setBusy(true);
    setError('');
    try {
      if (remove) {
        await api.deleteContact(contact);
        onChange(null);
      } else {
        onChange(await api.saveContact(draft));
      }
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <SheetContent className="w-full gap-0 sm:max-w-xl">
        <SheetHeader className="border-b px-6">
          <SheetTitle>{contact.id ? 'Editar' : 'Nuevo'} {label ? 'sello' : 'contacto'}</SheetTitle>
          <SheetDescription>{label ? 'Solo necesitas el nombre. Esta ficha también se guarda en Networking.' : 'Solo necesitas el nombre o alias. Puedes completar el resto después.'}</SheetDescription>
        </SheetHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); submit(false); }}>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <fieldset disabled={busy} className="grid min-w-0 gap-5 text-sm font-medium">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!draft.favorite} onChange={(e) => set('favorite', e.target.checked)} />★ Favorito</label>
              {label ? input('name', 'Nombre del sello', 'Ej. Estudio Norte Records') : input('name', 'Nombre o alias', 'Nombre artístico o profesional')}
              <div className="grid gap-4 sm:grid-cols-2">
                {!labelsOnly && <div className="grid gap-2">Rol<Options label="Rol" options={roles} value={draft.role} onChange={(v) => set('role', v)} /></div>}
                {input('genre', 'Géneros musicales', 'House, reggaetón…')}
                {label && input('arContact', 'Contacto de A&R', 'Nombre de la persona')}
                <LocationFields country={draft.country} city={draft.city}
                  onChange={(country, city) => setDraft((old) => ({ ...old, country, city }))} />
                {input('email', 'Correo', 'contacto@ejemplo.com', 'email')}
                {input('instagram', 'Instagram', '@usuario o enlace')}
                {input('company', label ? 'Grupo o distribuidora' : 'Sello o empresa')}
                {input('phone', 'Teléfono o WhatsApp', '+56…', 'tel')}
              </div>
              {label && <section className="grid gap-4 border-y py-5">
                <div className="grid gap-2">Recepción de demos
                  <Options label="Recepción de demos" options={demoPolicies} value={draft.demoPolicy || demoPolicies[0]} onChange={(v) => set('demoPolicy', v)} />
                </div>
                {input('demoUrl', 'Enlace para enviar demos', 'https://…', 'url')}
                <label className="grid gap-2">Requisitos del sello
                  <Textarea rows={3} placeholder="Formato, cantidad de temas, enlaces privados y plazos…" {...field('requirements')} />
                </label>
              </section>}
              {input('link', 'Enlace musical o web', 'https://…', 'url')}
              {input('photo', label ? 'Logo (URL pública)' : 'Foto (URL pública)', 'https://…', 'url')}
              {input('tags', 'Etiquetas', 'Remix, gira, demo enviada')}
              {contact.id && <ContactFees id={contact.id} go={go} />}
              <div className="grid gap-4 border-t pt-5">
                <div className="grid gap-2">Estado<Options label="Estado" options={stages} value={draft.stage} onChange={(v) => set('stage', v)} /></div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {input('lastContact', 'Último contacto', '', 'date')}
                  {input('followUp', 'Próximo seguimiento', '', 'date')}
                </div>
                <p className="-mt-2 text-xs font-normal text-muted-foreground">La fecha de seguimiento aparecerá en tu calendario.</p>
                <label className="grid gap-2">Notas
                  <Textarea className="min-h-24" placeholder="Dónde se conocieron, demos enviadas o próximos pasos…" {...field('notes')} />
                </label>
              </div>
              <div className="flex items-center justify-between border-t pt-4">Conversaciones
                <Button type="button" variant="outline" size="sm" onClick={() => set('conversations', [{ date: today, text: '' }, ...entries])}>Añadir nota</Button>
              </div>
              {entries.map((entry, i) => <div key={i} className="grid gap-2">
                <div className="flex gap-2">
                  <Input required type="date" aria-label="Fecha de conversación" value={entry.date} onChange={(e) => changeEntry(i, { date: e.target.value })} />
                  <Button type="button" variant="ghost" aria-label="Quitar nota" onClick={() => set('conversations', entries.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
                <Textarea required aria-label="Conversación" maxLength={800} placeholder="¿Qué acordaron?" value={entry.text} onChange={(e) => changeEntry(i, { text: e.target.value })} />
              </div>)}
            </fieldset>
          </div>
          <div className="grid gap-3 border-t p-4">
            <ErrorAlert>{error}</ErrorAlert>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {contact.id && <Button type="button" variant="ghost" disabled={busy} className="mr-auto text-destructive" size="icon" aria-label={label ? 'Eliminar sello' : 'Eliminar contacto'} onClick={() => submit(true)}><Trash2 /></Button>}
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
            </div>
          </div>
        </form>
        {dialog}
      </SheetContent>
    </Sheet>
  );
}
