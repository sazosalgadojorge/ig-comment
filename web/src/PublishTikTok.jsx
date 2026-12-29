import { Library } from './Library';
import { useEffect, useRef, useState } from 'react';
import { prepareVideo } from './libraryApi';
import { api, apiServer } from './api.js';
import { Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';
import { cn } from '@/lib/utils';
import { fmtWhen, localInput, readVideo, tomorrowAt7pm } from './publishShared.jsx';
import { MAX_TITLE, tiktokProblems } from './tiktokRules.js';

// Publicar un video en TikTok (server/src/tiktok.js), siguiendo las guías de TikTok para publicar desde otras apps:
// se muestra la cuenta, la privacidad se elige a mano (sin opción marcada), comentarios, dúos y stitch parten
// apagados, la divulgación de contenido comercial es opcional y el aviso de consentimiento va antes del botón.

const PRIVACY_LABEL = {
  PUBLIC_TO_EVERYONE: 'Todos',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos (se siguen mutuamente)',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  SELF_ONLY: 'Solo yo',
};
const MUSIC_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
const BRANDED_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en';
const ext = (a) => <a href={a.href} target="_blank" rel="noreferrer" className="underline underline-offset-4">{a.children}</a>;

function Outcome({ post, tz }) {
  if (post.status === 'published') {
    return (
      <Notice title="Enviado a TikTok">
        TikTok tarda unos minutos en procesarlo antes de que aparezca en tu perfil.
        {post.permalink && <> <a href={post.permalink} target="_blank" rel="noreferrer" className="underline underline-offset-4">{post.postId ? 'Ver en TikTok' : 'Ver tu perfil de TikTok'}</a></>}
      </Notice>
    );
  }
  if (post.status === 'failed' || post.status === 'missed') {
    return <ErrorAlert title="No se pudo publicar en TikTok">{post.error} En Contenido › Programadas puedes reintentar.</ErrorAlert>;
  }
  if (post.status === 'canceled') return null;
  if (post.status === 'publishing' || Date.parse(post.scheduledAt) <= Date.now() + 60 * 1000) {
    return <Loading>Publicando en TikTok…{post.step ? ` ${post.step}.` : ''}</Loading>;
  }
  return <Notice title={`Programado para el ${fmtWhen(post.scheduledAt, tz)}`}>Lo ves en Contenido › Programadas y puedes cancelarlo hasta esa hora.</Notice>;
}

// Resultado al volver de TikTok (?tiktok=ok|error&motivo=…): se muestra una vez y se limpia la dirección.
function takeReturn() {
  const q = new URLSearchParams(window.location.search);
  const result = q.get('tiktok');
  if (!result) return null;
  const message = q.get('motivo') || '';
  q.delete('tiktok');
  q.delete('motivo');
  const search = q.toString();
  window.history.replaceState(window.history.state, '', window.location.pathname + (search ? '?' + search : '') + window.location.hash);
  return { ok: result === 'ok', message };
}

function Setup({ status }) {
  return (
    <Notice title="Falta configurar TikTok en el servidor">
      <p className="m-0">Agrega TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET en Railway (salen de tu app en TikTok for Developers) y vuelve a desplegar.</p>
      <p className="m-0 mt-2">En la app de TikTok, la Redirect URI de Login Kit tiene que ser <code className="break-all">{status.redirectUri || 'tu PUBLIC_URL + /tiktok/callback'}</code>.</p>
    </Notice>
  );
}

export default function TikTokComposer({ target, info, onCreated }) {
  const tz = info.timeZone;
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [returned] = useState(takeReturn);
  const [binding, bind] = useState({ campaignId: target?.campaignId, panel: target?.panel, draftId: target?.draftId });
  const [video, setVideo] = useState(null);
  const [title, setTitle] = useState('');
  const [privacy, setPrivacy] = useState('');
  const [allowComment, setAllowComment] = useState(false);
  const [allowDuet, setAllowDuet] = useState(false);
  const [allowStitch, setAllowStitch] = useState(false);
  const [disclose, setDisclose] = useState(false);
  const [yourBrand, setYourBrand] = useState(false);
  const [branded, setBranded] = useState(false);
  const [thumbSec, setThumbSec] = useState('');
  const [when, setWhen] = useState('now');
  const [at, setAt] = useState(() => tomorrowAt7pm(tz));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [drag, setDrag] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const videoRef = useRef(video);
  videoRef.current = video;

  // TikTok pide leer los datos de la cuenta cada vez que se abre la pantalla de publicar.
  const loadStatus = () => api.tiktokStatus().then((s) => { setStatus(s); setStatusError(''); }).catch((e) => setStatusError(e.message));
  useEffect(() => { loadStatus(); }, []);
  useEffect(() => () => videoRef.current?.preview && URL.revokeObjectURL(videoRef.current.preview), []);

  const creator = status?.creator;
  const options = creator?.privacy_level_options || [];
  const allowed = (o) => status?.audited || o === 'SELF_ONLY';
  const maxDuration = creator?.max_video_post_duration_sec;
  const problems = tiktokProblems({ video, privacy, disclose, yourBrand, branded, title, maxDuration });
  const ready = Boolean(video?.status === 'ready' && privacy && problems.length === 0);
  const account = creator ? `${creator.creator_nickname} (@${creator.creator_username})` : '';

  async function connect() {
    setBusy('connect');
    setError('');
    try {
      const { url } = await api.tiktokConnect(window.location.href);
      window.location.assign(url.startsWith('/') ? `${apiServer || ''}${url}` : url);
    } catch (e) {
      setError(e.message);
      setBusy('');
    }
  }

  async function disconnect() {
    if (!(await confirm({ title: '¿Desconectar TikTok?', description: 'FlashReply deja de poder publicar en tu cuenta de TikTok. Las publicaciones programadas para TikTok van a fallar hasta que la conectes de nuevo.', confirmLabel: 'Desconectar', destructive: true }))) return;
    setBusy('disconnect');
    try {
      await api.tiktokDisconnect();
      await loadStatus();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  function clearVideo() {
    if (video?.preview) URL.revokeObjectURL(video.preview);
    if (video?.file) api.publishDeleteFile(video.file).catch(() => {}); // si falla, el servidor lo borra solo a las 24 h
    setVideo(null);
  }

  async function addFile(file) {
    if (!file) return;
    setError('');
    setResult(null);
    clearVideo();
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name);
    if (!isVideo) {
      setVideo({ name: file.name, status: 'error', error: 'En TikTok se publica un video MP4 o MOV.' });
      return;
    }
    if (file.size > 300 * 1024 * 1024) return setError('El video supera los 300 MB.');
    setVideo({ original: file, name: file.name, status: 'uploading', progress: 0 });
    const meta = await readVideo(file);
    setVideo((v) => v?.original === file ? { ...v, preview: meta.url, duration: meta.duration, status: 'ready' } : v);
  }

  async function videoFile() {
    if (video.file) return video.file;
    const upload = await prepareVideo(video.original);
    if (upload.type !== 'video') throw new Error('En TikTok se publica un video MP4 o MOV.');
    setVideo((v) => v?.original === video.original ? { ...v, file: upload.file } : v);
    return upload.file;
  }

  const body = (file) => ({
    network: 'tiktok', campaignId: binding.campaignId,
    items: [{ file }],
    caption: title,
    thumbOffsetSec: thumbSec,
    tiktok: { privacy, allowComment, allowDuet, allowStitch, disclose, yourBrand, branded },
    when,
    scheduledLocal: when === 'later' ? at : undefined,
  });

  async function check() {
    setBusy('check');
    setError('');
    setResult(null);
    try {
      const r = await api.publishCheck(body(await videoFile()));
      setResult({ kind: 'check', at: r.post.scheduledAt, now: r.post.now });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function submit() {
    if (when === 'now' && !(await confirm({
      title: '¿Publicar en TikTok ahora?',
      description: `Se subirá el video a ${account || 'tu cuenta'} con privacidad «${PRIVACY_LABEL[privacy]}».`,
      confirmLabel: 'Publicar',
    }))) return;
    setBusy('submit');
    setError('');
    setResult(null);
    try {
      const r = await api.publishCreate(body(await videoFile()));
      if (video?.preview) URL.revokeObjectURL(video.preview);
      setVideo(null); // el archivo ya es de la publicación: no se borra
      bind({});
      setTitle('');
      setThumbSec('');
      setPrivacy('');
      setAllowComment(false);
      setAllowDuet(false);
      setAllowStitch(false);
      setDisclose(false);
      setYourBrand(false);
      setBranded(false);
      setWhen('now');
      setResult({ kind: 'done', post: r.post });
      onCreated();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  const returnNotice = returned && (returned.ok
    ? <Notice title="TikTok quedó conectado">Ya puedes publicar videos en tu cuenta de TikTok desde aquí.</Notice>
    : <ErrorAlert title="No se conectó TikTok">{returned.message || 'Vuelve a intentarlo.'}</ErrorAlert>);

  if (!status) {
    return (
      <Card className="page-section my-4">
        <CardContent>{statusError ? <ErrorAlert>{statusError}</ErrorAlert> : <Loading />}</CardContent>
      </Card>
    );
  }

  const library = <Library network="tiktok" items={video?.original ? [video] : []}
    draft={{ kind: 'TikTok', caption: title, when, at, thumbSec, disclose, branded, yourBrand }}
    binding={binding} bind={bind} lock={setBusy}
    apply={({ caption }) => { if (caption) setTitle(caption); setResult(null); }}
    busy={Boolean(busy) || video?.status === 'uploading'} pick={addFile}
    restore={({ draft, files }) => {
      setTitle(draft.caption); setThumbSec(draft.thumbSec); setWhen(draft.when); setAt(draft.at);
      setDisclose(Boolean(draft.disclose)); setYourBrand(Boolean(draft.yourBrand)); setBranded(Boolean(draft.branded));
      setPrivacy(''); setAllowComment(false); setAllowStitch(false); setAllowDuet(false); setResult(null);
      if (files[0]) addFile(files[0]); else clearVideo();
    }} />;

  if (!status.configured || !status.connected) {
    return (
      <Card className="page-section my-4">
        {confirmDialog}
        <CardHeader>
          <CardTitle>Publicar en TikTok</CardTitle>
          <CardDescription>Conecta tu cuenta de TikTok para subir videos y programarlos desde FlashReply.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {returnNotice}
          {library}
          {status.error && <ErrorAlert>{status.error}</ErrorAlert>}
          {!status.configured ? <Setup status={status} /> : (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyTitle>Tu cuenta de TikTok no está conectada</EmptyTitle>
                <EmptyDescription>Te llevamos a TikTok para que autorices a FlashReply a publicar videos. Puedes quitar el acceso cuando quieras.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={connect} disabled={busy === 'connect'}>{busy === 'connect' ? 'Abriendo TikTok…' : 'Conectar TikTok'}</Button>
              </EmptyContent>
            </Empty>
          )}
          <ErrorAlert>{error}</ErrorAlert>
        </CardContent>
      </Card>
    );
  }

  const fileButton = (
    <Button variant="outline" asChild>
      <label className="cursor-pointer">
        <Upload />{video ? 'Cambiar video' : 'Elegir video'}
        <input type="file" className="sr-only" accept="video/mp4,video/quicktime,.mp4,.mov" onChange={(e) => { addFile(e.target.files[0]); e.target.value = ''; }} />
      </label>
    </Button>
  );

  return (
    <Card className="page-section my-4">
      {confirmDialog}
      <CardHeader>
        <CardTitle>Nueva publicación en TikTok</CardTitle>
        <CardDescription>{creator ? <>Se publica en <span className="font-medium text-foreground">{account}</span>.</> : 'No se pudieron leer los datos de la cuenta.'}</CardDescription>
        <CardAction><Button variant="ghost" size="sm" onClick={disconnect} disabled={Boolean(busy)}>Desconectar</Button></CardAction>
      </CardHeader>
      <CardContent className="grid gap-6">
        {returnNotice}
        {library}
        {status.error && <ErrorAlert title="TikTok no respondió">{status.error}</ErrorAlert>}
        {!status.audited && (
          <Notice title="Por ahora, solo tú los verás">
            Mientras TikTok no apruebe la app, los videos quedan en «Solo yo», y TikTok pide que tu cuenta esté en privado al publicar (Perfil › Configuración y privacidad › Privacidad › Cuenta privada). Cuando TikTok apruebe la app, agrega TIKTOK_AUDITED=1 en Railway para elegir Todos, Amigos o Seguidores.
          </Notice>
        )}

        <div
          className="grid gap-3"
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); addFile(e.dataTransfer.files[0]); }}
        >
          {video ? (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_1fr] sm:items-start">
              {video.preview
                ? <video className="aspect-[9/16] max-h-80 w-full max-w-48 rounded-md bg-muted object-contain sm:max-w-none" src={video.preview} controls muted playsInline preload="metadata" aria-label="Vista previa del video" />
                : <div className="grid aspect-[9/16] max-h-80 w-full max-w-48 place-items-center rounded-md bg-muted text-sm text-muted-foreground">Sin vista previa</div>}
              <div className="grid min-w-0 gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium" title={video.name}>{video.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {[video.status === 'uploading' && `Subiendo ${Math.round((video.progress || 0) * 100)}%`, video.duration > 0 && `${Math.round(video.duration)} s`, maxDuration && `máximo ${maxDuration} s en tu cuenta`].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <Button variant="ghost" size="icon" aria-label="Quitar el video" title="Quitar" onClick={clearVideo}><X /></Button>
                </div>
                {video.status === 'uploading' && <Progress value={Math.round((video.progress || 0) * 100)} />}
                <div>{fileButton}</div>
              </div>
            </div>
          ) : (
            <Empty className={cn('border border-dashed', drag && 'border-primary')}>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Upload /></EmptyMedia>
                <EmptyTitle>Elige el video</EmptyTitle>
                <EmptyDescription>MP4 o MOV, vertical (9:16) se ve mejor{maxDuration ? `, hasta ${Math.floor(maxDuration / 60)} min` : ''}. O arrástralo aquí.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{fileButton}</EmptyContent>
            </Empty>
          )}
        </div>

        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="tt-title">Descripción</Label>
            <span className={cn('text-xs text-muted-foreground', title.length > MAX_TITLE && 'text-destructive')}>{title.length}/{MAX_TITLE}</span>
          </div>
          <Textarea id="tt-title" rows={4} value={title} placeholder="Escribe la descripción, con #hashtags y @menciones si quieres." onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="tt-privacy">Quién puede verlo</Label>
            <Select value={privacy} onValueChange={setPrivacy}>
              <SelectTrigger id="tt-privacy" className="w-full"><SelectValue placeholder="Elige una opción" /></SelectTrigger>
              <SelectContent>
                {options.map((o) => {
                  const off = !allowed(o) || (o === 'SELF_ONLY' && branded);
                  return (
                    <SelectItem key={o} value={o} disabled={off} title={o === 'SELF_ONLY' && branded ? 'El contenido de marca no puede ser privado.' : undefined}>
                      {PRIVACY_LABEL[o] || o}{!allowed(o) ? ' · cuando TikTok apruebe la app' : ''}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="tt-thumb">Portada en el segundo (opcional)</Label>
            <Input id="tt-thumb" type="number" min="0" step="0.5" className="w-24" value={thumbSec} placeholder="0" onChange={(e) => setThumbSec(e.target.value)} />
          </div>
        </div>

        <div className="grid gap-3">
          <Label>Permitir a otros</Label>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {[
              ['tt-comment', 'Comentarios', allowComment, setAllowComment, creator?.comment_disabled],
              ['tt-duet', 'Dúos', allowDuet, setAllowDuet, creator?.duet_disabled],
              ['tt-stitch', 'Stitch', allowStitch, setAllowStitch, creator?.stitch_disabled],
            ].map(([id, label, value, set, off]) => (
              <div key={id} className="flex items-center gap-2">
                <Checkbox id={id} checked={value && !off} disabled={off} onCheckedChange={(c) => set(c === true)} />
                <Label htmlFor={id} className={cn('font-normal', off && 'text-muted-foreground')}>{label}{off ? ' (apagado en tu TikTok)' : ''}</Label>
              </div>
            ))}
          </div>
        </div>

        <Separator />

        <div className="grid gap-3">
          <div className="flex items-start gap-3">
            <Switch id="tt-disclose" checked={disclose} onCheckedChange={(c) => { setDisclose(c); if (!c) { setYourBrand(false); setBranded(false); } }} />
            <div className="grid gap-1">
              <Label htmlFor="tt-disclose">Divulgar contenido comercial</Label>
              <p className="m-0 text-sm text-muted-foreground">Actívalo si el video promociona una marca, un producto o un servicio.</p>
            </div>
          </div>
          {disclose && (
            <div className="grid gap-3 pl-12">
              <div className="flex items-start gap-2">
                <Checkbox id="tt-yourbrand" checked={yourBrand} onCheckedChange={(c) => setYourBrand(c === true)} />
                <div className="grid gap-1">
                  <Label htmlFor="tt-yourbrand" className="font-normal">Tu marca</Label>
                  <p className="m-0 text-xs text-muted-foreground">Te promocionas a ti o a tu negocio.</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Checkbox id="tt-branded" checked={branded} onCheckedChange={(c) => { setBranded(c === true); if (c === true && privacy === 'SELF_ONLY') setPrivacy(''); }} />
                <div className="grid gap-1">
                  <Label htmlFor="tt-branded" className="font-normal">Contenido de marca</Label>
                  <p className="m-0 text-xs text-muted-foreground">Promocionas a otra marca o a un tercero. No puede ser privado.</p>
                </div>
              </div>
              {(yourBrand || branded) && (
                <p className="m-0 text-sm text-muted-foreground">El video se etiquetará como «{branded ? 'Colaboración pagada' : 'Contenido promocional'}».</p>
              )}
            </div>
          )}
        </div>

        <Separator />

        <div className="grid gap-3">
          <Label>Cuándo</Label>
          <RadioGroup value={when} onValueChange={setWhen}>
            <div className="flex items-center gap-3">
              <RadioGroupItem id="tt-now" value="now" />
              <Label htmlFor="tt-now" className="font-normal">Publicar ahora</Label>
            </div>
            <div className="flex items-center gap-3">
              <RadioGroupItem id="tt-later" value="later" />
              <Label htmlFor="tt-later" className="font-normal">Programar</Label>
            </div>
          </RadioGroup>
          {when === 'later' && (
            <div className="flex flex-wrap items-center gap-2">
              <Input type="datetime-local" className="w-auto" value={at} min={localInput(Date.now(), tz)} onChange={(e) => setAt(e.target.value)} aria-label="Día y hora" />
              <span className="text-sm text-muted-foreground">Hora de {tz === 'America/Santiago' ? 'Chile' : tz}</span>
            </div>
          )}
        </div>

        {problems.length > 0 && (
          <ErrorAlert title="TikTok la rechazaría">
            <ul className="m-0 list-disc pl-4">{problems.map((pr) => <li key={pr}>{pr}</li>)}</ul>
          </ErrorAlert>
        )}
        <ErrorAlert>{error}</ErrorAlert>
        {result?.kind === 'check' && (
          <Notice title="Todo en orden: TikTok debería aceptarla">
            {result.now ? 'Se publicaría ahora' : `Se publicaría el ${fmtWhen(result.at, tz)}`}. No se envió nada a TikTok.
          </Notice>
        )}
        {result?.kind === 'done' && <Outcome post={[...info.scheduled, ...info.history].find((x) => x.id === result.post.id) || result.post} tz={tz} />}

        <p className="m-0 text-sm text-muted-foreground">
          {branded
            ? <>Al publicar, aceptas la {ext({ href: BRANDED_URL, children: 'Política de contenido de marca' })} y la {ext({ href: MUSIC_URL, children: 'Confirmación de uso de música' })} de TikTok.</>
            : <>Al publicar, aceptas la {ext({ href: MUSIC_URL, children: 'Confirmación de uso de música' })} de TikTok.</>}
        </p>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button variant="outline" onClick={check} disabled={!ready || Boolean(busy)}>{busy === 'check' ? 'Revisando…' : 'Revisar sin publicar'}</Button>
        <Button onClick={submit} disabled={!ready || Boolean(busy)} title={disclose && !yourBrand && !branded ? 'Indica si el video te promociona a ti, a un tercero o a ambos.' : undefined}>
          {busy === 'submit' ? 'Guardando…' : when === 'now' ? 'Publicar en TikTok' : 'Programar'}
        </Button>
        {video?.status === 'uploading' && <span className="text-sm text-muted-foreground">Espera a que termine de subir el video.</span>}
        {video?.status === 'ready' && !privacy && <span className="text-sm text-muted-foreground">Elige quién puede verlo.</span>}
      </CardFooter>
    </Card>
  );
}
