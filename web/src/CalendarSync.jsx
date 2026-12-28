import { useState } from 'react';
import { CalendarSync as Sync, Copy, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ErrorAlert } from '@/components/notice';
import { apiServer, call } from './api.js';

export default function CalendarSync() {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const link = (apiServer || location.origin) + '/agenda/' + token + '.ics';

  async function run(action) {
    setBusy(true);
    setError('');
    setConfirm(false);
    setCopied(false);
    try {
      if (action === 'download') {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await call('/calendar/export', {}, 'blob'));
        a.download = 'FlashReply.ics';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      } else if (action === 'copy') {
        await navigator.clipboard.writeText(link);
        setCopied(true);
      } else {
        setToken((await call('/calendar/feed', { method: action })).token);
      }
    } catch (e) {
      setError(action === 'copy' ? 'Selecciona el enlace y cópialo manualmente.' : e.message);
    } finally { setBusy(false); }
  }

  return <>
    <Button variant="outline" onClick={() => { setToken(undefined); setOpen(true); run('GET'); }} disabled={busy}><Sync />Sincronizar</Button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="p-6">
          <SheetTitle>Agenda en Google Calendar</SheetTitle>
          <SheetDescription>La suscripción es de solo lectura. Edita en FlashReply y Google actualizará su copia cuando vuelva a consultar el enlace.</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 gap-4 px-6 pb-6 text-sm">
          <p>Incluye fechas y títulos de eventos y lanzamientos, además del horario y la red de las publicaciones programadas. Omite notas, ubicaciones y contactos.</p>
          <p className="rounded-lg bg-muted p-3">Cualquier persona con el enlace podrá ver esa información. Guárdalo en privado.</p>
          {token ? <>
            <p>En Google Calendar desde una computadora, ve a <strong>Otros calendarios → + → Desde URL</strong> y pega el enlace.</p>
            <Input aria-label="Enlace privado" readOnly type="text" value={link} onFocus={(e) => e.target.select()} />
            {!link.startsWith('https://') && <p>Para suscribirte desde Google, genera el enlace en el sitio público con HTTPS.</p>}
            <Button disabled={busy} onClick={() => run('copy')}><Copy />{copied ? 'Enlace copiado' : 'Copiar enlace privado'}</Button>
            {confirm && <p>Las suscripciones dejarán de actualizarse. Las copias ya descargadas se conservarán.</p>}
            <Button disabled={busy} variant={confirm ? 'destructive' : 'outline'} onClick={() => confirm ? run('DELETE') : setConfirm(true)}>{confirm ? 'Confirmar desactivación' : 'Desactivar enlace'}</Button>
            {confirm && <Button variant="ghost" onClick={() => setConfirm(false)}>Cancelar</Button>}
          </> : <Button disabled={busy} onClick={() => run(token === null ? 'POST' : 'GET')}>{token === null ? 'Crear enlace privado' : busy ? 'Consultando…' : 'Reintentar'}</Button>}
          <ErrorAlert>{error}</ErrorAlert>
          <div className="grid gap-2 border-t pt-4">
            <h3 className="font-medium">Copia sin sincronización</h3>
            <p className="text-muted-foreground">Exporta la agenda una vez, sin activar un enlace.</p>
            <Button variant="outline" disabled={busy} onClick={() => run('download')}><Download />Descargar archivo .ics</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  </>;
}
