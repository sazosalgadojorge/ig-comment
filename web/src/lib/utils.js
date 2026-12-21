import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Une clases de Tailwind sin repetir ni pisar mal (la función `cn` de shadcn/ui).
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
