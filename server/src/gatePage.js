// HTML de la página pública de descarga (/:code). Va sin React ni dependencias para que cargue
// rápido en el navegador de Instagram, que es donde la abre la gente desde el DM.
import { randomBytes } from 'node:crypto';
import { initGateFlow } from './gateFlow.js';
import { gateStyle } from './gateStyle.js';

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const consentText = (artist, source) =>
  `Acepto que ${artist || 'el artista'} guarde estos datos para avisarme de nuevos lanzamientos.${source ? ' También guardará la publicación de origen del enlace para medir su rendimiento.' : ''} Puedo pedir que los borren cuando quiera.`;

const ACTION_LABELS = {
  comment: 'Comentar en SoundCloud',
  like: 'Dar like',
  repost: 'Repostear',
  follow: 'Seguir',
};

// Nombres cortos de cada acción para la conexión con SoundCloud.
const SHORT = { comment: 'Comentar', like: 'Like', repost: 'Repost', follow: 'Seguir' };
const listEs = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0] || '');

// Lo que se le muestra al fan al volver de SoundCloud: corto, el detalle va en la lista de acciones.
function resultMessage(result) {
  if (!result) return '';
  if (result.status === 'cancelado') return '<p class="error" role="alert">No se conectó SoundCloud. Puedes intentarlo de nuevo.</p>';
  if (result.status === 'error') return '<p class="error" role="alert">SoundCloud no respondió. Prueba de nuevo en un momento.</p>';
  if (result.status !== 'ok') return '';
  const lower = (xs) => xs.map((a) => SHORT[a].toLowerCase());
  return `<div class="done" role="status"><b>¡Gracias por el apoyo!</b>${result.done.length ? `<span>Hecho en SoundCloud: ${esc(listEs(lower(result.done)))}.</span>` : ''}${result.failed.length ? `<span class="muted">No se pudo: ${esc(listEs(lower(result.failed)))}.</span>` : ''}</div>`;
}

const paths = {
  next: 'M4 12h16m-7-7 7 7-7 7',
  like: 'M12 21 3 12a5.7 5.7 0 0 1 8-8l1 1 1-1a5.7 5.7 0 0 1 8 8Z',
  comment: 'M21 12a9 9 0 0 1-13 8l-6 2 2-6a9 9 0 1 1 17-4Z',
  follow: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8.5 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8M19 8v6m-3-3h6',
  repost: 'M3 12V9a3 3 0 0 1 3-3h14m-4-4 4 4-4 4m5 2v3a3 3 0 0 1-3 3H4m4 4-4-4 4-4',
  track: 'M9 17V5l12-2v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0m12-2a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  // Eslabón (conectar la cuenta).
  connect: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
};
const icon = key => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;

function playerUrl(trackUrl) {
  try {
    if (new URL(trackUrl).hostname !== 'soundcloud.com') return '';
  } catch {
    return '';
  }
  const p = new URLSearchParams({ url: trackUrl, color: '#bd491c', auto_play: 'false', hide_related: 'true', show_comments: 'true', show_user: 'true', show_reposts: 'false', visual: 'false' });
  return `https://w.soundcloud.com/player/?${p}`;
}

