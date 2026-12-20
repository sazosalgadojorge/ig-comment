// De shadcn/ui (https://ui.shadcn.com, licencia MIT), estilo new-york-v4. Copiado tal cual salvo los imports y los textos, en español.
import { cn } from "@/lib/utils";
function Skeleton({ className, ...props }) {
  return <div
    data-slot="skeleton"
    className={cn("animate-pulse rounded-md bg-accent", className)}
    {...props}
  />;
}
export { Skeleton };
