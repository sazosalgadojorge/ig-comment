import { useState } from 'react';
import { ChevronLeft, ChevronRight, Heart, MessageCircle, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';

function Avatar({ name }) {
  return (
    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold uppercase">
      {name.slice(0, 1)}
    </span>
  );
}

function PreviewText({ variants, username, privateMessage = false }) {
  const [index, setIndex] = useState(0);
  const count = variants.length;
  const current = Math.min(index, count - 1);
  const label = privateMessage ? 'mensaje privado' : 'respuesta pública';
  return (
    <div className="grid min-w-0 gap-1">
      <p className={privateMessage
        ? 'whitespace-pre-wrap rounded-[18px] rounded-br-md bg-linear-to-br from-[#8050db] to-[#5545cb] px-3.5 py-2.5 leading-relaxed text-white'
        : 'whitespace-pre-wrap leading-relaxed'}>
        {variants[current].replaceAll('{username}', username)}
      </p>
      {count > 1 && (
        <div className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
          <Button variant="ghost" size="icon-xs" aria-label={`Variante anterior de ${label}`} onClick={() => setIndex((current + count - 1) % count)}><ChevronLeft /></Button>
          <span className="tabular-nums">{current + 1} / {count}</span>
          <Button variant="ghost" size="icon-xs" aria-label={`Variante siguiente de ${label}`} onClick={() => setIndex((current + 1) % count)}><ChevronRight /></Button>
        </div>
      )}
    </div>
  );
}

// Solo muestra el contenido local. Los botones de enlace de la maqueta no navegan.
export function MessagePreview({ messages, sample, account, comment, example }) {
  const user = sample || 'usuario';
  const sender = account || 'tu_cuenta';
  const dm = messages.templates?.length > 0;
  const reply = messages.publicReplies?.length > 0;
  return (
    <div className="grid min-w-0 divide-y overflow-hidden rounded-xl border bg-background text-[13px] [overflow-wrap:anywhere]">
      {dm && (
        <div className="min-w-0">
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <Avatar name={user} />
            <span className="min-w-0 truncate font-semibold">@{user}</span>
            <Send className="ml-auto size-4 shrink-0 text-muted-foreground" aria-label="Mensaje privado" />
          </div>
          <div className="grid min-w-0 gap-2 px-4 py-5">
            <span className="text-center text-xs text-muted-foreground">Mensaje privado</span>
            <div className="grid min-w-0 gap-1 pl-5">
              <PreviewText variants={messages.templates} username={user} privateMessage />
              {messages.button && <div title={messages.button.url} className="rounded-lg bg-muted p-2 text-center font-semibold">{messages.button.title}</div>}
            </div>
          </div>
        </div>
      )}
      {reply && (
        <div className="grid min-w-0 gap-3 p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><MessageCircle className="size-4" />Respuesta pública</div>
          <div className="flex items-start gap-2">
            <Avatar name={user} />
            <p className="line-clamp-3 py-1"><strong>{user}</strong> {comment || example || 'Comentario de ejemplo'}</p>
          </div>
          <div className="flex items-start gap-2 pl-6">
            <Avatar name={sender} />
            <div className="min-w-0 flex-1">
              <strong>{sender}</strong>
              <PreviewText variants={messages.publicReplies} username={user} />
            </div>
            <Heart className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}
