import { useEffect, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ErrorAlert } from '@/components/notice';
import { useConfirm } from '@/components/confirm';
import { renderPhoto } from './lib/framing';
import { mediaUrl } from './publishShared';
import { api, call, uploadFile } from './api';
import { libraryApi, downloadAsset } from './libraryApi';
import { campaignTemplate } from './campaign';
import { proposal } from './batchSlots';
import { localTime, shiftDay } from './calendarData';
import { selectClass } from './Views';
import { newRule } from './PublishAutomation';

const days = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const audiences = [['MANUAL', 'Prueba manual'], ['SS_PERFORMANCE', 'Prueba por rendimiento'], ['', 'Normal + feed'], ['reels', 'Solo Reels']];
const audience = (draft) => draft.graduation || (draft.shareToFeed === false ? 'reels' : '');
const audienceFields = (v) => ({ graduation: v === 'reels' ? '' : v, shareToFeed: v !== 'reels' });
const trial = (v) => ['MANUAL', 'SS_PERFORMANCE'].includes(v);

function Audience({ value, change }) {
  return <select aria-label="Audiencia" className={selectClass + ' w-full'} value={value} onChange={(e) => change(e.target.value)}>
    {audiences.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select>;
}

function defaults(asset, campaign, batchId) {
  const { caption, prefs } = campaign ? campaignTemplate(campaign) : {};
  const rule = newRule();
  if (prefs) rule.prefs = { ...rule.prefs, ...prefs };
  return { asset, selected: true, draft: { batchId, kind: 'reel', when: 'later', at: '', campaignId: campaign?.id || '',
    caption: caption || '', thumbSec: '', rule, ...audienceFields('MANUAL') } };
}

function CoverSelect({ photos, value, change }) {
  if (!photos.length) return null;
  return <select className={selectClass + ' w-full'} aria-label="Imagen de portada" value={value || ''} onChange={(e) => change(e.target.value)}>
    <option value="">Fotograma</option>
    {photos.map((photo) => <option key={photo.id} value={photo.id}>{photo.name}</option>)}
  </select>;
}

async function prepareCover(photo) {
  const preview = URL.createObjectURL(await downloadAsset(photo));
  try {
    const jpg = await renderPhoto({ preview }, '9:16');
    return (await uploadFile('/publish/media', jpg)).file;
  } finally { URL.revokeObjectURL(preview); }
}

export function ReelBatch({ assets, photos, campaign, entries, close, refresh, onCreated }) {
  const [rows, setRows] = useState(() => {
    if (entries) return entries.map((entry) => ({ entry, draft: entry.draft, selected: true, asset: assets.find((a) => a.id === entry.files[0].assetId) }));
    const batchId = crypto.randomUUID();
    return assets.map((asset) => defaults(asset, campaign, batchId));
  });
  const [calendar, setCalendar] = useState(null);
  const [start, setStart] = useState('');
  const [time, setTime] = useState('19:00');
  const [weekdays, setDays] = useState([1, 3, 5]);
  const [mode, setMode] = useState('MANUAL');
  const [caption, setCaption] = useState(campaign ? campaignTemplate(campaign).caption : '');
  const [thumb, setThumb] = useState('');
  const [coverId, setCoverId] = useState('');
  const covers = useRef(new Map());
  const kept = useRef(new Set());
  useEffect(() => () => {
    for (const file of covers.current.values()) {
      if (!kept.current.has(file)) api.publishDeleteFile(file).catch(() => {});
    }
  }, []);
  const [busy, setBusy] = useState('');
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, dialog] = useConfirm();
  const scroller = useRef(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [review]);
  const selected = rows.filter((r) => r.selected && !r.done);
  const ready = selected.filter((r) => r.token);
  const live = ready.filter((r) => r.live);
  const responseTemplate = campaign && campaignTemplate(campaign).prefs;

  function assignTimes(list, data, first) {
    const target = (row) => row.selected && !row.done && !row.draft.customTime;
    const taken = list.filter((r) => !target(r)).map((r) => r.draft.at);
    const slots = proposal({ ...data, start: first, weekdays, time, count: list.length, taken });
    return list.map((r) => target(r) ? { ...r, draft: { ...r.draft, at: slots.shift() || '' } } : r);
  }

  useEffect(() => {
    let active = true;
    Promise.all([api.calendar(), api.publishList()]).then(([agenda, posts]) => {
      if (!active) return;
      const data = { events: agenda.events, posts: posts.scheduled, zone: posts.timeZone };
      const first = shiftDay(localTime(Date.now(), data.zone), 1).slice(0, 10);
      setStart(first); setCalendar(data);
      setRows((list) => entries ? list.map((row) => {
        const done = [...posts.scheduled, ...posts.history].some((p) => p.batchDraftId === row.entry.id);
        return { ...row, done, selected: !done };
      }) : assignTimes(list, data, first));
    }).catch((e) => setError(e.message));
    return () => { active = false; };
  }, []);

  function change(i, patch) {
    setNotice('');
    setRows((list) => list.map((r, j) => j === i ? { ...r, ...patch, error: '', token: null } : r));
  }

  function template() {
    setRows((list) => list.map((r) => {
      if (r.done || !r.selected || r.draft.custom) return r;
      const rule = newRule();
      if (responseTemplate) {
        rule.prefs = { ...rule.prefs, ...responseTemplate };
        rule.enabled = !trial(mode);
      }
      return { ...r, live: false, draft: { ...r.draft, ...audienceFields(mode), caption, thumbSec: thumb, cover: coverId ? { assetId: coverId } : null, rule } };
    }));
    setNotice('Plantilla aplicada. Se conservaron los ajustes individuales.');
  }

  async function save(check) {
    setError(''); setNotice(''); setBusy('Guardando…');
    const updated = [...rows];
    try {
      for (const [i, row] of rows.entries()) {
        if (row.done || !row.selected) continue;
        const entry = await libraryApi.save({ type: 'draft', network: 'instagram', files: [{ assetId: row.asset.id }], draft: row.draft }, row.entry);
        updated[i] = { ...row, entry, error: '', token: null };
      }
      if (check) {
        setBusy('Revisando…');
        const pending = updated.filter((r) => r.selected && !r.done);
        for (const row of pending) {
          const id = row.draft.cover?.assetId;
          row.coverFile = undefined;
          if (!id) continue;
          try {
            if (!covers.current.has(id)) covers.current.set(id, await prepareCover(photos.find((p) => p.id === id)));
            row.coverFile = covers.current.get(id);
          } catch (e) { row.error = e.message; }
        }
        const response = await call('/publish/batch/review', { method: 'POST', body: {
          rows: pending.map(({ entry, live, coverFile }) => ({ id: entry.id, version: entry.version, live: Boolean(live), coverFile })),
        } });
        pending.forEach((r, i) => Object.assign(r, response.results[i]));
        setReview(response);
      } else setNotice('Borradores guardados en la cuenta · ' + selected.length);
    } catch (e) { setError(e.message); }
    finally {
      setRows(updated);
      setBusy('');
      refresh().catch((e) => setError(e.message));
    }
  }

  async function schedule() {
    if (!await confirm({ title: '¿Programar ' + ready.length + ' reels en Instagram?',
      description: 'Se publicarán en los horarios revisados. ' + (live.length ? live.length + ' tendrán respuestas automáticas reales.' : 'No se enviarán respuestas reales.'),
      confirmLabel: live.length ? 'Confirmar programación y envíos reales' : 'Confirmar programación' })) return;
    setError('');
    const updated = [...rows];
    let saved = 0;
    for (const [i, row] of rows.entries()) {
      if (!row.selected || !row.token || row.done) continue;
      setBusy('Programando ' + (saved + 1) + ' de ' + ready.length + '…');
      try {
        const result = await call('/publish/batch/schedule', { method: 'POST', body: { id: row.entry.id, token: row.token, confirmLive: !!row.live } });
        updated[i] = { ...row, done: true, selected: false, token: null, repeated: result.repeated };
        if (row.coverFile) kept.current.add(row.coverFile);
        if (!result.repeated) saved++;
      } catch (e) { updated[i] = { ...row, token: null, error: e.message }; }
    }
    setRows(updated); setBusy(''); setNotice('Programados · ' + saved + ' de ' + ready.length);
    window.dispatchEvent(new Event('workspace-refresh'));
    onCreated();
  }

  return <Dialog.Root open onOpenChange={(open) => { if (!open && !busy) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
      <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[94dvh] w-[96vw] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border bg-background text-sm shadow-xl">
        {dialog}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b p-4">
          <div>
            <Dialog.Title className="font-semibold">{review ? 'Revisar programación' : 'Lote de reels'} · {campaign?.name || 'Instagram'}</Dialog.Title>
            <Dialog.Description className="text-xs text-muted-foreground">{review ? '@' + review.username + ' · Solo se programarán los reels revisados sin errores.' : 'Un borrador por video. Los reels de prueba son publicaciones reales.'} {calendar?.zone}</Dialog.Description>
          </div>
          <Dialog.Close asChild><Button size="icon-sm" variant="ghost" disabled={!!busy} aria-label="Cerrar lote"><X /></Button></Dialog.Close>
        </header>
        <div ref={scroller} className="min-h-0 overflow-y-auto overscroll-contain">
          <fieldset disabled={!!busy || !calendar} className="grid min-w-0 gap-4 p-4">
            {!calendar && !error && <p>Consultando la agenda…</p>}
            {!review && <>
              <div className="flex min-w-0 flex-wrap items-end gap-3">
                <label className="grid gap-1">Desde<Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
                <label className="grid gap-1">Hora<Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
                <div className="flex flex-wrap gap-1">{[1, 2, 3, 4, 5, 6, 0].map((d) => <Button key={d} size="icon-sm" variant={weekdays.includes(d) ? 'secondary' : 'outline'} aria-pressed={weekdays.includes(d)}
                  className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  onClick={() => setDays(weekdays.includes(d) ? weekdays.filter((v) => v !== d) : [...weekdays, d])}>{days[d]}</Button>)}</div>
                <Button variant="outline" disabled={!weekdays.length || !start || !time} onClick={() => setRows(assignTimes(rows, calendar, start))}>Proponer horarios</Button>
              </div>
              <p className="text-xs text-muted-foreground">Se omiten los eventos de la agenda y los horarios ya ocupados en los próximos 60 días. Al recalcular se respetan las horas editadas a mano.</p>
              <div className="grid min-w-0 items-end gap-3 rounded-lg bg-muted/50 p-3 lg:grid-cols-[1fr_210px_190px_auto]">
                <label className="grid gap-1">Descripción común<Input value={caption} placeholder="Texto del lanzamiento" onChange={(e) => setCaption(e.target.value)} /></label>
                <label className="grid gap-1">Audiencia<Audience value={mode} change={setMode} /></label>
                <div className="grid min-w-0 gap-1">
                  <CoverSelect photos={photos} value={coverId} change={setCoverId} />
                  {!coverId && <label className="flex items-center gap-2 text-xs">Portada (s)<Input className="w-24" type="number" min="0" step="0.1" placeholder="Auto" value={thumb} onChange={(e) => setThumb(e.target.value)} /></label>}
                </div>
                <Button variant="outline" disabled={!selected.length} onClick={template}>Aplicar a seleccionados</Button>
              </div>
            </>}
            {review?.limit && <p>Instagram · {review.limit.used} de {review.limit.total} publicaciones por API en las últimas 24 horas.</p>}
            <div className="grid min-w-0 divide-y">
              {rows.map((r, i) => {
                if (review && !r.selected && !r.done) return null;
                const d = r.draft;
                const edit = (values, extra) => change(i, { draft: { ...d, ...values }, ...extra });
                const prefs = d.rule.prefs;
                return <div key={r.asset.id} className="grid min-w-0 items-center gap-3 py-3 lg:grid-cols-[190px_1fr_200px_240px]">
                  <div className="flex min-w-0 items-center gap-2">
                    {!review && !r.done && <input type="checkbox" className="size-4 shrink-0 accent-primary" aria-label={'Incluir ' + r.asset.name} checked={r.selected} onChange={(e) => change(i, { selected: e.target.checked })} />}
                    {r.asset.thumbnail && <img className="size-12 rounded-md" src={r.asset.thumbnail} alt="" />}
                    <div className="min-w-0"><div className="truncate font-medium" title={r.asset.name}>{r.asset.name}</div>
                      <div className="text-xs text-muted-foreground">{r.asset.duration ? r.asset.duration.toFixed(1) + ' s' : 'Sin duración'}</div></div>
                  </div>
                  {r.done ? <p>{r.repeated ? 'Ya registrado' : 'Registrado'} · Ver en Programadas</p> : review ? <>
                    <div className="min-w-0 whitespace-pre-wrap wrap-anywhere">{d.caption || 'Sin descripción'}
                      {d.rule.enabled && <p className="mt-1 text-xs text-muted-foreground">{prefs.keywords || 'Todos los comentarios con texto'} · {[prefs.templates[0], prefs.publicReplies[0]].filter(Boolean).join(' · ')}</p>}
                    </div>
                    <div>{audiences.find(([id]) => id === audience(d))?.[1]}
                        {r.coverFile ? <img className="mt-1 w-14 rounded" src={mediaUrl(r.coverFile)} alt="Portada preparada" /> : <p className="text-xs">Portada · {d.cover ? 'Error' : d.thumbSec ? d.thumbSec + ' s' : 'Automática'}</p>}
                      </div>
                    <div>{d.at?.replace('T', ' ') || 'Sin horario'}<p className={r.live ? 'font-semibold text-destructive' : ''}>{d.rule.enabled ? r.live ? 'Respuestas reales' : 'Respuestas simuladas' : 'Sin respuestas'}</p></div>
                  </> : r.selected && <>
                    <div className="grid min-w-0 gap-1">
                      <Textarea aria-label={'Descripción de ' + r.asset.name} rows={2} value={d.caption} placeholder="Descripción" onChange={(e) => edit({ caption: e.target.value, custom: true })} />
                      {d.custom && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked onChange={() => edit({ custom: false })} />Conservar excepción</label>}
                    </div>
                    <div className="grid gap-2">
                      <Audience value={audience(d)} change={(v) => edit({ ...audienceFields(v), custom: true, rule: { ...d.rule, enabled: !trial(v) && !!(prefs.templates[0] || prefs.commentReplies[0] && prefs.mode === 'reply') } }, { live: false })} />
                      <CoverSelect photos={photos} value={d.cover?.assetId} change={(assetId) => edit({ cover: assetId ? { assetId } : null, custom: true })} />
                      {!d.cover && <label className="flex items-center gap-2 text-xs">Portada (s)<Input className="w-24" type="number" min="0" step="0.1" value={d.thumbSec} placeholder="Auto" onChange={(e) => edit({ thumbSec: e.target.value, custom: true })} /></label>}
                    </div>
                    <div className="grid min-w-0 gap-2">
                      <Input type="datetime-local" aria-label={'Horario de ' + r.asset.name} value={d.at} onChange={(e) => edit({ at: e.target.value, customTime: !!e.target.value })} />
                      {d.graduation || !(prefs.templates[0] || prefs.mode === 'reply' && prefs.commentReplies[0]) ? <span className="text-xs text-muted-foreground">Sin respuestas</span> :
                        <select aria-label={'Respuestas de ' + r.asset.name} className={selectClass} value={d.rule.enabled ? r.live ? 'live' : 'sim' : 'off'}
                          onChange={(e) => edit({ custom: true, rule: { ...d.rule, enabled: e.target.value !== 'off' } }, { live: e.target.value === 'live' })}>
                          <option value="off">Sin respuestas</option><option value="sim">Simular respuestas</option><option value="live">Respuestas reales</option>
                        </select>}
                    </div>
                  </>}
                  {r.error && <p className="text-destructive lg:col-span-full">{r.error}</p>}
                </div>;
              })}
            </div>
          </fieldset>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-background p-3 sm:p-4">
          <ErrorAlert>{error}</ErrorAlert>
          <span className="mr-auto text-xs text-muted-foreground" role="status">{busy || notice || (selected.length + ' seleccionados')}</span>
          {review ? <>
            <Button disabled={!!busy} variant="outline" onClick={() => { setReview(null); setNotice(''); }}>Volver a editar</Button>
            <Button disabled={!ready.length || !!busy} onClick={schedule}>Programar {ready.length}</Button>
          </> : <>
            <Button disabled={!calendar || !selected.length || !!busy} variant="outline" onClick={() => save(false)}>Guardar borradores</Button>
            <Button disabled={!calendar || !selected.length || !!busy} onClick={() => save(true)}>Guardar y revisar</Button>
          </>}
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
