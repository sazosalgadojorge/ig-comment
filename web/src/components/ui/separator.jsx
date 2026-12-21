// De shadcn/ui (https://ui.shadcn.com, licencia MIT), estilo new-york-v4. Copiado tal cual salvo los imports y los textos, en español.
import { cn } from "@/lib/utils";
import { Separator as SeparatorPrimitive } from "radix-ui";
function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}) {
  return <SeparatorPrimitive.Root
    data-slot="separator"
    decorative={decorative}
    orientation={orientation}
    className={cn(
      "shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
      className
    )}
    {...props}
  />;
}
export { Separator };
