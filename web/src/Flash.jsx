import { useEffect, useState } from 'react';

// Detalles de terminal: spinner con verbos, caja de bienvenida y barra de estado.
const GLYPHS = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'];
const VERBS = [
  'Relampagueando', 'Cargando voltios', 'Electrificando DMs', 'Juntando chispas', 'Afinando el trueno',
  'Leyendo comentarios', 'Calentando motores', 'Cargando la batería', 'Conectando cables', 'Haciendo magia',
];
const TIPS = [
  'Marca con «Ya se lo mandé» a quien le escribiste por fuera de la app.',
  'Prueba primero con Modo prueba y «Enviar solo 1».',
  'Cada reel guarda su propia configuración: se guarda sola.',
  'Puedes tener varios automáticos activos a la vez.',
  '«Probar ahora» en Modo prueba no cuenta como la resubida del día.',
  'Descarga un respaldo del registro de vez en cuando: Registro → Descargar respaldo.',
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function Spinner({ hint }) {
  const [frame, setFrame] = useState(0);
  const [verb, setVerb] = useState(() => pick(VERBS));
  const [started] = useState(Date.now);
  useEffect(() => {
    const spin = setInterval(() => setFrame((f) => f + 1), 120);
    const words = setInterval(() => setVerb(pick(VERBS)), 2500);
    return () => {
      clearInterval(spin);
      clearInterval(words);
    };
  }, []);
  const secs = Math.floor((Date.now() - started) / 1000);
  return (
    <p className="spinner" role="status">
      <span className="spinner-glyph" aria-hidden="true">{GLYPHS[frame % GLYPHS.length]}</span>
      <span>{verb}…</span>
      <span className="muted">({secs}s{hint ? ` · ${hint}` : ''})</span>
    </p>
  );
}

export function Welcome({ me, active, live }) {
  const [tip] = useState(() => pick(TIPS));
  return (
    <section className="welcome">
      <p className="welcome-title"><span className="accent">⚡</span> Bienvenido a <strong>FlashReply</strong></p>
      <p className="mono muted">
        @{me.username} · {active ? `${active} automático${active > 1 ? 's' : ''} activo${active > 1 ? 's' : ''}${live ? '' : ' (prueba)'}` : 'sin automáticos activos'}
      </p>
      <p className="muted"><span className="accent">Tip:</span> {tip}</p>
    </section>
  );
}

export function StatusBar({ autos, schedule, dryRun }) {
  const active = autos.filter((a) => a.status === 'running');
  const live = active.filter((a) => !a.dryRun).length;
  const next = active.map((a) => a.nextCheck).filter(Boolean).sort()[0];
  const parts = [
    active.length ? `${active.length} automático${active.length > 1 ? 's' : ''}${live ? '' : ' (prueba)'}` : 'automático apagado',
    next && `próxima revisión ${new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    schedule?.enabled && schedule.next && `resubida ${schedule.next}${schedule.dryRun ? ' (prueba)' : ''}`,
    dryRun ? 'modo prueba' : 'envío real',
  ].filter(Boolean);
  return (
    <footer className="statusbar mono" aria-label="Estado">
      <span className={`accent ${live ? 'live' : ''}`}>⚡</span> {parts.join(' · ')}
    </footer>
  );
}
