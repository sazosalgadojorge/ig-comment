import {
  House, AudioLines, MessagesSquare, Aperture, Send, CalendarClock, CalendarDays, Repeat, Download,
  ChartColumn, TrendingUp, LayoutList, Users, Heart, Settings, ContactRound, Disc3, Megaphone, Rocket,
  ChartNoAxesCombined, Wallet, Clapperboard, Zap, Plus, Ellipsis, CircleUserRound,
} from 'lucide-react';
import { SCREENS, PRIMARY, MOBILE, MORE, groupOf, linkTo, tabLabel } from './nav.js';
import { AUTHOR } from './Brand.jsx';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Sheet, SheetTrigger, SheetContent, SheetTitle, SheetHeader, SheetDescription } from '@/components/ui/sheet';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from '@/components/ui/sidebar';

export const ICONS = {
  inicio: House, lanzamientos: AudioLines, calendario: CalendarDays, cobros: Wallet,
  networking: ContactRound, sellos: Disc3, ajustes: Settings, dms: MessagesSquare, historias: Aperture,
  publicar: Send, programadas: CalendarClock, resubir: Repeat, descargas: Download,
  cuenta: TrendingUp, publicaciones: LayoutList, comparar: Users, fans: Heart,
  promocionar: Rocket, anuncios: ChartNoAxesCombined,
};

const sectionIcons = {
  inicio: House, contenido: Clapperboard, lanzamientos: Disc3, agenda: CalendarDays, contactos: Users,
  automatizaciones: Zap, anuncios: Megaphone, estadisticas: ChartColumn,
};

const shortcuts = [
  ['publicar', 'Nueva publicación'], ['lanzamientos', 'Nuevo lanzamiento'], ['calendario', 'Nuevo evento'],
  ['cobros', 'Nuevo cobro'], ['networking', 'Nuevo contacto'], ['sellos', 'Nuevo sello'],
  ['descargas', 'Nueva página de descarga'], ['dms', 'Configurar respuestas'],
];

export function QuickActions({ jump, busy, mobile = false }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant={mobile ? 'default' : 'outline'} size={mobile ? 'icon' : 'icon-sm'}
        aria-label="Acciones rápidas" title="Acciones rápidas"
        className={mobile ? 'size-11 justify-self-center rounded-full shadow-sm [&_svg]:size-6' : 'hidden md:inline-flex'}>
        <Plus />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side={mobile ? 'top' : 'bottom'} align={mobile ? 'center' : 'end'} sideOffset={10}
      collisionPadding={10} className="w-64 rounded-xl p-1.5">
      {shortcuts.map(([screen, title]) => {
        const Icon = ICONS[screen];
        return <DropdownMenuItem key={screen} className="min-h-11 gap-3 rounded-md" disabled={screen === 'dms' && busy}
          onSelect={() => jump(screen === 'cobros' ? { screen: 'calendario', target: { create: true, fee: true } } : { screen, target: { create: true } })}>
          <Icon />{title}
        </DropdownMenuItem>;
      })}
    </DropdownMenuContent>
  </DropdownMenu>;
}

function Profile({ username }) {
  return <>
    <CircleUserRound aria-hidden className="size-5 shrink-0" />
    <span className="grid min-w-0 flex-1 text-left">
      <span className="truncate text-sm font-medium">{username ? '@' + username : 'Mi perfil'}</span>
      <span className="text-xs text-muted-foreground">Perfil y ajustes</span>
    </span>
    <Settings aria-hidden className="size-4 text-muted-foreground" />
  </>;
}

