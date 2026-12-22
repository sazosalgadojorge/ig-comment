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
  const ig = form.elements.instagram;
  const links = [...form.querySelectorAll('a[data-action]')];
  const key = 'fr-gate-' + form.dataset.code;
  let current = 0;
  const artwork = document.querySelector('.cover img');
  if (artwork) {
    artwork.addEventListener('error', () => artwork.remove());
    if (artwork.complete && !artwork.naturalWidth) artwork.remove();
  }

  function sync() {
    if (consent) consent.required = fields.some(field => field.value.trim());
  }
  fields.forEach(field => field.addEventListener('input', () => {
    if (ig?.dataset.hint && field !== ig && field.value.trim() && !ig.value) {
      ig.closest('details').open = true;
      ig.value = ig.dataset.hint;
      delete ig.dataset.hint;
    }
    if (field === ig) delete ig.dataset.hint;
    sync();
  }));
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
  function advance() {
    sync();
    if (form.reportValidity() && current < panels.length - 1) show(current + 1);
  }
  form.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', advance));
  back.addEventListener('click', () => show(current - 1));
  const skip = form.querySelector('[data-skip]');
  if (skip) skip.addEventListener('click', () => {
    fields.forEach(input => { input.value = ''; });
    consent.checked = false;
    sync();
    show(current + 1);
  });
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
