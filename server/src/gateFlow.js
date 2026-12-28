// Se incluye en la página pública con el nonce de la respuesta, sin dependencias externas.
export function initGateFlow() {
  const form = document.getElementById('dlform');
  const panels = [...form.querySelectorAll('[data-step]')];
  const progress = document.getElementById('progress');
  const counter = document.getElementById('counter');
  const back = document.getElementById('back');
  const consent = form.elements.consent;
  const fields = [...form.querySelectorAll('input[type=email], input[type=text]')];
  const email = form.elements.email;
  const links = [...form.querySelectorAll('a[data-action]')];
  const key = 'fr-gate-' + form.dataset.code;
  let current = 0;
  // Si la carátula no carga, se quitan ella y el fondo hecho con ella.
  for (const img of document.querySelectorAll('.cover img, .backdrop img')) {
    img.addEventListener('error', () => img.remove());
    if (img.complete && !img.naturalWidth) img.remove();
  }

  // «Continuar» del correo se activa solo con un correo válido y la casilla marcada.
  const needsEmail = form.querySelector('[data-needs-email]');
  let saving = false;
  function sync() {
    if (needsEmail) needsEmail.disabled = saving || !(email.value.trim() && email.validity.valid && consent.checked);
  }
  fields.forEach(field => field.addEventListener('input', sync));
  if (consent) consent.addEventListener('change', sync);

  // El botón de SoundCloud se activa recién con el comentario escrito (si comentar es parte de lo que se hará).
  const connectBtn = form.querySelector('[data-connect]');
  const comment = form.elements.comment;
  const commentChip = form.querySelector('input[name=do][value=comment]');
  function syncConnect() {
    if (!connectBtn || !comment) return;
    // Sin `required` en el campo: así no bloquea «Descargar». Lo exigen este botón y el servidor.
    const needed = commentChip ? commentChip.checked : true;
    connectBtn.disabled = needed && !comment.value.trim();
  }
  if (comment) comment.addEventListener('input', syncConnect);
  if (commentChip) commentChip.addEventListener('change', syncConnect);
  syncConnect();
  sync();

  function remember(link) {
    link.dataset.opened = 'true';
    link.querySelector('small').textContent = 'Abierto';
  }
  let opened = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    opened = Array.isArray(saved) ? saved : Object.keys(saved).filter(k => saved[k]);
  } catch {}
  for (const link of links) {
    const action = link.dataset.action;
    if (opened.includes(action)) remember(link);
    link.addEventListener('click', () => {
      const url = '/' + form.dataset.code + '/click/' + action;
      if (!navigator.sendBeacon?.(url)) fetch(url, { method: 'POST', keepalive: true }).catch(() => {});
      remember(link);
      if (!opened.includes(action)) opened.push(action);
      try { localStorage.setItem(key, JSON.stringify(opened)); } catch {}
    });
  }

  function show(index, focus = true) {
    current = index;
    panels.forEach((panel, i) => { panel.hidden = i !== index; });
    back.hidden = index === 0;
    progress.hidden = panels.length === 1;
    counter.textContent = 'Paso ' + (index + 1) + ' de ' + panels.length;
    [...progress.querySelectorAll('i')].forEach((item, i) => item.classList.toggle('active', i <= index));
    if (focus) panels[index].querySelector('h2').focus();
  }
  // Cada paso revisa solo sus campos: los de pasos siguientes no deben frenar el avance.
  async function advance() {
    if (saving) return;
    sync();
    const invalid = [...panels[current].querySelectorAll('input, textarea, select')].find(el => !el.checkValidity());
    if (invalid) return invalid.reportValidity();
    if (needsEmail && panels[current].contains(needsEmail)) {
      if (needsEmail.disabled) return;
      const attempt = form.elements.attemptId;
      const body = new URLSearchParams({ email: email.value, consent: consent.value, attemptId: attempt.value, sourceMediaId: form.elements.sourceMediaId.value });
      saving = true;
      sync();
      email.readOnly = true;
      consent.disabled = true;
      try {
        const res = await fetch('/' + form.dataset.code + '/signup', {
          method: 'POST', body, signal: AbortSignal.timeout(5000),
        });
        const data = await res.json();
        if (data.error) {
          email.readOnly = false;
          email.setCustomValidity(data.error);
          email.reportValidity();
          email.setCustomValidity('');
          return;
        }
        if (res.ok) attempt.value = data.attemptId || '';
      } catch {
        // Sin conexión o sin fetch, el envío final vuelve a validar y guardar el correo.
      } finally {
        saving = false;
        email.readOnly = false;
        consent.disabled = false;
        sync();
      }
    }
    if (current < panels.length - 1) show(current + 1);
  }
  form.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', advance));
  back.addEventListener('click', () => show(current - 1));
  form.addEventListener('invalid', event => {
    if (!event.target.closest('[data-step]')?.hidden) return;
    show(0, false);
  }, true);
  form.addEventListener('submit', event => {
    // «Hacerlo con SoundCloud» se envía desde el paso de apoyo, sin pasar por la descarga.
    if (event.submitter?.hasAttribute('data-connect')) return;
    if (current < panels.length - 1) {
      event.preventDefault();
      advance();
    }
  });
  // Al volver de SoundCloud se abre directo la descarga.
  show(form.dataset.start === 'last' ? panels.length - 1 : 0, false);
  form.classList.add('guided');
  if (email && form.querySelector('[role=alert]')) email.focus();
}
