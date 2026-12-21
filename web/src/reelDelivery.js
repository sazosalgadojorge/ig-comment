import { parseMessages } from '../../server/src/messages.js';
import { parseKeywords } from '../../server/src/keywords.js';

// La vista previa y el envío usan las mismas variantes válidas.
export function draftMessages(prefs) {
  if (prefs.mode === 'reply') return parseMessages({ mode: 'reply', publicReplies: prefs.commentReplies });
  if (prefs.publicOn && !prefs.publicReplies.some((text) => text.trim())) {
    return { error: 'Escribe una respuesta pública o desactiva esa opción.' };
  }
  return parseMessages({
    mode: 'dm',
    templates: prefs.templates,
    publicReplies: prefs.publicOn ? prefs.publicReplies : [],
    button: prefs.buttonOn ? { title: prefs.buttonTitle, url: prefs.buttonUrl } : null,
  });
}

// Pasar de prueba a real conserva exactamente la regla que se probó, aunque haya cambiado el borrador.
export function testedRule(auto) {
  const { mediaId, mode, templates, publicReplies, button, keywords, includeMedia, intervalMs } = auto;
  return { mediaId, mode, templates, publicReplies, button, keywords, includeMedia, intervalMin: intervalMs / 60000 };
}

export function audience(rule) {
  const words = parseKeywords(rule.keywords);
  const text = words.length ? `Comentarios con «${words.join('», «')}»` : 'Todos los comentarios con texto';
  return text + (rule.includeMedia ? ' y cualquier GIF o sticker' : '');
}
