import { useCallback, useRef, useState } from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// Confirmación con el AlertDialog de shadcn/ui, en lugar de window.confirm.
// `confirm({ title, description, confirmLabel, destructive })` devuelve una promesa: true si aceptas, false si cancelas.
export function useConfirm() {
  const [ask, setAsk] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback((opts) => new Promise((resolve) => {
    resolver.current?.(false); // una pregunta nueva cancela la anterior
    resolver.current = resolve;
    setAsk(opts);
  }), []);

  const close = (value) => {
    const resolve = resolver.current;
    resolver.current = null;
    setAsk(null);
    resolve?.(value);
  };

  const dialog = (
    <AlertDialog open={Boolean(ask)} onOpenChange={(open) => { if (!open) close(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{ask?.title}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line">{ask?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction variant={ask?.destructive ? 'destructive' : 'default'} onClick={() => close(true)}>
            {ask?.confirmLabel || 'Continuar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return [confirm, dialog];
}
