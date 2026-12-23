// Secciones de la app, agrupadas por objetivo: qué responder, qué crear y qué medir.
// Sin React, para poder probarlo con node --test.

export const SCREENS = {
  inicio: 'Inicio',
  dms: 'Comentarios y DMs',
  historias: 'Historias',
  publicar: 'Publicar',
  calendario: 'Calendario',
  networking: 'Networking',
  sellos: 'Sellos discográficos',
  programadas: 'Programadas',
  resubir: 'Resubir reels',
  descargas: 'Páginas de descarga',
  cuenta: 'Tu cuenta',
  publicaciones: 'Publicaciones',
  comparar: 'Comparar cuentas',
  fans: 'Fans',
  ajustes: 'Ajustes',
};

export const GROUPS = [
  { id: 'responder', label: 'Responder', screens: ['dms', 'historias'] },
  { id: 'crear', label: 'Crear', screens: ['publicar', 'calendario', 'networking', 'sellos', 'programadas', 'resubir', 'descargas'] },
  { id: 'medir', label: 'Medir', screens: ['cuenta', 'publicaciones', 'comparar', 'fans'] },
];

export const DEFAULT_SCREEN = 'inicio';

// Grupo al que pertenece una pantalla (null para Inicio y Ajustes).
export const groupOf = (screen) => GROUPS.find((g) => g.screens.includes(screen)) || null;

// La pantalla va en la dirección (#/publicar) para que recargar o el botón Atrás del celular no te devuelvan al inicio.
export function screenFromHash(hash) {
  const id = String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return Object.hasOwn(SCREENS, id) ? id : DEFAULT_SCREEN;
}

export const hashFor = (screen) => (screen === DEFAULT_SCREEN ? '#/' : `#/${screen}`);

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
