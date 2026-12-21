export { draftMessages } from '../../server/src/messages.js';
import { parseKeywords } from '../../server/src/keywords.js';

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
