// De shadcn/ui (https://ui.shadcn.com, licencia MIT), estilo new-york-v4. Copiado tal cual salvo los imports y los textos, en español.
import { cn } from "@/lib/utils";
import { Progress as ProgressPrimitive } from "radix-ui";
function Progress({
  className,
  value,
  ...props
}) {
  return <ProgressPrimitive.Root
    data-slot="progress"
    className={cn(
      "relative h-2 w-full overflow-hidden rounded-full bg-primary/20",
      className
    )}
    {...props}
  ><ProgressPrimitive.Indicator
    data-slot="progress-indicator"
    className="h-full w-full flex-1 bg-primary transition-all"
    style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
  /></ProgressPrimitive.Root>;
}
export { Progress };
