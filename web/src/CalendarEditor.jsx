import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/confirm';
import { ErrorAlert } from '@/components/notice';
import { api } from './api.js';

export default function CalendarEditor({ event, categories, zone, onClose, onChange }) {
  const [draft, setDraft] = useState({
    ...event, from: event.start.slice(0, 10), to: event.end.slice(0, 10),
    fromTime: event.start.slice(11) || '18:00', toTime: event.end.slice(11) || '19:00',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, dialog] = useConfirm();
  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const field = (name) => ({ value: draft[name] || '', onChange: (e) => update({ [name]: e.target.value }) });

  async function submit(remove) {
    if (busy) return;
    if (remove && !await confirm({
      title: event.repeat ? '¿Eliminar toda la serie?' : '¿Eliminar este evento?', description: event.title, confirmLabel: 'Eliminar', destructive: true,
    })) return;
    setBusy(true);
    setError('');
    try {
      if (remove) {
        await api.deleteEvent(event);
        onChange(null);
      } else {
        const { id, version, title, category, location, notes, from, to, fromTime, toTime, allDay } = draft;
        const saved = await api.saveEvent({
          id, version, title, category, location, notes, allDay, repeat: draft.repeat, until: draft.until, reminder: draft.reminder,
          start: allDay ? from : from + 'T' + fromTime, end: allDay ? to : to + 'T' + toTime,
        });
        onChange(saved);
      }
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="p-6">
          <SheetTitle>{event.id ? 'Editar evento' : 'Nuevo evento'}</SheetTitle>
          <SheetDescription>Zona horaria · {zone}</SheetDescription>
        </SheetHeader>
        <form className="px-6 pb-8" onSubmit={(e) => { e.preventDefault(); submit(false); }}>
          <fieldset disabled={busy} className="grid min-w-0 gap-5 text-sm font-medium">
            <label className="grid gap-2">Título
              <Input required maxLength={160} placeholder="Ej. Entregar master del remix" {...field('title')} />
            </label>
            <div className="grid gap-2">
              <label htmlFor="event-category">Tipo de evento</label>
              <Select value={draft.category} onValueChange={(category) => update({ category })}>
                <SelectTrigger id="event-category" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(categories).filter(([id]) => !['post', 'followUp'].includes(id)).map(([id, cat]) =>
                  <SelectItem key={id} value={id}><span className={'size-2 rounded-full ' + cat.color} />{cat.label}</SelectItem>
                )}</SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <label htmlFor="event-day">Todo el día</label>
              <Switch id="event-day" checked={draft.allDay} onCheckedChange={(allDay) => update({ allDay })} />
            </div>
            <label className="grid gap-2">Inicio
              <Input type="date" required value={draft.from} onChange={(e) => {
                const from = e.target.value;
                update({ from, to: draft.to === draft.from || draft.to < from ? from : draft.to });
              }} />
            </label>
            {!draft.allDay && <Input type="time" aria-label="Hora de inicio" className="-mt-3" required {...field('fromTime')} />}
            <label className="grid gap-2">Fin
              <Input type="date" required min={draft.from} {...field('to')} />
            </label>
            {!draft.allDay && <Input type="time" aria-label="Hora de fin" className="-mt-3" required {...field('toTime')} />}
            <label className="grid gap-2">Repetición
              <select className="rounded-md border bg-card p-2" {...field('repeat')}>
                <option value="">Una vez</option><option value="daily">Cada día</option><option value="weekly">Cada semana</option><option value="monthly">Cada mes, si existe ese día</option>
              </select>
            </label>
            {draft.repeat && <label className="grid gap-2">Repetir hasta (opcional)
              <Input type="date" min={draft.from} {...field('until')} />
              <span className="text-xs text-muted-foreground">Los cambios y el borrado afectan a toda la serie.</span>
            </label>}
            <label className="grid gap-2">Recordatorio en la app
              <select className="rounded-md border bg-card p-2" {...field('reminder')}>
                <option value="">Solo aviso de mañana</option><option value="15">15 minutos antes</option><option value="60">1 hora antes</option><option value="1440">24 horas antes</option>
              </select>
              {draft.allDay && <span className="text-xs text-muted-foreground">Para días completos se toma como referencia las 09:00.</span>}
            </label>
            <label className="grid gap-2">Lugar
              <Input maxLength={250} placeholder="Recinto, ciudad o enlace" {...field('location')} />
            </label>
            <label className="grid gap-2">Notas
              <Textarea maxLength={4000} placeholder="Detalles, contactos o pendientes" {...field('notes')} />
            </label>
            <ErrorAlert>{error}</ErrorAlert>
            <div className="flex items-center justify-end gap-2">
              {event.id && <Button type="button" variant="ghost" className="mr-auto text-destructive" size="icon" aria-label="Eliminar evento" onClick={() => submit(true)}><Trash2 /></Button>}
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="submit">{busy ? 'Guardando…' : 'Guardar'}</Button>
            </div>
          </fieldset>
        </form>
        {dialog}
      </SheetContent>
    </Sheet>
  );
}
