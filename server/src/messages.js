// Variantes de mensaje (DM y respuesta pública) y su validación.

export const fillTemplate = (template, username) => template.replaceAll('{username}', username || '');

// Una variante al azar, para que no salgan todos los mensajes iguales.
export const pickVariant = (list, rand = Math.random) => list[Math.floor(rand() * list.length)];

const LIMITS = { templates: 1000, publicReplies: 300, buttonText: 640, buttonTitle: 20 };
const MAX_VARIANTS = 10;

function clean(list) {
  return (Array.isArray(list) ? list : []).filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim());
}

function parseButton(button) {
  if (!button) return { button: null };
  const title = String(button.title ?? '').trim();
  const url = String(button.url ?? '').trim();
  if (!title) return { error: 'El botón necesita un título' };
  if (title.length > LIMITS.buttonTitle) return { error: `El título del botón supera ${LIMITS.buttonTitle} caracteres` };
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { error: 'La URL del botón no es válida' };
  }
  if (parsed.protocol !== 'https:') return { error: 'La URL del botón debe empezar con https://' };
  return { button: { title, url: parsed.href } };
}

// Acepta `template` (formato anterior) o `templates`. Devuelve { templates, publicReplies, button } o { error }.
export function parseMessages({ template, templates, publicReplies, button } = {}) {
  const dm = clean(templates ?? (template != null ? [template] : []));
  const pub = clean(publicReplies);
  if (!dm.length) return { error: 'El mensaje está vacío' };
  if (dm.length > MAX_VARIANTS || pub.length > MAX_VARIANTS) return { error: `Máximo ${MAX_VARIANTS} variantes` };
  if (dm.some((t) => t.length > LIMITS.templates)) return { error: `El mensaje supera ${LIMITS.templates} caracteres` };
  if (pub.some((t) => t.length > LIMITS.publicReplies)) return { error: `La respuesta pública supera ${LIMITS.publicReplies} caracteres` };
  const btn = parseButton(button);
  if (btn.error) return btn;
  if (btn.button && dm.some((t) => t.length > LIMITS.buttonText)) return { error: `Con botón, el mensaje no puede superar ${LIMITS.buttonText} caracteres` };
  return { templates: dm, publicReplies: pub, button: btn.button };
}
