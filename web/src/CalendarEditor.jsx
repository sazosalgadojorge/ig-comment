import { useEffect, useState } from 'react';
import { Check, Link2, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/confirm';
import { ErrorAlert } from '@/components/notice';
import { api } from './api.js';
import { feePayments, formatMoney, localTime } from './calendarData.js';

export default function CalendarEditor({ event, categories, zone, onClose, onChange }) {
  const [draft, setDraft] = useState({
    ...event, from: event.start.slice(0, 10), to: event.end.slice(0, 10),
    // Los cobros antiguos solo traen paidAt: se muestran como un abono para poder editarlos.
    fee: event.fee && { contactId: '', expenses: [], ...event.fee, payments: feePayments(event.fee) },
    fromTime: event.start.slice(11) || '18:00', toTime: event.end.slice(11) || '19:00',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, dialog] = useConfirm();
  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const field = (name) => ({ value: draft[name] || '', onChange: (e) => update({ [name]: e.target.value }) });
  const fee = draft.fee;
  const setFee = (patch) => update({ fee: { ...fee, ...patch } });
  const today = localTime(Date.now(), zone).slice(0, 10);
  const [contacts, setContacts] = useState([]);
  const [abono, setAbono] = useState({ amount: '', date: today, note: '' });
  const [gasto, setGasto] = useState({ label: '', amount: '' });
  useEffect(() => {
    if (!fee || contacts.length) return;
    api.contacts().then((r) => setContacts(r.contacts)).catch(() => {});
  }, [Boolean(fee)]);
  const total = Number(fee?.amount) || 0;
  const paid = (fee?.payments || []).reduce((sum, p) => sum + p.amount, 0);
  const left = Math.max(0, Math.round((total - paid) * 100) / 100);
  const spent = (fee?.expenses || []).reduce((sum, x) => sum + x.amount, 0);
  const money = (value) => formatMoney(value, fee?.currency || 'CLP');
  const linked = fee?.contactId && contacts.find((c) => c.id === fee.contactId);
  function payer(value) {
    const match = contacts.find((c) => c.name.toLowerCase() === value.trim().toLowerCase());
    setFee({ client: value, contactId: match?.id || '' });
  }
  function addPayment(amount = Number(abono.amount), date = abono.date, note = abono.note) {
    if (!(amount > 0) || !date) return;
    setFee({ payments: [...fee.payments, { amount, date, note: note.trim() }].sort((a, b) => a.date.localeCompare(b.date)) });
    setAbono({ amount: '', date: today, note: '' });
  }
  function addExpense() {
    if (!gasto.label.trim() || !(Number(gasto.amount) > 0)) return;
    setFee({ expenses: [...fee.expenses, { label: gasto.label.trim(), amount: Number(gasto.amount) }] });
    setGasto({ label: '', amount: '' });
  }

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
          fee: fee ? {
            ...fee, amount: Number(fee.amount), paidAt: '',
            payments: [...fee.payments, ...(Number(abono.amount) > 0 ? [{ ...abono, amount: Number(abono.amount) }] : [])],
            expenses: [...fee.expenses, ...(gasto.label.trim() && Number(gasto.amount) > 0 ? [{ label: gasto.label, amount: Number(gasto.amount) }] : [])],
          } : null,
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
              <select className="rounded-md border bg-card p-2 disabled:opacity-60" disabled={Boolean(fee)} {...field('repeat')}>
                <option value="">Una vez</option><option value="daily">Cada día</option><option value="weekly">Cada semana</option><option value="monthly">Cada mes, si existe ese día</option>
              </select>
            </label>
            {fee && <span className="-mt-3 text-xs font-normal text-muted-foreground">Un evento con cobro no se repite. Crea una fecha por cada cobro.</span>}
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
            <div className="grid gap-4 rounded-lg border p-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="event-fee" className="grid gap-0.5">Cobro
                  <span className="text-xs font-normal text-muted-foreground">{draft.repeat ? 'No disponible en eventos que se repiten.' : 'Cuando pase la fecha te avisa si falta cobrar.'}</span>
                </label>
                <Switch id="event-fee" checked={Boolean(fee)} disabled={Boolean(draft.repeat)}
                  onCheckedChange={(on) => update({ fee: on ? { amount: '', currency: 'CLP', client: '', contactId: '', paidAt: '', payments: [], expenses: [] } : null })} />
              </div>
              {fee && <>
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                  <label className="grid gap-2">Monto
                    <Input type="number" inputMode="decimal" required min={fee.currency === 'CLP' ? 1 : 0.01} max={1e9} step={fee.currency === 'CLP' ? 1 : 0.01}
                      placeholder={fee.currency === 'CLP' ? '300000' : '500'} value={fee.amount} onChange={(e) => setFee({ amount: e.target.value })} />
                  </label>
                  <label className="grid gap-2">Moneda
                    <select className="h-9 rounded-md border bg-card px-2" value={fee.currency} onChange={(e) => setFee({ currency: e.target.value })}>
                      <option value="CLP">CLP</option><option value="USD">USD</option><option value="EUR">EUR</option>
                    </select>
                  </label>
                </div>
                <label className="grid gap-2">Quién paga
                  <Input maxLength={160} list="fee-contacts" placeholder="Busca en Networking o escribe un nombre" value={fee.client} onChange={(e) => payer(e.target.value)} />
                  <datalist id="fee-contacts">{contacts.map((c) => <option key={c.id} value={c.name}>{c.role}</option>)}</datalist>
                  {linked ? <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground"><Link2 className="size-3" />Vinculado a Networking · {linked.role}</span>
                    : fee.client.trim() && contacts.length > 0 && <span className="text-xs font-normal text-muted-foreground">No está en Networking. Se guardará solo el nombre.</span>}
                </label>

                <div className="grid gap-2 border-t pt-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>Abonos</span>
                    {total > 0 && <span className={'text-xs font-normal ' + (left === 0 && paid > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>
                      {left === 0 && paid > 0 ? 'Pagado completo' : 'Pagado ' + money(paid) + ' · falta ' + money(left)}
                    </span>}
                  </div>
                  {fee.payments.length > 0 && <ul className="grid gap-1 text-sm font-normal">
                    {fee.payments.map((p, i) => <li key={i} className="flex items-center gap-2 rounded-md bg-muted/60 py-1 pr-1 pl-2.5">
                      <span className="tabular-nums">{new Date(p.date).toLocaleDateString('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })}</span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">{p.note}</span>
                      <span className="font-medium tabular-nums">{money(p.amount)}</span>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label="Quitar abono" onClick={() => setFee({ payments: fee.payments.filter((_, j) => j !== i) })}><X /></Button>
                    </li>)}
                  </ul>}
                  {left > 0 && <>
                    <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-2">
                      <Input type="number" inputMode="decimal" min="0" max={left} step={fee.currency === 'CLP' ? 1 : 0.01} aria-label="Monto del abono"
                        placeholder={'Monto (falta ' + money(left) + ')'} value={abono.amount} onChange={(e) => setAbono({ ...abono, amount: e.target.value })} />
                      <Input type="date" aria-label="Fecha del abono" max={today} value={abono.date} onChange={(e) => setAbono({ ...abono, date: e.target.value })} />
                    </div>
                    <Input maxLength={120} aria-label="Nota del abono" placeholder="Nota opcional, ej. anticipo 50 %" value={abono.note} onChange={(e) => setAbono({ ...abono, note: e.target.value })} />
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={!(Number(abono.amount) > 0) || Number(abono.amount) > left} onClick={() => addPayment()}><Plus />Agregar abono</Button>
                      {total > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => addPayment(left, today, paid ? 'Saldo' : '')}><Check />Pagado completo hoy</Button>}
                    </div>
                  </>}
                </div>

                <div className="grid gap-2 border-t pt-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>Gastos</span>
                    {total > 0 && spent > 0 && <span className="text-xs font-normal text-muted-foreground">Ganancia {money(total - spent)}</span>}
                  </div>
                  {fee.expenses.length > 0 && <ul className="grid gap-1 text-sm font-normal">
                    {fee.expenses.map((x, i) => <li key={i} className="flex items-center gap-2 rounded-md bg-muted/60 py-1 pr-1 pl-2.5">
                      <span className="min-w-0 flex-1 truncate">{x.label}</span>
                      <span className="font-medium tabular-nums">{money(x.amount)}</span>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={'Quitar gasto ' + x.label} onClick={() => setFee({ expenses: fee.expenses.filter((_, j) => j !== i) })}><X /></Button>
                    </li>)}
                  </ul>}
                  <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
                    <Input maxLength={80} aria-label="Concepto del gasto" placeholder="Transporte, equipo, comisión…" value={gasto.label} onChange={(e) => setGasto({ ...gasto, label: e.target.value })} />
                    <Input type="number" inputMode="decimal" min="0" step={fee.currency === 'CLP' ? 1 : 0.01} aria-label="Monto del gasto" placeholder="Monto"
                      value={gasto.amount} onChange={(e) => setGasto({ ...gasto, amount: e.target.value })} />
                  </div>
                  <Button type="button" size="sm" variant="outline" className="justify-self-start" disabled={!gasto.label.trim() || !(Number(gasto.amount) > 0)} onClick={addExpense}><Plus />Agregar gasto</Button>
                </div>
              </>}
            </div>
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
