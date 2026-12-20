import { useState } from 'react';
import {
  House, MessageCircle, MessagesSquare, Aperture, SquarePlus, Send, CalendarClock, Repeat, Download,
  ChartColumn, TrendingUp, LayoutList, Users, Heart, Settings, ChevronRight,
} from 'lucide-react';
import { SCREENS, GROUPS, groupOf, parseClosedGroups, toggleGroup, isGroupOpen } from './nav.js';
import { AUTHOR } from './Brand.jsx';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from '@/components/ui/sidebar';

export const ICONS = {
  inicio: House, responder: MessageCircle, crear: SquarePlus, medir: ChartColumn, ajustes: Settings,
  dms: MessagesSquare, historias: Aperture, publicar: Send, programadas: CalendarClock, resubir: Repeat, descargas: Download,
  cuenta: TrendingUp, publicaciones: LayoutList, comparar: Users, fans: Heart,
};

const CLOSED_KEY = 'nav-closed-groups';
function loadClosed() {
  try { return parseClosedGroups(localStorage.getItem(CLOSED_KEY)); } catch { return []; }
}

function Item({ id, screen, go, badge }) {
  const Icon = ICONS[id];
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={screen === id} onClick={() => go(id)} tooltip={SCREENS[id]} aria-current={screen === id ? 'page' : undefined}>
        <Icon />
        <span>{SCREENS[id]}</span>
      </SidebarMenuButton>
      {badge ? <SidebarMenuBadge>{badge}</SidebarMenuBadge> : null}
    </SidebarMenuItem>
  );
}

// Barra lateral (computador, con el componente Sidebar de shadcn/ui). Se achica a íconos con el botón de arriba,
// con el borde o con Ctrl/⌘+B. Cada grupo se pliega; el de la pantalla actual siempre queda abierto.
export function AppSidebar({ screen, go, active, live, stopping, onStopAll, badges = {} }) {
  const { state } = useSidebar();
  const icons = state === 'collapsed';
  const [closed, setClosed] = useState(loadClosed);
  const current = groupOf(screen);

  function onOpenChange(g) {
    if (current?.id === g.id) return; // el grupo de la pantalla actual queda abierto
    setClosed((c) => {
      const next = toggleGroup(c, g.id);
      try { localStorage.setItem(CLOSED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  return (
    <Sidebar collapsible="icon" aria-label="Secciones">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="FlashReply">
              <a href="#/" onClick={(e) => { e.preventDefault(); go('inicio'); }}>
                <img src="/icon.svg" alt="" className="size-8 shrink-0" />
                <span className="grid leading-tight">
                  <strong className="font-serif text-lg font-medium">FlashReply</strong>
                  <small className="text-xs text-muted-foreground">by @{AUTHOR}</small>
                </span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu><Item id="inicio" screen={screen} go={go} /></SidebarMenu>
        </SidebarGroup>
        {GROUPS.map((g) => {
          const GroupIcon = ICONS[g.id];
          const open = icons || isGroupOpen(closed, g.id, screen);
          return (
            <Collapsible key={g.id} open={open} onOpenChange={() => onOpenChange(g)} className="group/collapsible">
              <SidebarGroup>
                <SidebarGroupLabel asChild>
                  <CollapsibleTrigger
                    className={cn('w-full text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground', current?.id === g.id && 'text-sidebar-accent-foreground')}
                    title={current?.id === g.id ? `${g.label}: estás en esta sección` : undefined}
                  >
                    <GroupIcon className="mr-2" />
                    {g.label}
                    <ChevronRight className="ml-auto transition-transform motion-reduce:transition-none group-data-[state=open]/collapsible:rotate-90" />
                  </CollapsibleTrigger>
                </SidebarGroupLabel>
                <CollapsibleContent>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {g.screens.map((id) => <Item key={id} id={id} screen={screen} go={go} badge={badges[id]} />)}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          );
        })}
      </SidebarContent>

      <SidebarFooter>
        <div className={cn(
          'grid gap-1 rounded-md border p-3 text-sm group-data-[collapsible=icon]:hidden',
          live ? 'border-destructive' : 'border-sidebar-border',
        )}>
          <span className="flex items-center gap-2">
            <span className={cn('size-2 rounded-full', live ? 'bg-destructive' : active ? 'bg-[var(--success)]' : 'bg-muted-foreground')} />
            {active ? `${active} automático${active > 1 ? 's' : ''} activo${active > 1 ? 's' : ''}` : 'Automático apagado'}
          </span>
          {active > 0 && <span className="text-xs text-muted-foreground">{live ? `${live} envía${live > 1 ? 'n' : ''} de verdad` : 'en modo prueba'}</span>}
          {active > 0 && (
            <Button size="sm" variant={live ? 'destructive' : 'outline'} className="mt-1 justify-self-start" onClick={onStopAll} disabled={Boolean(stopping)}>
              {stopping === 'all' ? 'Deteniendo…' : active > 1 ? 'Detener todos' : 'Detener'}
            </Button>
          )}
        </div>
        <SidebarMenu><Item id="ajustes" screen={screen} go={go} /></SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

// Celular: barra fija abajo con las cuatro secciones y Ajustes (la barra lateral no se muestra).
export function BottomNav({ screen, go }) {
  const group = groupOf(screen);
  const items = [
    { id: 'inicio', label: 'Inicio', on: screen === 'inicio', to: 'inicio' },
    ...GROUPS.map((g) => ({ id: g.id, label: g.label, on: group?.id === g.id, to: g.screens[0] })),
    { id: 'ajustes', label: 'Ajustes', on: screen === 'ajustes', to: 'ajustes' },
  ];
  return (
    <nav
      aria-label="Secciones"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card px-1 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] md:hidden"
    >
      {items.map((i) => {
        const Icon = ICONS[i.id];
        return (
          <Button
            key={i.id}
            variant="ghost"
            onClick={() => go(i.to)}
            aria-current={i.on ? 'page' : undefined}
            className={cn('h-13 flex-col gap-0.5 px-0 text-[0.7rem] font-medium text-muted-foreground', i.on && 'bg-sidebar-accent text-sidebar-accent-foreground')}
          >
            <Icon className="size-5" />
            {i.label}
          </Button>
        );
      })}
    </nav>
  );
}

// Celular: las partes de la sección actual como botones arriba (en el computador están en la barra lateral).
export function SubNav({ screen, go }) {
  const group = groupOf(screen);
  if (!group) return null;
  return (
    <nav aria-label={group.label} className="-mx-4 mt-1 mb-2 flex gap-1.5 overflow-x-auto px-4 pb-1.5 [scrollbar-width:none] md:hidden">
      {group.screens.map((id) => (
        <Button
          key={id}
          size="sm"
          variant="outline"
          onClick={() => go(id)}
          aria-current={screen === id ? 'page' : undefined}
          className={cn('shrink-0 rounded-full', screen === id && 'border-primary bg-sidebar-accent text-sidebar-accent-foreground')}
        >
          {SCREENS[id]}
        </Button>
      ))}
    </nav>
  );
}
