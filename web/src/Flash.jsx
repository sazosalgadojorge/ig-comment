import { Loading } from '@/components/notice';

// Indicador de carga y barra de estado de la parte de abajo.
export function Spinner({ hint }) {
  return <Loading className="my-4">Cargando…{hint ? ` (${hint})` : ''}</Loading>;
}

export function StatusBar({ live, schedule, onManage }) {
  const repost = schedule?.enabled && schedule.next;
  if (!live && !repost) return null;
  return (
    <footer aria-label="Estado"
      className="sticky bottom-[61px] z-10 mt-auto flex flex-wrap gap-x-4 border-t bg-background px-4 py-2 text-xs text-muted-foreground md:bottom-0">
      {live > 0 && (
        <button type="button" className="font-medium text-primary hover:underline" onClick={onManage}>
          Envío real en {live} {live === 1 ? 'reel' : 'reels'} · Ver reels
        </button>
      )}
      {repost && <span>Resubida {repost}{schedule.dryRun ? ' (prueba)' : ''}</span>}
    </footer>
  );
}
