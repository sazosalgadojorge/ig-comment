import { useEffect, useRef, useState } from 'react';
import { Popover } from 'radix-ui';
import {
  Bell, CalendarDays, Check, Clapperboard, Disc3, Download,
  MessageCircle, Settings2, Users, Wallet, X, Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SCREENS } from './nav';
import { usePreference } from './preferences';
import { cn } from '@/lib/utils';
import { api } from './api.js';
import { ASK_AGAIN_DAYS, shiftDay } from './calendarData.js';

const icons = {
  lanzamientos: Disc3, calendario: CalendarDays, cobros: Wallet, networking: Users, programadas: Clapperboard, dms: Zap,
  historias: MessageCircle, descargas: Download, ajustes: Settings2, sellos: Disc3,
};

function markRead(previous, notices) {
  const keys = notices.map((item) => item.key);
  return [...new Set([...keys, ...previous])].slice(0, Math.max(2000, keys.length));
}

// Responde la pregunta de cobro sin salir de la campana. Al guardar, el aviso se recalcula solo.
function FeeAnswer({ fee: { event, today }, onDone }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function answer(kind) {
    setBusy(kind);
    setError('');
    try {
      await api.saveEvent({ ...event, fee: { ...event.fee, ...(kind === 'paid' ? { paidAt: today } : { paidAt: '', remindAt: shiftDay(today, ASK_AGAIN_DAYS) }) } });
      onDone();
    } catch (e) {
      setError(e.message);
      setBusy('');
    }
  }
  return <div className="grid gap-1.5 pb-3 pl-13">
    <div className="flex flex-wrap gap-2">
      <Button size="xs" disabled={Boolean(busy)} onClick={() => answer('paid')}><Check />{busy === 'paid' ? 'Guardando…' : 'Sí, pagado'}</Button>
      <Button size="xs" variant="outline" disabled={Boolean(busy)} onClick={() => answer('later')}>{busy === 'later' ? 'Guardando…' : 'Aún no · preguntar en ' + ASK_AGAIN_DAYS + ' días'}</Button>
    </div>
    {error && <p role="alert" className="m-0 text-xs text-destructive">{error}</p>}
  </div>;
}

function Notice({ item, read, onRead, onOpen }) {
  const Icon = icons[item.screen] || Bell;
  const label = read ? 'Marcar sin leer' : 'Marcar como leída';
  return <li className="px-2 hover:bg-muted/60">
    <div className="flex items-center gap-1">
    <button className="flex min-w-0 flex-1 items-start gap-3 rounded-md px-2 py-3 text-left focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onOpen}>
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-full',
        read ? 'bg-muted text-muted-foreground' : 'bg-sidebar-accent text-sidebar-accent-foreground')}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="text-xs text-muted-foreground">{SCREENS[item.screen]}</span>
        <span className={cn('line-clamp-2 text-sm wrap-anywhere', !read && 'font-semibold')}>{item.title}</span>
        {item.detail && <span className="line-clamp-2 text-xs wrap-anywhere text-muted-foreground">{item.detail}</span>}
      </span>
    </button>
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onRead}>
      {read ? <Check className="text-muted-foreground" /> : <span className="size-2 rounded-full bg-primary" />}
    </Button>
    </div>
    {item.fee && <FeeAnswer fee={item.fee} onDone={() => !read && onRead()} />}
  </li>;
}

export default function Notifications({ workspace, open, onOpenChange, onNavigate }) {
  const [read, setRead] = usePreference('read', []);
  const readOnOpen = useRef(false);
  const notices = workspace.alerts;
  const unread = notices.filter((n) => !read.includes(n.key));
  const readOne = (item) => setRead((prev) => markRead(prev, [item]));
  const markUnread = (key) => setRead((prev) => prev.filter((v) => v !== key));
  const loading = !workspace.data && !workspace.error;

  useEffect(() => {
    if (!open) {
      readOnOpen.current = false;
      return;
    }
    if (readOnOpen.current || loading) return;
    readOnOpen.current = true;
    if (notices.length) setRead((prev) => markRead(prev, notices));
  }, [open, loading, notices, setRead]);

  return <Popover.Root open={open} onOpenChange={onOpenChange}>
    <Popover.Trigger asChild>
      <Button variant="ghost" size="icon-sm" aria-label={'Notificaciones · ' + unread.length + ' sin leer'}
        className="relative data-[state=open]:bg-muted">
        <Bell />
        {!!unread.length && <span className="absolute -top-1 -right-1 rounded-full bg-primary px-1 text-[10px] text-primary-foreground">{unread.length}</span>}
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content data-notifications="" aria-label="Notificaciones" align="end" sideOffset={10} collisionPadding={12} hideWhenDetached
        className="z-50 flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[min(25rem,calc(100vw-1.5rem))] origin-(--radix-popover-content-transform-origin) flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95">
        <div className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
          <h2 className="mr-auto pl-1 font-semibold">Notificaciones</h2>
          <Popover.Close asChild><Button size="icon-sm" variant="ghost" aria-label="Cerrar notificaciones"><X /></Button></Popover.Close>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain" aria-busy={loading}>
          {workspace.error && <p role="status" className="p-3 text-sm text-destructive">{workspace.error}</p>}
          {loading && !notices.length ? <div className="grid gap-4 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div> :
            notices.length ? <ul className="divide-y">
              {notices.map((item) => <Notice key={item.key} item={item} read={read.includes(item.key)}
                onRead={() => read.includes(item.key) ? markUnread(item.key) : readOne(item)}
                onOpen={() => { readOne(item); onNavigate(item); }} />)}
            </ul> : !workspace.error && <div className="grid justify-items-center gap-2 py-8 text-sm text-muted-foreground">
              <Bell className="size-5" />
              Sin avisos pendientes
            </div>}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
