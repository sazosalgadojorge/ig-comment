// HTML de la página pública de descarga (/d/:slug). Va sin React ni dependencias para que cargue
// rápido en el navegador de Instagram, que es donde la abre la gente desde el DM.
import { randomBytes } from 'node:crypto';

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const consentText = (artist) =>
  `Acepto que ${artist || 'el artista'} guarde estos datos para avisarme de nuevos lanzamientos. Puedo pedir que los borren cuando quiera.`;

const ACTION_LABELS = {
  comment: 'Comentar en SoundCloud',
  like: 'Dar like',
  repost: 'Repostear',
  follow: 'Seguir',
};

function playerUrl(trackUrl) {
  try {
    if (new URL(trackUrl).hostname !== 'soundcloud.com') return '';
  } catch {
    return '';
  }
  const p = new URLSearchParams({ url: trackUrl, color: '#b85a3c', auto_play: 'false', hide_related: 'true', show_comments: 'true', show_user: 'true', show_reposts: 'false', visual: 'false' });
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

export function renderGatePage(gate, { nonce, error = '', values = {}, base = '' } = {}) {
  const artist = gate.artist || '';
  const steps = ['comment', 'like', 'repost', 'follow'].filter((a) => gate.steps?.[a] && (a !== 'follow' || gate.followUrl));
  const hasSteps = steps.length > 0;
  const urlFor = (a) => (a === 'follow' ? gate.followUrl : gate.soundcloudUrl);
  const label = (a) => (a === 'follow' && artist ? `Seguir a ${artist}` : ACTION_LABELS[a]);
  const secondary = steps.filter((a) => a !== 'comment');
  const player = gate.showPlayer ? playerUrl(gate.soundcloudUrl) : '';
  const prompt = gate.commentPrompt || 'Déjame un comentario con lo que te pareció. Los leo todos.';
  const description = gate.description || (artist ? `Descarga gratis de ${artist}` : 'Descarga gratis');
  const pageUrl = base ? `${base}/d/${gate.slug}` : '';
  const filled = Boolean(values.email || values.instagram || values.soundcloud);

  const button = (a, cls) =>
    `<a class="${cls}" href="${esc(urlFor(a))}" target="_blank" rel="noopener" data-action="${a}"><span>${esc(label(a))}</span><i aria-hidden="true">↗</i></a>`;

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
<style nonce="${nonce}">
:root{color-scheme:light dark;--bg:#f5f4ee;--card:#fdfcf8;--text:#1f1e1d;--muted:#6b6963;--border:#e3e0d5;--accent:#b85a3c;--accent-2:#9c4730;--soft:#f6e4db;--ok:#3b7a4f;--sc:#ff5500;--danger:#b3261e;--danger-soft:#fbe9e7}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1c1c1a;--text:#ecece7;--muted:#9c9a92;--border:#2e2d2a;--accent:#d97757;--accent-2:#e3896b;--soft:#3a2820;--ok:#8cc79f;--danger:#f2a49b;--danger-soft:#3a2220}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:480px;margin:0 auto;padding:20px 16px 48px}
.hero{display:flex;gap:14px;align-items:center;margin:4px 0 16px}
.hero img{width:96px;height:96px;border-radius:12px;object-fit:cover;flex:none;background:var(--border)}
.hero h1{font:600 22px/1.2 ui-serif,Georgia,serif;margin:0 0 4px;overflow-wrap:anywhere}
.hero p{margin:0;color:var(--muted);font-size:14px}
.player{width:100%;height:166px;border:0;border-radius:12px;display:block;margin:0 0 16px}
.step{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:18px;margin:0 0 12px;transition:border-color .2s}
.step h2{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0 0 6px;display:flex;gap:8px;align-items:center}
.step h2 b{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--accent);color:#fff;font-size:12px;letter-spacing:0}
.step .lead{margin:0 0 14px;font-size:15px}
.sc{display:flex;justify-content:center;align-items:center;gap:8px;width:100%;padding:15px 16px;border-radius:12px;background:var(--sc);color:#fff;font-weight:650;font-size:17px;text-decoration:none;min-height:52px}
.sc:active{transform:translateY(1px)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.chip{flex:1 1 auto;display:flex;justify-content:center;align-items:center;gap:6px;padding:11px 12px;border-radius:10px;border:1px solid var(--border);color:var(--text);text-decoration:none;font-weight:550;font-size:15px;min-height:44px}
.chip i,.sc i{font-style:normal;opacity:.8}
.chip[data-done]{border-color:var(--ok);color:var(--ok)}
[data-done] i{display:none}
[data-done]::after{content:'✓';font-weight:700}
.sc[data-done]{background:var(--ok)}
.thanks{display:none;margin:12px 0 0;color:var(--ok);font-weight:600}
.step1-done .thanks{display:block}
.step1-done #s2{border-color:var(--accent);box-shadow:0 0 0 3px var(--soft)}
details{margin:0 0 14px;border:1px solid var(--border);border-radius:12px;padding:10px 12px}
details[open]{padding-bottom:12px}
summary{cursor:pointer;font-weight:550;font-size:15px}
label{display:block;font-size:14px;margin:10px 0 0;color:var(--muted)}
input[type=email],input[type=text]{display:block;width:100%;margin-top:4px;padding:11px 12px;font:inherit;font-size:16px;color:var(--text);background:var(--bg);border:1px solid var(--border);border-radius:10px}
input:focus{outline:2px solid var(--accent);outline-offset:1px}
.consent{display:flex;gap:10px;align-items:flex-start;color:var(--text);font-size:13px;line-height:1.4;margin-top:12px}
.consent input{margin-top:2px;width:18px;height:18px;flex:none;accent-color:var(--accent)}
.dl{display:block;width:100%;padding:15px 16px;border:0;border-radius:12px;background:var(--accent);color:#fff;font:inherit;font-weight:650;font-size:17px;line-height:1.2;cursor:pointer;min-height:52px}
.dl:hover{background:var(--accent-2)}
.error{background:var(--danger-soft);color:var(--danger);padding:10px 12px;border-radius:10px;margin:0 0 12px;font-size:14px}
.hint{color:var(--muted);font-size:13px;margin:10px 0 0;text-align:center}
footer{color:var(--muted);font-size:12px;text-align:center;margin-top:20px}
</style>
</head>
<body>
<main>
<header class="hero">
${gate.artworkUrl ? `<img src="${esc(gate.artworkUrl)}" alt="" width="96" height="96">` : ''}
<div><h1>${esc(gate.title)}</h1><p>${esc(description)}</p></div>
</header>
${player ? `<iframe class="player" title="Escuchar en SoundCloud" src="${esc(player)}" loading="lazy" allow="autoplay"></iframe>` : ''}
${hasSteps ? `<section class="step" id="s1" aria-labelledby="s1t">
<h2 id="s1t"><b>1</b> Pasa por SoundCloud</h2>
<p class="lead">${esc(prompt)}</p>
${steps.includes('comment') ? button('comment', 'sc') : ''}
${secondary.length ? `<div class="chips">${secondary.map((a) => button(a, 'chip')).join('')}</div>` : ''}
<p class="thanks" role="status">¡Gracias! Ahora baja tu descarga 👇</p>
</section>` : ''}
<section class="step" id="s2" aria-labelledby="s2t">
<h2 id="s2t">${hasSteps ? '<b>2</b> ' : ''}Descarga</h2>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/d/${esc(gate.slug)}/download" id="dlform">
${gate.askEmail ? `<details${filled || error ? ' open' : ''}>
<summary>Avísame de nuevos remixes (opcional)</summary>
<label>Correo<input type="email" name="email" autocomplete="email" inputmode="email" maxlength="254" value="${esc(values.email)}"></label>
<label>Tu Instagram<input type="text" name="instagram" autocomplete="off" autocapitalize="none" maxlength="60" placeholder="${esc(values.igHint || '@usuario')}" value="${esc(values.instagram)}"${values.igHint ? ` data-hint="${esc(values.igHint)}"` : ''}></label>
<label>Tu SoundCloud<input type="text" name="soundcloud" autocomplete="off" autocapitalize="none" maxlength="120" placeholder="usuario o enlace a tu perfil" value="${esc(values.soundcloud)}"></label>
<label class="consent"><input type="checkbox" name="consent" value="1"${values.consent ? ' checked' : ''}${filled ? ' required' : ''}><span>${esc(consentText(artist))}</span></label>
</details>` : ''}
<button class="dl" type="submit">Descargar</button>
</form>
${hasSteps ? '<p class="hint">La descarga es gratis. Pasar por SoundCloud es la mejor forma de apoyar.</p>' : ''}
</section>
<footer>${artist ? esc(artist) : ''}</footer>
</main>
<script nonce="${nonce}">
(function(){
var slug=${JSON.stringify(gate.slug).replace(/</g, '\\u003c')};
var key='fr-gate-'+slug,done={};
try{done=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch(e){}
function mark(a){var el=document.querySelector('[data-action="'+a+'"]');if(el)el.setAttribute('data-done','');document.body.classList.add('step1-done')}
Object.keys(done).forEach(mark);
document.querySelectorAll('[data-action]').forEach(function(el){el.addEventListener('click',function(){
var a=el.getAttribute('data-action');
if(!done[a]){done[a]=1;try{localStorage.setItem(key,JSON.stringify(done))}catch(e){}
var u='/d/'+encodeURIComponent(slug)+'/click/'+a;
if(navigator.sendBeacon)navigator.sendBeacon(u);else fetch(u,{method:'POST',keepalive:true}).catch(function(){})}
mark(a)})});
var f=document.getElementById('dlform');if(!f)return;
var fields=f.querySelectorAll('input[name=email],input[name=instagram],input[name=soundcloud]'),c=f.querySelector('input[name=consent]');
function sync(){if(!c)return;var any=false;fields.forEach(function(i){if(i.value.trim())any=true});c.required=any}
// El usuario que vino en el enlace del DM se escribe recién cuando la persona empieza a dejar sus datos,
// para que tocar «Descargar» sin llenar nada nunca pida aceptar la casilla.
var ig=f.querySelector('input[name=instagram]');
function useHint(){if(ig&&ig.getAttribute('data-hint')&&!ig.value){ig.value=ig.getAttribute('data-hint')}if(ig)ig.removeAttribute('data-hint')}
fields.forEach(function(i){i.addEventListener('input',function(){if(i!==ig&&i.value.trim())useHint();sync()})});sync();
})();
</script>
</body>
</html>`;
}

export function renderGone({ nonce, title = 'Esta descarga ya no está disponible' } = {}) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style nonce="${nonce}">body{margin:0;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:Canvas;color:CanvasText;padding:24px;text-align:center}p{opacity:.7}</style></head>
<body><main><h1>${esc(title)}</h1><p>Puede que el enlace esté mal escrito o que la página se haya pausado.</p></main></body></html>`;
}
