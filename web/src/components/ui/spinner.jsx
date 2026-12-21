// De shadcn/ui (https://ui.shadcn.com, licencia MIT), estilo new-york-v4. Copiado tal cual salvo los imports y los textos, en español.
import { cn } from "@/lib/utils";
import { Loader2Icon } from "lucide-react";
function Spinner({ className, ...props }) {
  return <Loader2Icon
    role="status"
    aria-label="Cargando"
    className={cn("size-4 animate-spin", className)}
    {...props}
  />;
}
export { Spinner };
