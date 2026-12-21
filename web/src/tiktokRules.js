// Reglas de TikTok que la pantalla revisa antes de dejar publicar (el servidor las revisa de nuevo).
export const MAX_TITLE = 2200;

// Lo que impide publicar, según TikTok y lo que eligió la persona.
export function tiktokProblems({ video, privacy, disclose, yourBrand, branded, title, maxDuration }) {
  const problems = [];
  if (video?.status === 'error') problems.push(video.error);
  if (video?.duration && maxDuration && video.duration > maxDuration + 0.5) {
    problems.push(`El video dura ${Math.round(video.duration)} s y tu cuenta de TikTok permite hasta ${maxDuration} s.`);
  }
  if (title.length > MAX_TITLE) problems.push(`La descripción tiene ${title.length} caracteres (máximo ${MAX_TITLE}).`);
  if (disclose && !yourBrand && !branded) problems.push('Indica si el video te promociona a ti, a un tercero o a ambos.');
  if (branded && privacy === 'SELF_ONLY') problems.push('El contenido de marca no puede ser privado: elige otra privacidad o quita «Contenido de marca».');
  return problems;
}

