// Avisos con los componentes de shadcn/ui: error, aviso y «cargando».
import { AlertCircle, Info } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

export function ErrorAlert({ title, children, className }) {
  if (!children && !title) return null;
  return (
    <Alert variant="destructive" className={className}>
      <AlertCircle />
      {title && <AlertTitle>{title}</AlertTitle>}
      {children && <AlertDescription>{children}</AlertDescription>}
    </Alert>
  );
}

export function Notice({ title, children, className, variant, icon }) {
  const Icon = icon || (variant === 'destructive' ? AlertCircle : Info);
  return (
    <Alert variant={variant} className={className}>
      <Icon />
      {title && <AlertTitle>{title}</AlertTitle>}
      {children && <AlertDescription>{children}</AlertDescription>}
    </Alert>
  );
}

export function Loading({ children = 'Cargando…', className }) {
  return (
    <div role="status" className={cn('flex items-center gap-2 text-sm text-muted-foreground', className)}>
      <Spinner />
      <span>{children}</span>
    </div>
  );
}
