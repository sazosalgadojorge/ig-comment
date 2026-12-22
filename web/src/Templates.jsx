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
  return <details className="min-w-0 rounded-lg border p-3 text-sm">
    <summary className="font-medium">{group === 'dm' ? 'Plantillas y duplicación de automatizaciones' : 'Biblioteca de respuestas'}</summary>
    {dialog}
    <fieldset className="mt-3 grid min-w-0 gap-2" disabled={disabled}>
      <p className="text-xs text-muted-foreground">Guarda la configuración actual en este navegador para reutilizarla.</p>
      {sources.length > 0 && <select value="" className={selectClass} aria-label="Duplicar automatización" onChange={(e) => useTemplate(sources[e.target.value])}>
        <option value="" disabled>Copiar de otro reel…</option>
        {sources.map((s, i) => <option key={i} value={i}>{s.name.slice(0, 70)}</option>)}
      </select>}
      <div className="flex min-w-0 gap-2">
        <Input maxLength={60} placeholder="Nombre de plantilla" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="button" variant="outline" disabled={!name.trim() || list.some((s) => s.name === name.trim())} onClick={() => {
          setList([{ name: name.trim(), value }, ...list]); setName('');
        }}>Guardar plantilla</Button>
      </div>
      {list.map((entry) => <div key={entry.name} className="flex justify-between gap-3">
        <button type="button" className="truncate text-primary hover:underline" onClick={() => useTemplate(entry)}>{entry.name}</button>
        <Button type="button" variant="ghost" size="xs" onClick={() => setList(list.filter((s) => s !== entry))}>Quitar</Button>
      </div>)}
    </fieldset>
  </details>;
}
