// De shadcn/ui (https://ui.shadcn.com, licencia MIT), estilo new-york-v4. Copiado tal cual salvo los imports y los textos, en español.
import { Collapsible as CollapsiblePrimitive } from "radix-ui";
function Collapsible({
  ...props
}) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}
function CollapsibleTrigger({
  ...props
}) {
  return <CollapsiblePrimitive.CollapsibleTrigger
    data-slot="collapsible-trigger"
    {...props}
  />;
}
function CollapsibleContent({
  ...props
}) {
  return <CollapsiblePrimitive.CollapsibleContent
    data-slot="collapsible-content"
    {...props}
  />;
}
export { Collapsible, CollapsibleTrigger, CollapsibleContent };
