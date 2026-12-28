// Secciones de la app, agrupadas por objetivo: qué responder, qué crear y qué medir.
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

export const GROUPS = [
  { id: 'responder', label: 'Responder', screens: ['dms', 'historias'] },
  { id: 'crear', label: 'Crear', screens: ['publicar', 'lanzamientos', 'calendario', 'cobros', 'networking', 'sellos', 'programadas', 'resubir', 'descargas'] },
  { id: 'promover', label: 'Anuncios', screens: ['promocionar', 'anuncios'] },
  { id: 'medir', label: 'Medir', screens: ['cuenta', 'publicaciones', 'comparar', 'fans'] },
];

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
  if (GROUPS.some((g) => g.id === legacy[0] && g.screens.includes(legacy[1]))) legacy.shift();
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

// Grupos del menú lateral que cerraste. Se guardan en el navegador; el de la pantalla actual siempre se ve abierto.
export function parseClosedGroups(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.filter((id) => GROUPS.some((g) => g.id === id)) : [];
  } catch {
    return [];
  }
}

export const toggleGroup = (closed, id) => (closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id]);

export const isGroupOpen = (closed, id, screen) => groupOf(screen)?.id === id || !closed.includes(id);
