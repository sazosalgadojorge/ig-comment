import { Check, ChevronRight, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MessagePreview } from '@/components/MessagePreview';
import { CommentFilter, DEFAULTS, ResponseEditor, SwitchRow } from '@/components/ResponseEditor';
import { cn } from '@/lib/utils';
import { audience } from './reelDelivery.js';
import { Thumb } from './publishShared.jsx';

export const newRule = () => ({
  enabled: false, dryRun: true,
  prefs: { ...DEFAULTS, templates: [''], includeMedia: false },
});

export function PublishSteps({ step, story, go, busy }) {
  const steps = story ? ['Publicación', 'Revisar'] : ['Publicación', 'Automatización', 'Revisar'];
  const current = story && step === 2 ? 1 : step;
  return (
    <ol aria-label="Pasos de publicación" className="flex items-center gap-1 border-b pb-4 text-xs sm:gap-3 sm:text-sm">
      {steps.map((label, i) => (
        <li key={label} className="flex items-center gap-1 sm:gap-3">
          {i > 0 && <ChevronRight aria-hidden className="size-3 text-muted-foreground" />}
          <button type="button" disabled={busy || i >= current} onClick={() => go(i)}
            aria-current={i === current ? 'step' : undefined}
            className={cn('flex items-center gap-1.5 rounded-sm text-muted-foreground enabled:hover:text-foreground', i === current && 'font-semibold text-foreground')}>
            <span className={cn('grid size-5 place-items-center rounded-full bg-muted text-xs sm:size-6', i === current && 'bg-primary text-primary-foreground')}>
              {i < current ? <Check aria-hidden className="size-3.5" /> : i + 1}
            </span>
            <span className={i !== current ? 'sr-only min-[360px]:not-sr-only' : ''}>{label}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Preview({ account, messages, prefs }) {
  return (
    <aside className="grid min-w-0 gap-3">
      <h3 className="text-sm font-medium">Vista previa</h3>
      {messages.error
        ? <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{prefs.mode === 'dm' && !prefs.templates.some((text) => text.trim()) ? 'Escribe el mensaje para ver cómo quedará.' : messages.error}</div>
        : <MessagePreview messages={messages} account={account} example={prefs.keywords.split(',')[0].trim()} />}
    </aside>
  );
}

export function PublishAutomation({ account, rule, setRule, messages, busy }) {
  const { enabled, prefs, dryRun } = rule;
  const setPref = (key) => (value) => setRule((r) => ({ ...r, prefs: { ...r.prefs, [key]: value } }));
  return (
    <>
      <div className="rounded-xl bg-muted/60 p-4">
        <SwitchRow id="enable-responses" label="Responder comentarios automáticamente" disabled={busy}
          hint="El envío comenzará cuando Instagram confirme la publicación."
          checked={enabled} onChange={(v) => setRule({ ...rule, enabled: v })} />
      </div>
      {enabled && (
        <div className="delivery-layout">
          <div className="grid min-w-0 gap-6">
            <CommentFilter automatic prefs={prefs} setPref={setPref} busy={busy} />
            <ResponseEditor prefs={prefs} setPref={setPref} setMode={setPref('mode')} replyOnly={prefs.mode === 'reply'} busy={busy} />
            <div className="border-t pt-4">
              <SwitchRow id="test-responses" label="Modo prueba" checked={dryRun} disabled={busy}
                hint={dryRun ? 'La publicación saldrá en Instagram. Solo se simularán las respuestas.' : 'Se enviarán respuestas reales desde tu cuenta.'}
                onChange={(v) => setRule({ ...rule, dryRun: v })} />
            </div>
          </div>
          <Preview account={account} messages={messages} prefs={prefs} />
        </div>
      )}
    </>
  );
}

export function PublishReview({ account, kind, label, items, caption, shareToFeed, thumbSec, timing, rule, messages, go, busy }) {
  const { enabled, dryRun, prefs } = rule;
  return (
    <div className={enabled ? 'delivery-layout' : ''}>
      <div className="grid min-w-0 gap-5 text-sm [overflow-wrap:anywhere]">
        <section className="grid min-w-0 gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">{label} · {timing}</h3>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => go(0)}><Pencil />Editar</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {items.map((it) => <Thumb key={it.key} item={it} />)}
            {items.length === 1 && <span className="min-w-0 flex-1 text-muted-foreground">{items[0].name}</span>}
          </div>
          {kind === 'reel' && <p className="text-muted-foreground">{shareToFeed ? 'También en el feed' : 'Solo en Reels'} · {thumbSec ? `Portada en ${thumbSec} s` : 'Portada automática'}</p>}
          {kind !== 'story' && <p className="whitespace-pre-wrap">{caption || 'Sin descripción'}</p>}
        </section>
        {kind !== 'story' && (
          <section className="grid min-w-0 gap-2 border-t pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{enabled ? (dryRun ? 'Respuestas en modo prueba' : 'Envío automático real') : 'Sin envío automático'}</h3>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => go(1)}><Pencil />{enabled ? 'Editar' : 'Configurar'}</Button>
            </div>
            {enabled && <>
              <p>{audience(prefs)} · Cada {prefs.intervalMin} min</p>
              {messages.button && <p className="text-muted-foreground">{messages.button.title} · {messages.button.url}</p>}
              <p className="text-muted-foreground">{dryRun ? 'Se publicará en Instagram y se simularán las respuestas. Puedes activar el envío real en Comentarios y DMs.' : 'Las respuestas se enviarán desde tu cuenta cuando se publique.'}</p>
            </>}
          </section>
        )}
      </div>
      {enabled && <Preview account={account} messages={messages} prefs={prefs} />}
    </div>
  );
}
