// Reglas para decidir a qué comentarios se puede responder en privado.
import { sentUsernames, isDone } from './store.js';

export { parseKeywords, matchesKeywords } from './keywords.js';

const WINDOW_MS = 7 * 24 * 3600 * 1000 - 30 * 60 * 1000; // 7 días menos 30 min de margen
export const isExpired = (timestamp, now = Date.now()) => now - new Date(timestamp).getTime() > WINDOW_MS;

export const isEligible = (c) => !c.expired && !c.alreadySent && !c.userAlreadySent && !c.duplicateUser;

// Respuesta pública: Meta no pone plazo y cada comentario recibe la suya; solo se evita responder dos veces.
export const isReplied = (entry) => entry?.publicReply === 'sent';
export const eligibleFor = (c, mode) => (mode === 'reply' ? !c.replied : c.eligible);

// Ordena por fecha y marca cada comentario. Del mismo usuario solo se toma el primero.
// Con mediaId, "ya recibió" cuenta solo los envíos de esa publicación.
// La API omite el campo `text` cuando el comentario es solo un GIF o sticker; no hay campo que lo indique.
export function annotateComments(comments, log, now = Date.now(), mediaId) {
  const sentUsers = sentUsernames(log, mediaId);
  const seen = new Set();
  return [...comments]
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
    .map((c) => {
      const user = (c.username || '').toLowerCase();
      const duplicateUser = Boolean(user) && seen.has(user);
      if (user) seen.add(user);
      const out = {
        ...c,
        expired: isExpired(c.timestamp, now),
        noText: !c.text || !c.text.trim(),
        mediaOnly: !('text' in c),
        alreadySent: isDone(log[c.id]),
        manual: log[c.id]?.status === 'manual' ? log[c.id].source || 'user' : null,
        userAlreadySent: sentUsers.has(user),
        duplicateUser,
        replied: isReplied(log[c.id]),
      };
      out.eligible = isEligible(out);
      return out;
    });
}
