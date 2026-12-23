import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetHeader, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { usePreference } from './preferences';

export const selectClass = 'h-9 max-w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30';

export function useColumns(name, labels) {
  const [hidden, setHidden] = usePreference(name + '.hidden', []);
  const columns = labels.map((label, i) => ({ label, index: i + 1 })).filter((c) => c.label);
  const control = { columns, hidden, setHidden };
  const className = columns.filter((c) => hidden.includes(c.label)).map((c) => 'omit-' + c.index).join(' ');
  return { control, className };
}

export function Views({ name, control, filters, apply, children }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [saved, setSaved] = usePreference(name + '.presets', []);
  const { columns, hidden, setHidden } = control || {};
  return <>
    <Button size="sm" variant="outline" type="button" onClick={() => setOpen(true)}><SlidersHorizontal />Vista</Button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="overflow-y-auto p-5 sm:max-w-sm">
        <SheetHeader className="p-0"><SheetTitle>Personalizar vista</SheetTitle>
          <SheetDescription>Tus preferencias se recuerdan en este navegador.</SheetDescription>
        </SheetHeader>
        {children}
        {columns && <fieldset className="grid gap-3 text-sm">
          <legend className="mb-3 font-semibold">Columnas visibles</legend>
          {columns.map(({ label }) => <label key={label} className="flex items-center gap-2">
            <input type="checkbox" checked={!hidden.includes(label)} onChange={(e) => setHidden(e.target.checked ? hidden.filter((v) => v !== label) : [...hidden, label])} />{label}
          </label>)}
        </fieldset>}
        {filters && <div className="grid gap-2 border-t pt-4 text-sm">
          <strong>Guardar filtros actuales</strong>
          <div className="flex gap-2"><Input placeholder="Nombre de vista" maxLength={50} value={label} onChange={(e) => setLabel(e.target.value)} />
            <Button disabled={!label.trim()} onClick={() => {
              setSaved([{ label: label.trim(), filters, hidden }, ...saved.filter((s) => s.label !== label.trim())]); setLabel('');
            }}>Guardar</Button>
          </div>
          {saved.map((s) => <div key={s.label} className="flex justify-between gap-2">
            <button className="truncate text-left text-primary hover:underline" onClick={() => { apply(s.filters); if (s.hidden) setHidden?.(s.hidden); setOpen(false); }}>{s.label}</button>
            <Button size="xs" variant="ghost" onClick={() => setSaved(saved.filter((v) => v !== s))}>Quitar</Button>
          </div>)}
        </div>}
        <Button onClick={() => setOpen(false)}>Listo</Button>
      </SheetContent>
    </Sheet>
  </>;
}

export function Chart({ title, points = [] }) {
  const data = (points || []).filter((p) => Number.isFinite(p.value));
  const [hover, setHover] = useState(null);
  const current = data[hover] || data.at(-1);
  const max = Math.max(1, ...data.map((p) => p.value));
  return <div className="min-w-0 rounded-lg border p-3 text-xs">
    <div className="flex flex-wrap justify-between gap-1"><span className="font-medium">{title}</span>
      {current && <span className="tabular-nums">{current.date} · <strong>{current.value.toLocaleString('es-CL')}</strong></span>}
    </div>
    {!data.length ? <p className="mt-2 text-muted-foreground">Sin mediciones todavía.</p> :
      <div className="mt-3 flex h-16 items-end gap-px" onMouseLeave={() => setHover(null)}>
        {data.map(({ date, value }, i) => <button type="button" key={date} className="group flex h-full min-w-0 flex-1 items-end justify-center" title={date + ' · ' + value}
          aria-label={date + ' · ' + value} onClick={() => setHover(i)} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}>
          <span className="w-full max-w-10 rounded-t-sm bg-primary/70 group-hover:bg-primary group-focus:bg-primary" style={{ height: Math.max(2, value / max * 100) + '%' }} />
        </button>)}
      </div>}
    {current && <div className="mt-1 flex justify-between text-muted-foreground"><span>{data[0].date}</span><span>{data.at(-1).date}</span></div>}
  </div>;
}