export function pageHeaders(nonce) {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    // form-action no se limita: el formulario termina en una redirección al enlace de descarga (otro dominio).
    'Content-Security-Policy': [
      "default-src 'none'",
      'img-src https: data:',
      `style-src 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}'`,
      'frame-src https://w.soundcloud.com',
      "connect-src 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  };
}

export const newNonce = () => randomBytes(16).toString('base64');

// `soundcloud`: la conexión con la API está configurada. `locked`: la página exige conectarla y este fan
// aún no tiene permiso. `result`: el regreso desde SoundCloud ({status, done, failed, unlock}).
export function renderGatePage(gate, { nonce, error = '', values = {}, base = '', soundcloud = false, locked = false, emailDone = false, result = null } = {}) {
  const artist = gate.artist || '';
  const order = ['comment', 'like', 'repost', 'follow'];
  // Con la API, «Seguir» funciona aunque el enlace sea corto (el artista sale del tema).
  const apiSteps = soundcloud ? order.filter((a) => gate.steps?.[a]) : [];
  const required = Boolean(gate.requireSoundcloud && soundcloud);
  const steps = required ? [] : order.filter((a) => gate.steps?.[a] && (a !== 'follow' || gate.followUrl));
  const hasSteps = steps.length > 0 || apiSteps.length > 0 || required;
  const returned = result?.status === 'ok';
  const done = returned ? result.done : [];
  const failed = returned ? result.failed : [];
  const urlFor = (a) => (a === 'follow' ? gate.followUrl : gate.soundcloudUrl);
  const label = (a) => (a === 'follow' && artist ? `Seguir a ${artist}` : ACTION_LABELS[a]);
  // `emailDone`: ya dejó su correo antes de conectar SoundCloud (ver gateRoutes); no se vuelve a pedir.
  const askEmail = Boolean(gate.askEmail) && !emailDone;
  const panelCount = 1 + Number(hasSteps) + Number(askEmail);
  const player = gate.showPlayer ? playerUrl(gate.soundcloudUrl) : '';
  const prompt = (steps.includes('comment') && gate.commentPrompt) || 'Si te gustó el tema, puedes apoyarlo en SoundCloud.';
  const accent = /^#[0-9a-f]{6}$/i.test(gate.accent || '') ? gate.accent : '';
  const luminance = accent && [1, 3, 5].reduce((sum, i, index) => {
    const v = parseInt(accent.slice(i, i + 2), 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][index] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
  const custom = accent ? `.primary,.primary:hover,.primary:disabled{background:${accent};color:${luminance > .179 ? '#000' : '#fff'}}.bars .active{background:${accent}}` : '';
  const description = gate.description || (artist ? `Descarga gratis de ${artist}` : 'Descarga gratis');
  const pageUrl = base ? `${base}/${gate.code}` : '';

  const button = (a) =>
    `<a href="${esc(urlFor(a))}" target="_blank" rel="noopener" data-action="${a}"${done.includes(a) ? ' data-opened="true"' : ''}>${icon(a)}<span>${esc(label(a))}</span><small>${done.includes(a) ? 'Hecho' : 'Abrir ↗'}</small></a>`;
  const commentBox = apiSteps.includes('comment')
    ? `<label>Comentario<textarea name="comment" maxlength="300" rows="2" placeholder="${esc(gate.commentPrompt || 'Escribe algo sobre el tema')}">${esc(values.comment)}</textarea></label>`
    : '';
  // Si la página pide el correo, al conectar también se guarda el usuario de SoundCloud en su ficha.
  const askEmailOnce = Boolean(gate.askEmail);
  const short = (a) => (a === 'follow' && artist ? `Seguir a ${artist}` : SHORT[a]);
  // Al volver: cada acción con su resultado. Antes: la lista (si la página lo exige) o casillas para elegir.
  const state = (a) => (done.includes(a) ? ' class="ok"' : failed.includes(a) ? ' class="no"' : '');
  const item = (a) => `<li${state(a)}>${icon(a)}<span>${esc(short(a))}</span></li>`;
  const chip = (a) => `<label class="chip">${icon(a)}<span>${esc(short(a))}</span><input type="checkbox" name="do" value="${a}"${!returned || failed.includes(a) ? ' checked' : ''}></label>`;
  const retry = returned && failed.length > 0;
  const connect = apiSteps.length || required
    ? `<div class="connect">
        ${required || (returned && !retry) ? `<ul class="todo">${apiSteps.map(item).join('')}</ul>` : `<div class="todo">${apiSteps.map(chip).join('')}</div>`}
        ${returned && !retry ? '' : `${commentBox}
        <button type="submit" class="${returned ? 'secondary' : 'primary'}" formaction="/${esc(gate.code)}/soundcloud" data-connect>${icon('connect')} ${retry ? 'Reintentar en SoundCloud' : required ? 'Conectar con SoundCloud' : 'Hacerlo con SoundCloud'}</button>
        <p class="note">Solo se usa una vez. No guardamos acceso a tu cuenta${askEmailOnce ? '; sí tu usuario, junto a tu correo' : ''}.</p>`}
      </div>`
    : '';
  const supportLead = returned && required ? 'Ya desbloqueaste la descarga.' : required ? 'Conecta SoundCloud para desbloquear la descarga gratis.' : prompt;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${esc(gate.title)}${artist ? ` · ${esc(artist)}` : ''}</title>
<meta property="og:type" content="music.song">
<meta property="og:title" content="${esc(gate.title)}">
<meta property="og:description" content="${esc(description)}">
${gate.artworkUrl ? `<meta property="og:image" content="${esc(gate.artworkUrl)}">` : ''}
${pageUrl ? `<meta property="og:url" content="${esc(pageUrl)}">` : ''}
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<style nonce="${nonce}">${gateStyle}${custom}</style>
</head>
<body>
${gate.artworkUrl ? `<div class="backdrop" aria-hidden="true"><img src="${esc(gate.artworkUrl)}" alt="" decoding="async"></div>` : ''}
<main>
<div class="layout">
  <div>
    <div class="info">
      <div class="cover"><div class="vinyl" aria-hidden="true"></div>${gate.artworkUrl ? `<img src="${esc(gate.artworkUrl)}" alt="" width="500" height="500">` : ''}</div>
      <div><h1>${esc(gate.title)}</h1>${artist ? `<p class="artist">${esc(artist)}</p>` : ''}</div>
    </div>
    ${gate.description ? `<p class="note">${esc(gate.description)}</p>` : ''}
    ${player ? `<iframe class="player" title="Escuchar en SoundCloud" src="${esc(player)}" allow="autoplay"></iframe>` : ''}
  </div>
  <form method="post" action="/${esc(gate.code)}/download" id="dlform" data-code="${esc(gate.code)}"${result?.status === 'ok' && !locked ? ' data-start="last"' : ''}>
    <div id="progress" class="js">
      <span id="counter" aria-live="polite"></span>
      <span class="bars" aria-hidden="true">${'<i></i>'.repeat(panelCount)}</span>
    </div>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : resultMessage(result)}
    ${result?.unlock ? `<input type="hidden" name="unlock" value="${esc(result.unlock)}">` : ''}
    ${askEmail ? `<section data-step>
      <h2 tabindex="-1">Descarga gratis</h2>
      <input type="hidden" name="sourceMediaId" value="${esc(values.sourceMediaId)}">
      <input type="hidden" name="attemptId" value="${esc(values.attemptId)}">
      <p class="lead">Deja tu correo para descargar y recibir los próximos lanzamientos.</p>
      <label>Correo electrónico<input type="email" name="email" required autocomplete="email" inputmode="email" maxlength="254" placeholder="tu@correo.com" value="${esc(values.email)}"></label>
      <label class="consent"><input type="checkbox" name="consent" value="1" required${values.consent ? ' checked' : ''}><span>${esc(consentText(artist, values.sourceMediaId))}</span></label>
      <button type="button" class="primary js" data-next data-needs-email>Continuar ${icon('next')}</button>
    </section>` : ''}
    ${hasSteps ? `<section data-step>
      <h2 tabindex="-1">Apoya ${artist ? 'a ' + esc(artist) : 'al artista'}</h2>
      <p class="lead">${esc(supportLead)}</p>
      ${connect}
      ${steps.length ? `${connect ? '<p class="or">O ábrelo tú en SoundCloud:</p>' : ''}<div class="actions">${steps.map(button).join('')}</div>
      <p class="note">Estos pasos son opcionales. SoundCloud se abre en otra pestaña. Vuelve aquí para descargar.</p>` : ''}
      ${locked ? '' : connect && !returned
        ? '<button type="button" class="plain js" data-next>Ir a la descarga sin conectar</button>'
        : `<button type="button" class="primary js" data-next>Ir a la descarga ${icon('next')}</button>`}
    </section>` : ''}
    ${locked ? `<section data-step>
      <h2 tabindex="-1">Descarga bloqueada</h2>
      <p class="lead">Conecta tu cuenta de SoundCloud en el paso anterior para desbloquearla.</p>
      <div class="track">${icon('lock')}<span>${esc(gate.title)}</span></div>
    </section>` : `<section data-step>
      <h2 tabindex="-1">Tu descarga está lista</h2>
      <p class="lead">Gracias por escuchar. El botón abre el archivo del tema.</p>
      <div class="track">${icon('track')}<span>${esc(gate.title)}</span></div>
      <button class="primary" type="submit">${icon('download')} ${esc(gate.buttonLabel || 'Descargar')}</button>
    </section>`}
    <button class="plain js" id="back" type="button">← Volver</button>
  </form>
  <p class="note"><a href="/privacidad" target="_blank" rel="noreferrer">Privacidad</a> · <a href="/eliminar-datos" target="_blank" rel="noreferrer">Eliminar mis datos</a></p>
</div>
</main>
<script nonce="${nonce}">(${initGateFlow.toString()})();</script>
</body>
</html>`;
}

export function renderGone({ nonce, title = 'Esta descarga ya no está disponible' } = {}) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style nonce="${nonce}">body{margin:0;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:Canvas;color:CanvasText;padding:24px;text-align:center}p{opacity:.7}</style></head>
<body><main><h1>${esc(title)}</h1><p>Puede que el enlace esté mal escrito o que la página se haya pausado.</p></main></body></html>`;
}
