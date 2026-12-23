// Campos comunes al formulario y a la validación del servidor.
export const roles = ['Productor', 'DJ', 'Artista', 'Vocalista', 'Manager', 'Sello', 'Promotor', 'Otro'];
export const stages = ['Por contactar', 'Contactado', 'En conversación', 'Colaboración', 'En pausa'];
export const demoPolicies = ['Sin confirmar', 'Acepta demos', 'Solo por invitación', 'Recepción cerrada'];
export const limits = {
  tags: 300, name: 120, company: 120, genre: 120, city: 100, country: 80, instagram: 120,
  email: 254, phone: 40, link: 600, notes: 4000,
  arContact: 120, demoUrl: 600, requirements: 2000,
};
