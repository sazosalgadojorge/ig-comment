import { Loading } from '@/components/notice';

// Indicador de carga y barra de estado de la parte de abajo.
export function Spinner({ hint }) {
  return <Loading className="my-4">Cargando…{hint ? ` (${hint})` : ''}</Loading>;
}

export function StatusBar({ autos, schedule, dryRun }) {
  const active = autos.filter((a) => a.status === 'running');
  const live = active.filter((a) => !a.dryRun).length;
  const next = active.map((a) => a.nextCheck).filter(Boolean).sort()[0];
  const parts = [
    active.length ? `${active.length} automático${active.length > 1 ? 's' : ''}${live ? '' : ' (prueba)'}` : 'automático apagado',
    next && `próxima revisión ${new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    schedule?.enabled && schedule.next && `resubida ${schedule.next}${schedule.dryRun ? ' (prueba)' : ''}`,
    dryRun ? 'modo prueba' : 'envío real',
  ].filter(Boolean);
  return (
    <footer aria-label="Estado"
      className="sticky bottom-[61px] z-10 mt-auto border-t bg-background px-4 py-2 text-xs text-muted-foreground md:bottom-0">
      {parts.join(' · ')}
    </footer>
  );
}
