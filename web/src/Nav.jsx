import { useState } from 'react';
import { SCREENS, GROUPS, groupOf, parseClosedGroups, toggleGroup, isGroupOpen } from './nav.js';
import { AUTHOR } from './Brand.jsx';

const svg = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const ICONS = {
  inicio: <svg {...svg}><path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>,
  responder: <svg {...svg}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>,
  crear: <svg {...svg}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" /></svg>,
  medir: <svg {...svg}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  ajustes: <svg {...svg}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></svg>,
  panel: <svg {...svg}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>,
};
const chevron = <svg {...svg} width={16} height={16} className="nav-chevron"><path d="m6 9 6 6 6-6" /></svg>;

const CLOSED_KEY = 'nav-closed-groups';
function loadClosed() {
  try { return parseClosedGroups(localStorage.getItem(CLOSED_KEY)); } catch { return []; }
}

function Item({ id, icon, label, current, go, badge }) {
  return (
    <button className={`nav-item${current ? ' active' : ''}`} onClick={() => go(id)} aria-current={current ? 'page' : undefined} title={label}>
      {icon}
      <span className="nav-label">{label}</span>
      {badge ? <span className="nav-badge">{badge}</span> : null}
    </button>
  );
}

// Barra lateral (computador). En el celular se esconde y aparece la barra de abajo.
export function Sidebar({ screen, go, mini, onToggle, active, live, stopping, onStopAll, badges = {} }) {
  const group = groupOf(screen);
  const [closed, setClosed] = useState(loadClosed);
  // Con el menú achicado (solo íconos) el encabezado del grupo lleva a su primera pantalla; si no, abre o cierra el grupo.
  function onGroup(g) {
    if (mini) return go(g.screens[0]);
    if (group?.id === g.id) return; // el grupo de la pantalla actual queda abierto
    setClosed((c) => {
      const next = toggleGroup(c, g.id);
      try { localStorage.setItem(CLOSED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }
  return (
    <nav className={`sidebar${mini ? ' mini' : ''}`} aria-label="Secciones">
      <div className="sidebar-head">
        <a className="sidebar-brand" href="#/" onClick={(e) => { e.preventDefault(); go('inicio'); }} title="FlashReply">
          <img src="/icon.svg" alt="" />
          <span className="nav-label"><strong>FlashReply</strong><small>by @{AUTHOR}</small></span>
        </a>
        <button className="nav-toggle" onClick={onToggle} aria-label={mini ? 'Mostrar el menú completo' : 'Achicar el menú'} aria-expanded={!mini}>{ICONS.panel}</button>
      </div>

      <Item id="inicio" icon={ICONS.inicio} label={SCREENS.inicio} current={screen === 'inicio'} go={go} />
      {GROUPS.map((g) => (
        <div key={g.id} className={`nav-group${isGroupOpen(closed, g.id, screen) ? '' : ' closed'}`}>
          <button
            className={`nav-item nav-group-head${group?.id === g.id ? ' current' : ''}`}
            onClick={() => onGroup(g)}
            title={mini ? g.label : group?.id === g.id ? `${g.label}: estás en esta sección` : undefined}
            aria-expanded={mini ? undefined : isGroupOpen(closed, g.id, screen)}
            aria-controls={`nav-sub-${g.id}`}
          >
            {ICONS[g.id]}<span className="nav-label">{g.label}</span>{!mini && chevron}
          </button>
          <div className="nav-sub" id={`nav-sub-${g.id}`}>
            {g.screens.map((id) => (
              <button key={id} className={`nav-subitem${screen === id ? ' active' : ''}`} onClick={() => go(id)} aria-current={screen === id ? 'page' : undefined}>
                <span>{SCREENS[id]}</span>
                {badges[id] ? <span className="nav-badge">{badges[id]}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="sidebar-spacer" />
      <div className={`sidebar-auto${live ? ' live' : active ? ' on' : ''}`}>
        <span><span className={`status-dot${live ? ' live' : active ? ' on' : ''}`} /> {active ? `${active} automático${active > 1 ? 's' : ''} activo${active > 1 ? 's' : ''}` : 'Automático apagado'}</span>
        {active > 0 && <span className="muted small">{live ? `${live} envía${live > 1 ? 'n' : ''} de verdad` : 'en modo prueba'}</span>}
        {active > 0 && <button className={live ? 'danger' : ''} onClick={onStopAll} disabled={Boolean(stopping)}>{stopping === 'all' ? 'Deteniendo…' : active > 1 ? 'Detener todos' : 'Detener'}</button>}
      </div>
      <Item id="ajustes" icon={ICONS.ajustes} label={SCREENS.ajustes} current={screen === 'ajustes'} go={go} />
    </nav>
  );
}

// Celular: barra fija abajo con las cuatro secciones y Ajustes.
export function BottomNav({ screen, go }) {
  const group = groupOf(screen);
  const items = [
    { id: 'inicio', label: 'Inicio', on: screen === 'inicio', to: 'inicio' },
    ...GROUPS.map((g) => ({ id: g.id, label: g.label, on: group?.id === g.id, to: g.screens[0] })),
    { id: 'ajustes', label: 'Ajustes', on: screen === 'ajustes', to: 'ajustes' },
  ];
  return (
    <nav className="bottom-nav" aria-label="Secciones">
      {items.map((i) => (
        <button key={i.id} className={i.on ? 'active' : ''} onClick={() => go(i.to)} aria-current={i.on ? 'page' : undefined}>
          {ICONS[i.id]}<span>{i.label}</span>
        </button>
      ))}
    </nav>
  );
}

// Celular: las partes de la sección actual, como botones arriba (en el computador están en la barra lateral).
export function SubNav({ screen, go }) {
  const group = groupOf(screen);
  if (!group) return null;
  return (
    <nav className="sub-nav" aria-label={group.label}>
      {group.screens.map((id) => (
        <button key={id} className={screen === id ? 'active' : ''} onClick={() => go(id)} aria-current={screen === id ? 'page' : undefined}>{SCREENS[id]}</button>
      ))}
    </nav>
  );
}
