import { useEffect, useState } from 'react';
import { X, Plus, Send, MessagesSquare, MessageCircle, Clock3, ChevronDown } from 'lucide-react';
import { FlowStep } from '@/components/workspace';
import { cn } from '@/lib/utils';
import { gatesApi, gateLinks } from '../gatesApi.js';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

export const DEFAULTS = {
  mode: 'dm', // 'reply': solo responde el comentario en público, sin DM
  templates: ['Hola {username}! Aquí está el enlace que pediste: https://'],
  publicOn: false,
  publicReplies: ['@{username} ¡te lo mandé por DM! 📩', '¡Listo! Revisa tus mensajes 📩⚡️', '@{username} te escribí por privado 🙌'],
  // Solo responder: lista propia, aparte de la respuesta que acompaña al DM.
  commentReplies: ['¡Gracias por comentar! 💪', '¡Se agradece! 🔥', '¡Gracias por el apoyo! 👊', '¡Gracias, de verdad! 🤝'],
  buttonOn: false,
  buttonTitle: 'Ver link',
  buttonUrl: 'https://',
  keywords: '',
  includeMedia: true,
  intervalMin: 2,
};
const MAX_VARIANTS = 10;

// Listas rápidas: un clic y quedan cargadas como variantes (después se pueden editar).
const REPLY_PRESETS = [
  ['Gracias', ['¡Gracias por comentar! 💪', '¡Se agradece! 🔥', '¡Gracias por el apoyo! 👊', '¡Gracias, de verdad! 🤝']],
  ['Con nombre', ['@{username} ¡gracias, crack! 💪', '@{username} ¡se agradece, hermano! 👊', '@{username} ¡gracias, máquina! 🔥', '@{username} ¡un abrazo, bro! 🤝']],
  ['Compa', ['¡Gracias, crack! 💪', '¡Grande, hermano! 👊', '¡Eso, máquina! 🔥', '¡Vamos con todo! 🚀']],
  ['Solo emojis', ['💪🔥', '👊', '🤝', '🔥🔥', '🚀']],
];
const DM_PUBLIC_PRESETS = [
  ['Revisa tu DM', ['@{username} ¡te lo mandé por DM! 📩', '¡Listo! Revisa tus mensajes 📩⚡️', '@{username} te escribí por privado 🙌']],
  ['Solicitudes', ['@{username} ¡te lo mandé! Si no lo ves, revisa tus solicitudes de mensaje 📩', '¡Enviado, {username}! Mira en solicitudes si no te aparece 👀']],
  ['Breve', ['@{username} ✅📩', '¡Enviado! 📩', '@{username} listo ⚡️']],
];

function Presets({ presets, list, onPick, disabled }) {
  const same = (p) => p.length === list.length && p.every((t, i) => t === list[i]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Plantillas</span>
      {presets.map(([name, p]) => (
        <Button key={name} size="sm" variant={same(p) ? 'secondary' : 'outline'} aria-pressed={same(p)} onClick={() => onPick(p)} disabled={disabled}>{name}</Button>
      ))}
    </div>
  );
}

export function SwitchRow({ id, checked, onChange, disabled, label, hint }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

function Variants({ list, onChange, disabled, multiline, maxLength }) {
  const set = (i, v) => onChange(list.map((t, j) => (j === i ? v : t)));
  return (
    <div className="grid min-w-0 gap-2">
      {list.map((t, i) => (
        <div key={i} className="flex items-start gap-2">
          {multiline
            ? <Textarea rows={3} placeholder="¡Hola {username}! Aquí tienes el enlace que pediste." maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} aria-label={`Variante ${i + 1}`} />
            : <Textarea rows={1} className="min-h-9 resize-y" maxLength={maxLength} value={t} onChange={(e) => set(i, e.target.value)} disabled={disabled} aria-label={`Variante ${i + 1}`} />}
          {list.length > 1 && (
            <Button variant="ghost" size="icon" aria-label="Quitar variante" title="Quitar variante"
              onClick={() => onChange(list.filter((_, j) => j !== i))} disabled={disabled}><X /></Button>
          )}
        </div>
      ))}
      {list.length < MAX_VARIANTS && (
        <div><Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => onChange([...list, ''])} disabled={disabled}><Plus />Agregar variante</Button></div>
      )}
    </div>
  );
}

