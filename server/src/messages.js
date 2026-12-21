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

export const MODES = ['dm', 'reply']; // 'reply': solo responde en público, sin DM

// Acepta `template` (formato anterior) o `templates`. Devuelve { mode, templates, publicReplies, button } o { error }.
// En modo 'reply' basta con las respuestas públicas; el DM y el botón se ignoran.
export function parseMessages({ mode, template, templates, publicReplies, button } = {}) {
  const pub = clean(publicReplies);
  if (mode === 'reply') {
    if (!pub.length) return { error: 'La respuesta pública está vacía' };
    if (pub.length > MAX_VARIANTS) return { error: `Máximo ${MAX_VARIANTS} variantes` };
    if (pub.some((t) => t.length > LIMITS.publicReplies)) return { error: `La respuesta pública supera ${LIMITS.publicReplies} caracteres` };
    return { mode, templates: [], publicReplies: pub, button: null };
  }
  const dm = clean(templates ?? (template != null ? [template] : []));
  if (!dm.length) return { error: 'El mensaje está vacío' };
  if (dm.length > MAX_VARIANTS || pub.length > MAX_VARIANTS) return { error: `Máximo ${MAX_VARIANTS} variantes` };
  if (dm.some((t) => t.length > LIMITS.templates)) return { error: `El mensaje supera ${LIMITS.templates} caracteres` };
  if (pub.some((t) => t.length > LIMITS.publicReplies)) return { error: `La respuesta pública supera ${LIMITS.publicReplies} caracteres` };
  const btn = parseButton(button);
  if (btn.error) return btn;
  if (btn.button && dm.some((t) => t.length > LIMITS.buttonText)) return { error: `Con botón, el mensaje no puede superar ${LIMITS.buttonText} caracteres` };
  return { mode: 'dm', templates: dm, publicReplies: pub, button: btn.button };
}

// La vista previa y el envío usan las mismas variantes válidas.
export function draftMessages(prefs) {
  if (prefs.mode === 'reply') return parseMessages({ mode: 'reply', publicReplies: prefs.commentReplies });
  if (prefs.publicOn && !clean(prefs.publicReplies).length) {
    return { error: 'Escribe una respuesta pública o desactiva esa opción.' };
  }
  return parseMessages({
    mode: 'dm',
    templates: prefs.templates,
    publicReplies: prefs.publicOn ? prefs.publicReplies : [],
    button: prefs.buttonOn ? { title: prefs.buttonTitle, url: prefs.buttonUrl } : null,
  });
}
