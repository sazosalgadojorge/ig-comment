import { useState } from 'react';
import { usePreference } from './preferences';
import { selectClass } from './Views';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/confirm';

export default function Templates({ group, value, apply, sources = [], disabled }) {
  const [list, setList] = usePreference('templates.' + group, []);
  const [name, setName] = useState('');
  const [confirm, dialog] = useConfirm();
  async function useTemplate(entry) {
    if (!entry || !await confirm({ title: '¿Aplicar «' + entry.name + '»?', description: group === 'dm' ? 'Se reemplazarán los mensajes y filtros del reel actual en modo prueba. La automatización no se iniciará.' : 'Se reemplazarán las variantes de esta respuesta.', confirmLabel: 'Aplicar' })) return;
    apply(entry.value);
  }
  return <section className="grid min-w-0 gap-2 text-sm">
    {dialog}
    <fieldset className="grid min-w-0 gap-2" disabled={disabled}>
      <legend className="mb-2 font-medium">{group === 'dm' ? 'Plantillas de automatización' : 'Biblioteca de respuestas'}</legend>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {sources.length > 0 && <select value="" className={selectClass + ' h-9 flex-1 basis-48'} aria-label="Duplicar automatización" onChange={(e) => useTemplate(sources[e.target.value])}>
          <option value="" disabled>Copiar de otro reel…</option>
          {sources.map((s, i) => <option key={i} value={i}>{s.name.slice(0, 70)}</option>)}
        </select>}
        <Input className="flex-1 basis-36" aria-label="Nombre de plantilla" maxLength={60} placeholder="Ej. Estreno" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="button" variant="outline" className="px-3" disabled={!name.trim() || list.some((s) => s.name === name.trim())} onClick={() => {
          setList([{ name: name.trim(), value }, ...list]); setName('');
        }}>Guardar plantilla</Button>
      </div>
      <p className="text-xs text-muted-foreground">Las plantillas se guardan en este navegador.</p>
      {!!list.length && <ul className="flex min-w-0 flex-wrap gap-2">
        {list.map((entry) => <li key={entry.name} className="flex max-w-full items-center gap-2 rounded-md bg-muted/60 py-1 pr-1 pl-3">
          <button type="button" className="min-w-0 text-left wrap-anywhere text-primary hover:underline" onClick={() => useTemplate(entry)}>{entry.name}</button>
          <Button type="button" variant="ghost" size="xs" aria-label={'Quitar ' + entry.name} onClick={() => setList(list.filter((s) => s !== entry))}>Quitar</Button>
        </li>)}
      </ul>}
    </fieldset>
  </section>;
}
