import { MP4, QTFF, MP3, WAVE, FLAC, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';

function overlay(text, position) {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.font = 'bold 54px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000b';
  ctx.fillStyle = 'white';
  const lines = text.split('\n');
  return (sample) => {
    sample.draw(ctx, 0, 0, 720, 1280);
    lines.forEach((line, i) => {
      const y = position * 12.8 + (i - (lines.length - 1) / 2) * 64;
      ctx.strokeText(line, 360, y, 628);
      ctx.fillText(line, 360, y, 628);
    });
    return canvas;
  };
}

export async function renderReel(file, { start, end, text, position, audio, track, offset }, progress, signal) {
  const inputOf = (blob) => new Input({ formats: [MP4, QTFF, MP3, WAVE, FLAC], source: new BlobSource(blob) });
  const input = inputOf(file);
  const music = audio === 'file' && inputOf(track);
  const output = new Output({ target: new BufferTarget(), format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  const conversions = [];
  const abort = () => Promise.allSettled(conversions.map((c) => c.cancel()));
  const options = { output, composable: true, tracks: 'primary', showWarnings: false };
  try {
    signal.throwIfAborted();
    const video = await Conversion.init({
      ...options, input, trim: { start, end },
      video: { codec: 'avc', width: 720, height: 1280, fit: 'cover', frameRate: 30, forceTranscode: true,
        bitrate: 4000000, process: text ? overlay(text, position) : undefined },
      audio: audio === 'original' ? { codec: 'aac' } : { discard: true },
    });
    conversions.push(video);
    if (!video.utilizedTracks.some((t) => t.isVideoTrack())) throw new Error('Este navegador no pudo convertir el video a H.264. Prueba con otro archivo o dispositivo.');
    if (music) {
      const source = await music.getPrimaryAudioTrack();
      if (!source || await source.computeDuration() + 0.01 < offset + (end - start)) throw new Error('Elige una pista que cubra todo el recorte o ajusta el inicio del audio.');
      conversions.push(await Conversion.init({
        ...options, input: music, trim: { start: offset, end: offset + (end - start) },
        video: { discard: true }, audio: { codec: 'aac' },
      }));
    }
    if ((music || (audio === 'original' && await input.getPrimaryAudioTrack())) &&
        !conversions.some((c) => c.utilizedTracks.some((t) => t.isAudioTrack()))) {
      throw new Error('No se pudo convertir la pista a AAC. Prueba con audio M4A o selecciona Sin audio.');
    }
    video.onProgress = (n) => progress(Math.min(99, Math.round(n * 100)));
    signal.throwIfAborted();
    signal.addEventListener('abort', abort);
    await output.start();
    await Promise.all(conversions.map((c) => c.execute()));
    await output.finalize();
    return new File([output.target.buffer], file.name.replace(/\.[^.]*$/, '') + '-reel.mp4', { type: 'video/mp4' });
  } catch (error) {
    await abort();
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    input.dispose();
    if (music) music.dispose();
  }
}
