// Secciones de FlashReply. Las rutas siguen perteneciendo a las pantallas.
// Sin React, para poder probarlo con node --test.

export const SCREENS = {
  inicio: 'Inicio',
  dms: 'Comentarios y DMs',
  historias: 'Historias',
  publicar: 'Publicar',
  lanzamientos: 'Sala de lanzamiento',
  calendario: 'Calendario',
  cobros: 'Cobros',
  networking: 'Networking',
  sellos: 'Sellos discográficos',
  programadas: 'Programadas',
  resubir: 'Resubir reels',
  descargas: 'Páginas de descarga',
  cuenta: 'Tu cuenta',
  publicaciones: 'Publicaciones',
  comparar: 'Comparar cuentas',
  fans: 'Fans',
  promocionar: 'Promocionar',
  anuncios: 'Mis anuncios',
  ajustes: 'Ajustes',
};

// El primer destino de cada sección se abre desde la barra principal.
export const GROUPS = [
  { id: 'contenido', label: 'Contenido', screens: ['publicar', 'programadas'] },
  { id: 'lanzamientos', label: 'Lanzamientos', screens: ['lanzamientos', 'descargas'] },
  { id: 'agenda', label: 'Agenda', screens: ['calendario', 'cobros'] },
  { id: 'contactos', label: 'Contactos', screens: ['networking', 'sellos', 'fans'] },
  { id: 'automatizaciones', label: 'Automatizaciones', screens: ['dms', 'historias', 'resubir'] },
  { id: 'anuncios', label: 'Anuncios', screens: ['anuncios', 'promocionar'] },
  { id: 'estadisticas', label: 'Estadísticas', screens: ['cuenta', 'publicaciones', 'comparar'] },
];

export const PRIMARY = [{ id: 'inicio', label: SCREENS.inicio, screens: ['inicio'] }, ...GROUPS];
export const MOBILE = ['inicio', 'agenda', 'nueva', 'contenido', 'mas'];
export const MORE = GROUPS.filter((group) => !MOBILE.includes(group.id));

const shortNames = {
  publicar: 'Publicar y borradores', programadas: 'Programadas e historial',
  lanzamientos: 'Sala de lanzamiento', descargas: 'Descargas', sellos: 'Sellos',
  dms: 'Comentarios y DMs', resubir: 'Resubir reels', comparar: 'Comparar',
};
export const tabLabel = (screen) => shortNames[screen] || SCREENS[screen];

const previousGroups = {
  crear: ['publicar', 'lanzamientos', 'calendario', 'cobros', 'networking', 'sellos', 'programadas', 'resubir', 'descargas'],
  responder: ['dms', 'historias'], promover: ['promocionar', 'anuncios'], medir: ['cuenta', 'publicaciones', 'comparar', 'fans'],
};

export const DEFAULT_SCREEN = 'inicio';

// Grupo al que pertenece una pantalla (null para Inicio y Ajustes).
export const groupOf = (screen) => GROUPS.find((g) => g.screens.includes(screen)) || null;

const hasDetail = (screen, id) => (screen === 'networking' || screen === 'sellos' || screen === 'lanzamientos') && !!id && /^[a-zA-Z0-9_-]+$/.test(id);

export function pathFor(screen, id) {
  if (screen === DEFAULT_SCREEN || !Object.hasOwn(SCREENS, screen)) return '/';
  return hasDetail(screen, id) ? `/${screen}/${id}` : `/${screen}`;
}

// Los marcadores antiguos pueden incluir una ficha o el grupo, como #/crear/publicar.
export function routeFromLocation({ pathname = '/', search = '', hash = '' }) {
  const [fragment, ...queryParts] = hash.slice(1).split('?');
  const query = queryParts.join('?');
  const legacy = fragment.replace(/^\//, '').split('/');
  if (Object.hasOwn(previousGroups, legacy[0]) && previousGroups[legacy[0]].includes(legacy[1])) legacy.shift();
  const fromHash = hash.startsWith('#/') || Object.hasOwn(SCREENS, legacy[0]);
  const [name, id] = fromHash ? legacy : pathname.slice(1).split('/');
  const screen = Object.hasOwn(SCREENS, name) ? name : DEFAULT_SCREEN;
  const target = hasDetail(screen, id) ? { id, key: id } : null;
  const path = pathFor(screen, id);
  const params = fromHash && query ? search + (search ? '&' : '?') + query : search;
  return { screen, target, url: path + params + (fromHash ? '' : hash) };
}

export const currentAddress = () => window.location.pathname + window.location.search + window.location.hash;

// Reemplaza la dirección antigua sin añadir una parada extra al pulsar Atrás.
export function normalizeAddress() {
  const route = routeFromLocation(window.location);
  if (route.url !== currentAddress()) window.history.replaceState(window.history.state, '', route.url);
  return route;
}

// Los clics normales conservan la sesión de la aplicación. Abrir en otra pestaña sigue siendo nativo.
export function linkTo(screen, go) {
  return {
    href: pathFor(screen),
    onClick(event) {
      if (!go || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      go(screen);
    },
  };
}
