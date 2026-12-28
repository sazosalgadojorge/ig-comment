import { useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { ErrorAlert } from '@/components/notice';

export function CampaignForm({ initial, save, close, release = false }) {
  const [data, setData] = useState({ ...initial, links: (initial.links || []).join('\n') });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await save({ ...data, type: 'campaign', links: data.links.split('\n').map((v) => v.trim()).filter(Boolean) });
    } catch (e) { setError(e.message); setSaving(false); }
  }
  const field = (key, label, maxLength, placeholder, multiline = false) => {
    const Control = multiline ? Textarea : Input;
    return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}
      <Control type={key === 'date' ? 'date' : 'text'} className="min-w-0 font-normal" required={key === 'name'}
        maxLength={maxLength} placeholder={placeholder} value={data[key] || ''} onChange={(e) => setData({ ...data, [key]: e.target.value })} />
    </label>;
  };
  return <Sheet open onOpenChange={(open) => { if (!open && !saving) close(); }}>
    <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
      <SheetHeader className="border-b p-5">
        <SheetTitle>{release ? (initial.id ? 'Editar lanzamiento' : 'Nuevo lanzamiento') : (initial.id ? 'Editar campaña' : 'Nueva campaña')}</SheetTitle>
        <SheetDescription>Organiza las publicaciones de un lanzamiento. La plantilla se aplica solo cuando tú lo eliges.</SheetDescription>
      </SheetHeader>
      <form className="grid gap-4 p-5" onSubmit={submit}>
        {field('name', 'Nombre del lanzamiento', 120, 'Nombre del single o remix')}
        {field('date', 'Fecha de lanzamiento', 10)}
        {field('links', 'Enlaces', 20010, 'Un enlace https por línea', true)}
        <div className="grid gap-1 border-t pt-4">
          <h3 className="text-sm font-semibold">Plantilla de publicación</h3>
          <p className="text-xs text-muted-foreground">Usa <code>{'{lanzamiento}'}</code> para el nombre y <code>{'{enlace}'}</code> para el primer enlace.</p>
        </div>
        {field('caption', 'Descripción', 2200, 'Ya disponible {lanzamiento} 🎧', true)}
        {field('keywords', 'Palabras clave de Instagram', 500, 'remix, descarga')}
        {field('message', 'Mensaje privado', 1000, 'Hola {username}, descarga el tema en {enlace}', true)}
        {field('reply', 'Respuesta pública', 300, '¡Gracias por comentar!')}
        <ErrorAlert>{error}</ErrorAlert>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={close}>Cancelar</Button>
          <Button disabled={saving}>{saving ? 'Guardando…' : release ? 'Guardar lanzamiento' : 'Guardar campaña'}</Button>
        </div>
      </form>
    </SheetContent>
  </Sheet>;
}