// Una fila por área. Las vistas de la sección actual se muestran sobre el contenido.
export function AppSidebar({ screen, go, username }) {
  const { state, isMobile } = useSidebar();
  if (isMobile) return null;
  const compact = state === 'collapsed';
  return (
    <Sidebar collapsible="icon" aria-label="Menú principal">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="FlashReply">
              <a {...linkTo('inicio', go)} aria-label="FlashReply · Inicio">
                <img src="/icon.svg" alt="" className="size-8 shrink-0" />
                <span className="grid leading-tight">
                  <strong className="font-semibold">FlashReply</strong>
                  <small className="text-xs text-muted-foreground">by @{AUTHOR}</small>
                </span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu className="gap-1.5">
            {PRIMARY.map(({ id, label, screens }) => {
              const Icon = sectionIcons[id];
              const active = screens.includes(screen);
              return <SidebarMenuItem key={id}>
                <SidebarMenuButton asChild isActive={active} tooltip={label} className="h-10 gap-3 px-3 font-medium">
                  <a {...linkTo(screens[0], go)} aria-label={label} aria-current={active ? 'location' : undefined}>
                    <Icon /><span>{label}</span>
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>;
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" isActive={screen === 'ajustes'} tooltip="Perfil y ajustes">
              <a {...linkTo('ajustes', go)} className="justify-center" aria-label="Perfil y ajustes" aria-current={screen === 'ajustes' ? 'page' : undefined}>
                {compact ? <CircleUserRound /> : <Profile username={username} />}
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function MoreMenu({ screen, go, username, open, setOpen, children }) {
  function navigate(id) {
    setOpen(false);
    go(id);
  }
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild>{children}</SheetTrigger>
    <SheetContent side="bottom" className="mx-auto max-h-[92dvh]! max-w-xl gap-4 overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <SheetHeader className="p-0">
        <SheetTitle>Más secciones</SheetTitle>
        <SheetDescription className="sr-only">Abre una sección de FlashReply o los ajustes de tu perfil.</SheetDescription>
      </SheetHeader>
      <nav aria-label="Más secciones" className="grid gap-4">
        {MORE.map(({ id, label, screens }) => (
          <section className="grid gap-1.5" key={id}>
            <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
            <div className={cn('grid gap-1.5', screens.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
              {screens.map((key) => {
                const Icon = ICONS[key];
                return <a key={key} {...linkTo(key, navigate)} aria-current={key === screen ? 'page' : undefined}
                  className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg bg-muted/60 px-1 py-2 text-center text-xs font-medium text-balance wrap-anywhere hover:bg-muted aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground">
                  <Icon className="size-[1.125rem] shrink-0" /><span>{tabLabel(key)}</span>
                </a>;
              })}
            </div>
          </section>
        ))}
      </nav>
      <a {...linkTo('ajustes', navigate)} className="flex items-center gap-3 border-t pt-3" aria-current={screen === 'ajustes' ? 'page' : undefined}>
        <Profile username={username} />
      </a>
    </SheetContent>
  </Sheet>;
}

export function BottomNav({ screen, go, jump, busy, username }) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  if (!isMobile) return null;
  const active = PRIMARY.find((g) => g.screens.includes(screen))?.id;
  const itemClass = 'flex h-13 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground aria-[current=location]:text-primary';
  return (
    <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t bg-card px-1 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] md:hidden">
      {MOBILE.map((id) => {
        if (id === 'nueva') return <QuickActions key={id} jump={jump} busy={busy} mobile />;
        if (id === 'mas') return <MoreMenu key={id} screen={screen} go={go} username={username} open={openMobile} setOpen={setOpenMobile}>
          <button type="button" aria-current={!MOBILE.includes(active) ? 'location' : undefined} className={itemClass}>
            <Ellipsis className="size-5" />Más
          </button>
        </MoreMenu>;
        const { label, screens } = PRIMARY.find((g) => g.id === id);
        const Icon = sectionIcons[id];
        return <a key={id} {...linkTo(screens[0], go)} aria-current={active === id ? 'location' : undefined} className={itemClass}>
          <Icon className="size-5" />{label}
        </a>;
      })}
    </nav>
  );
}

export function SubNav({ screen, go }) {
  const group = groupOf(screen);
  if (!group) return null;
  return <nav aria-label={group.label} className="workspace-subnav mb-4 flex rounded-xl bg-muted/60 p-1 md:w-fit md:max-w-full md:gap-1">
    {group.screens.map((id) => (
      <a key={id} {...linkTo(id, go)} aria-current={screen === id ? 'page' : undefined}
        className={cn('flex min-h-10 min-w-0 flex-1 items-center justify-center rounded-lg px-1 text-center text-xs font-medium text-balance hover:text-foreground sm:px-4 sm:text-sm md:flex-auto',
          screen === id ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground')}>
        {tabLabel(id)}
      </a>
    ))}
  </nav>;
}
