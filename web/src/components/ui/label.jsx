// De shadcn/ui (https://ui.shadcn.com, licencia MIT), estilo new-york-v4. Copiado tal cual salvo los imports y los textos, en español.
import { cn } from "@/lib/utils";
import { Label as LabelPrimitive } from "radix-ui";
function Label({
  className,
  ...props
}) {
  return <LabelPrimitive.Root
    data-slot="label"
    className={cn(
      "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
      className
    )}
    {...props}
  />;
}
export { Label };
