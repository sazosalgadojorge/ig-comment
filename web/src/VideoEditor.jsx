import { useEffect, useRef, useState } from 'react';
import { Scissors } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Progress } from '@/components/ui/progress';
import { ErrorAlert } from '@/components/notice';
import { selectClass } from './Views';

function Editor({ item, apply, close }) {
  const [start, setStart] = useState('0');
  const [end, setEnd] = useState(String(Math.min(90, Math.floor(item.duration * 100) / 100)));
  const [text, setText] = useState('');
  const [position, setPosition] = useState(50);
  const [audio, setAudio] = useState('original');
  const [track, setTrack] = useState(null);
  const [offset, setOffset] = useState('0');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const pending = useRef(null);
  const preview = useRef(null);
  const busy = progress != null;
  const duration = Number(end) - Number(start);
  const invalid = !start || !end || start < 0 || end > item.duration || duration < 3 || duration > 90;
  const needsTrack = audio === 'file' && (!track || !offset || offset < 0);
  useEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  async function prepare() {
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setProgress(0);
    preview.current?.pause();
    try {
      const { renderReel } = await import('./reelExport');
      const file = await renderReel(item.original, { start: +start, end: +end, text: text.trim(), position, audio, track, offset: +offset }, setProgress, controller.signal);
      if (!controller.signal.aborted) setResult({ file, url: URL.createObjectURL(file) });
    } catch (e) {
      if (!controller.signal.aborted) setError(/^(Elige |No se pudo |Este navegador )/.test(e.message) ? e.message :
        'No se pudo preparar la copia. Prueba un MP4 H.264 con audio AAC en un navegador actualizado.');
    } finally {
      pending.current = null;
      setProgress(null);
    }
  }

  return <Sheet open onOpenChange={(value) => { if (!value) close(); }}>
    <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
      <SheetHeader className="p-5">
        <SheetTitle>{result ? 'Revisa tu copia' : 'Editar reel'}</SheetTitle>
        <SheetDescription>MP4 vertical de 720 × 1280 px con recorte centrado. El archivo original se conserva. La edición se realiza en este dispositivo.</SheetDescription>
      </SheetHeader>
      <div className="grid min-w-0 gap-4 px-5 pb-6 text-sm">
        <video key={result?.url || item.key} ref={preview} src={result?.url || item.preview} controls playsInline
          muted={!result && audio !== 'original'} aria-label={result ? 'Copia editada' : 'Video original'}
          className="mx-auto aspect-[9/16] h-[32svh] rounded-xl bg-black object-cover"
          onTimeUpdate={(e) => { if (!result && !invalid && e.target.currentTime >= +end) e.target.pause(); }}
          onPlay={(e) => { if (!result && !invalid && (e.target.currentTime < +start || e.target.currentTime >= +end)) e.target.currentTime = +start; }} />
        {result ? <>
          <p className="text-center text-muted-foreground">{duration.toFixed(1)} s · {(result.file.size / 1048576).toFixed(1)} MB</p>
          <Button onClick={() => { apply(result.file); close(); }}>Usar copia</Button>
          <Button variant="outline" onClick={() => setResult(null)}>Ajustar edición</Button>
        </> : <>
          <fieldset className="grid min-w-0 gap-3" disabled={busy}>
            <div className="grid grid-cols-2 gap-3">
              <label>Inicio (s)<Input type="number" min="0" step="0.1" value={start} onChange={(e) => {
                setStart(e.target.value);
                if (preview.current && e.target.value) preview.current.currentTime = Math.max(0, +e.target.value);
              }} /></label>
              <label>Fin (s)<Input type="number" min="3" max={item.duration} step="0.01" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
            </div>
            <p className={invalid ? 'text-destructive' : 'text-muted-foreground'}>{invalid ? 'Elige entre 3 y 90 s dentro del video.' : 'Recorte de ' + duration.toFixed(1) + ' s'} · Original de {item.duration.toFixed(2)} s</p>
            <label>Texto sobre el video
              <Textarea rows={2} maxLength={72} placeholder="Hasta tres líneas" value={text} onChange={(e) => setText(e.target.value.split('\n').slice(0, 3).join('\n'))} />
            </label>
            {text && <label className="grid gap-2">Altura del texto
              <input type="range" min="12" max="85" value={position} onChange={(e) => setPosition(+e.target.value)} />
            </label>}
            <label>Audio del reel
              <select aria-label="Audio del reel" className={selectClass + ' w-full'} value={audio} onChange={(e) => setAudio(e.target.value)}>
                <option value="original">Conservar audio original</option>
                <option value="mute">Sin audio</option>
                <option value="file">Reemplazar con mi pista</option>
              </select>
            </label>
            {audio === 'file' && <>
              <Input aria-label="Mi pista" type="file" accept=".m4a,.mp3,.wav,.flac" onChange={(e) => setTrack(e.target.files[0])} />
              {track && <p className="truncate text-muted-foreground">{track.name}</p>}
              <label>Inicio del audio (s)<Input type="number" min="0" step="0.1" value={offset} onChange={(e) => setOffset(e.target.value)} /></label>
            </>}
          </fieldset>
          <ErrorAlert>{error}</ErrorAlert>
          {busy ? <>
            <Progress value={progress} /><Button variant="outline" onClick={() => pending.current?.abort()}>Cancelar edición · {progress}%</Button>
          </> : <>
            <p className="text-xs text-muted-foreground">Prepara la copia para revisar el texto y el audio antes de usarla en tu publicación.</p>
            <Button disabled={invalid || needsTrack} onClick={prepare}>Preparar copia</Button>
          </>}
        </>}
      </div>
    </SheetContent>
  </Sheet>;
}

export default function VideoEditor({ item, apply }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" onClick={() => setOpen(true)}><Scissors />Editar reel</Button>
    {open && <Editor item={item} apply={apply} close={() => setOpen(false)} />}
  </>;
}
