import { useState } from 'react';
import { CircleHelp, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function ActionsMenu({ label, children, disabled }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" disabled={disabled} aria-label={label}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

// El toque también abre la ayuda en dispositivos sin cursor.
export function Hint({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} className="inline-grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => setOpen(true)} onBlur={() => setOpen(false)}>
          <CircleHelp className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent sideOffset={5} className="max-w-64 leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  );
}

export function FlowStep({ icon: Icon, title, help, children }) {
  return (
    <section className="flow-step relative min-w-0 pl-10 sm:pl-12">
      <span className="absolute top-0 left-0 grid size-8 place-items-center rounded-full border bg-background text-primary">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="mb-3 flex min-h-8 items-center gap-1">
        <h2 className="font-semibold tracking-tight">{title}</h2>
        {help && <Hint label={`Ayuda sobre ${title.toLowerCase()}`}>{help}</Hint>}
      </div>
      <div className="grid min-w-0 gap-3">{children}</div>
    </section>
  );
}
