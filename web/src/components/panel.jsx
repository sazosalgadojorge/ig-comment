import { cn } from '@/lib/utils';

// Tarjeta para una sección de una pantalla: el aspecto de Card de shadcn/ui, pero como <section>
// y con el espaciado que tenían las secciones de FlashReply (margen arriba y abajo, contenido sin flex).
export function Panel({ className, ...props }) {
  return (
    <section
      data-slot="panel"
      className={cn('my-4 rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-5', className)}
      {...props}
    />
  );
}
