// Filtro por palabra clave. Sin dependencias de Node: también lo usa el frontend.

const normalize = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export const parseKeywords = (input) =>
  (Array.isArray(input) ? input : String(input ?? '').split(','))
    .map((k) => normalize(String(k).trim()))
    .filter(Boolean);

// Filtro tipo "palabra clave": contiene alguna, sin importar mayúsculas ni tildes.
// Los comentarios sin texto (GIF/sticker) dependen solo de `includeMedia`.
export function matchesKeywords(c, keywords, includeMedia = true) {
  if (!c.text || !c.text.trim()) return includeMedia;
  const words = parseKeywords(keywords);
  if (!words.length) return true;
  const text = normalize(c.text);
  return words.some((w) => text.includes(w));
}