function DownloadPicker({ prefs, setPref, disabled }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    gatesApi.list().then(setData).catch(() => setFailed(true));
  }, []);
  if (failed) return <p className="text-xs text-muted-foreground">No se pudieron cargar las páginas de descarga. Puedes pegar el enlace abajo.</p>;
  const pages = data?.gates.filter((g) => g.enabled) || [];
  if (!pages.length) return null;
  const url = (page) => gateLinks(data.base, page).dmUrl;
  const selected = pages.find((g) => url(g) === prefs.buttonUrl ||
    gateLinks(data.base, g).url + '?ig={username}' === prefs.buttonUrl);
  function choose(value) {
    const page = pages.find((g) => g.id === value);
    setPref('buttonUrl')(page ? url(page) : 'https://');
    if (page && prefs.buttonTitle === DEFAULTS.buttonTitle) setPref('buttonTitle')('Descargar');
  }
  return (
    <div className="grid min-w-0 gap-2 sm:col-span-2">
      <Label htmlFor="download-page">Destino del botón</Label>
      {selected && prefs.buttonUrl.includes('{mediaId}') && <p className="text-xs text-muted-foreground">El enlace identificará la publicación para medir registros y solicitudes en la Sala de lanzamiento.</p>}
      <Select value={selected?.id || 'manual'} onValueChange={choose} disabled={disabled}>
        <SelectTrigger id="download-page" className="w-full min-w-0"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="manual">Enlace personalizado</SelectItem>
          {pages.map((g) => <SelectItem key={g.id} value={g.id}>{g.title || g.slug}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

export function ResponseEditor({ prefs, setPref, setMode, busy, reloading, replyOnly }) {
  return (
    <>
      <FlowStep icon={Send} title="Enviar una respuesta" help="Usa {username} para incluir el nombre. Si hay varias versiones, se elige una al azar.">
        <RadioGroup aria-label="Tipo de respuesta" className="flex flex-wrap gap-x-6" value={prefs.mode} onValueChange={setMode} disabled={busy || reloading}>
          <div className="flex items-center gap-2">
            <RadioGroupItem id="mode-dm" value="dm" />
            <Label htmlFor="mode-dm">Mensaje privado (DM)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem id="mode-reply" value="reply" />
            <Label htmlFor="mode-reply">Solo respuesta pública</Label>
          </div>
        </RadioGroup>
        {replyOnly ? (
          <>
            <Presets presets={REPLY_PRESETS} list={prefs.commentReplies} onPick={setPref('commentReplies')} disabled={busy} />
            <Variants list={prefs.commentReplies} onChange={setPref('commentReplies')} disabled={busy} maxLength={300} />
          </>
        ) : (
          <>
            <Variants list={prefs.templates} onChange={setPref('templates')} disabled={busy} multiline maxLength={prefs.buttonOn ? 640 : 1000} />
            <SwitchRow id="button-on" checked={prefs.buttonOn} onChange={setPref('buttonOn')} disabled={busy} label="Agregar botón con enlace o página de descarga" />
            {prefs.buttonOn && (
              <div className="grid min-w-0 gap-3 sm:grid-cols-[2fr_3fr]">
                <DownloadPicker prefs={prefs} setPref={setPref} disabled={busy} />
                <div className="grid gap-2">
                  <Label htmlFor="button-title">Texto ({prefs.buttonTitle.length}/20)</Label>
                  <Input id="button-title" maxLength={20} value={prefs.buttonTitle} onChange={(e) => setPref('buttonTitle')(e.target.value)} disabled={busy} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="button-url">Enlace</Label>
                  <Input id="button-url" maxLength={2000} value={prefs.buttonUrl} placeholder="https://" onChange={(e) => setPref('buttonUrl')(e.target.value)} disabled={busy} />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">Si Meta rechaza el botón, el enlace se agrega al texto.</p>
              </div>
            )}
          </>
        )}
      </FlowStep>
      {!replyOnly && (
        <FlowStep icon={MessagesSquare} title="Después del DM" help="Solo se publica si se entregó el mensaje privado.">
          <SwitchRow id="public-on" checked={prefs.publicOn} onChange={setPref('publicOn')} disabled={busy} label="Responder también en público" />
          {prefs.publicOn && (
            <>
              <Presets presets={DM_PUBLIC_PRESETS} list={prefs.publicReplies} onPick={setPref('publicReplies')} disabled={busy} />
              <Variants list={prefs.publicReplies} onChange={setPref('publicReplies')} disabled={busy} maxLength={300} />
            </>
          )}
        </FlowStep>
      )}
    </>
  );
}

export function CommentFilter({ automatic, prefs, setPref, busy }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <FlowStep icon={MessageCircle} title={automatic ? 'Cuando llega un comentario' : 'Filtrar comentarios'}
      help="Separa las palabras con comas. Basta con que el texto contenga una. Deja el campo vacío para incluir todos los textos.">
      <Label htmlFor="keywords">Palabras clave <span className="font-normal text-muted-foreground">(opcional)</span></Label>
      <Input id="keywords" maxLength={500} disabled={busy} value={prefs.keywords} placeholder="Ej. link, info, quiero" onChange={(e) => setPref('keywords')(e.target.value)} />
      <button type="button" className="flex w-fit flex-wrap items-center gap-1.5 rounded text-left text-xs text-muted-foreground hover:text-foreground"
        aria-expanded={expanded} aria-controls="filter-options" onClick={() => setExpanded(!expanded)}>
        {automatic && <><Clock3 className="size-3.5" />Cada {prefs.intervalMin} min · </>}
        {prefs.includeMedia ? 'Incluye GIF y stickers' : 'Solo texto'}
        <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
      </button>
      <div hidden={!expanded} id="filter-options" className="grid gap-4 rounded-lg bg-muted/60 p-3">
        {automatic && (
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="interval">Revisar cada</Label>
            <Select value={String(prefs.intervalMin)} onValueChange={(v) => setPref('intervalMin')(Number(v))} disabled={busy}>
              <SelectTrigger id="interval" className="w-24 bg-background"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[1, 2, 5, 10].map((n) => <SelectItem key={n} value={String(n)}>{n} min</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <SwitchRow id="include-media" checked={prefs.includeMedia} onChange={setPref('includeMedia')} disabled={busy}
          label="Incluir GIF y stickers sin texto" />
      </div>
    </FlowStep>
  );
}
