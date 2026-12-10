import { ArrowUp, ArrowDown, ChevronLeft, ChevronRight, Trash2, Star } from 'lucide-react'
import {IconButton} from '../../ui/CompactControls'
import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react'
import { useAdminEventRead } from './useAdminEvent'
import { cleanupEventImages, getAdminRevisionImages, uploadEventPhotoFiles } from './eventPhotosApi'
import { photoFailure, photoPreparationError } from './eventPhotoErrors'
import { supabase } from '../../lib/supabase'
import useAsyncLoad from '../../lib/useAsyncLoad'
import { rpc } from '../postsApi'
import { LocalImagePreview } from '../PostImages'
import { validatePostImages } from '../postImagesApi'
import useClubRefresh from '../useClubRefresh'
import { array, id, integer, object, oneOf, text } from './contracts'
import EventArtwork from './EventArtwork'

const schema = array(object({ image_id: id('image'), path: text, mime_type: oneOf('image/jpeg', 'image/png', 'image/webp'), position: integer }))
type Photo = ReturnType<typeof schema>[number]
const bucket = () => supabase.storage.from('club-event-images')
const missing = (e: unknown) => !!e && typeof e === 'object' && 'code' in e && ['42883', 'PGRST202'].includes(String(e.code))
function EventImage({ path, editorial = false, alt = 'Event photograph' }: { path: string; editorial?: boolean; alt?: string }) {
  const focus = useClubRefresh()
  return <EventImageRequest key={`${path}:${focus.revision}`} path={path} editorial={editorial} alt={alt} />
}
function EventImageRequest({ path, editorial, alt }: { path: string; editorial: boolean; alt: string }) {
  const [url, setUrl] = useState(''), [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController(); let local = ''
    void (async () => {
      try {
        const { data, error } = await bucket().download(path, undefined, { signal: controller.signal, cache: 'no-store' })
        if (error || !data || !['image/jpeg', 'image/png', 'image/webp'].includes(data.type)) throw error || Error('Invalid image')
        if (!controller.signal.aborted) { local = URL.createObjectURL(data); setUrl(local); setError('') }
      } catch (cause) { if (!controller.signal.aborted) setError(`Image unavailable. ${photoFailure('download', cause).message}`) }
    })()
    return () => { controller.abort(); if (local) URL.revokeObjectURL(local) }
  }, [path])
  // Key the DOM by refresh revision so an old URL cannot survive revalidation.
  if (editorial) return url ? <img className="event-photo" src={url} alt={alt} decoding="async" /> : <EventArtwork />
  return error ? <p>{error}</p> : url ? <img className="event-photo" src={url} alt={alt} loading="lazy" /> : <p role="status">Loading Event image…</p>
}
type PhotoSource = { eventId: string; planId?: never } | { planId: string; eventId?: never }
export function EventPhotos({ eventId, planId, coverOnly = false, editorial = false, allowPhoto = true }: PhotoSource & {
  coverOnly?: boolean; editorial?: boolean; allowPhoto?: boolean
}) {
  const focus = useClubRefresh()
  const load = useCallback(async (signal: AbortSignal) => {
    if (!allowPhoto) return []
    try { return schema(await rpc('get_club_event_images', { p_event_id: eventId ?? null, p_plan_id: planId ?? null }, signal)) }
    catch (e) { if (missing(e)) return []; throw e }
  }, [allowPhoto, eventId, planId])
  const read = useAsyncLoad(load, 'Event photos unavailable.', focus.revision)
  if (editorial) return <EventPhotoGallery key={`${eventId}:${focus.revision}`} photos={read?.data ?? []} coverOnly={coverOnly} />
  return <div className={coverOnly ? 'event-cover' : 'event-photo-gallery'}>{read?.data?.slice(0, coverOnly ? 1 : 5).map(p => <EventImage key={`${p.image_id}:${focus.revision}`} path={p.path} />)}</div>
}

function EventPhotoGallery({ photos, coverOnly }: { photos: Photo[]; coverOnly: boolean }) {
  const [choice, setChoice] = useState(0)
  const visible = photos.slice(0, coverOnly ? 1 : 5)
  const index = choice < visible.length ? choice : 0
  const selected = visible[index]
  const step = (delta: number) => setChoice((index + delta + visible.length) % visible.length)
  return <div className="student-event-gallery" onKeyDown={event => {
    if (visible.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }}>
    <div className="student-event-gallery-image">
      {selected ? <EventImage key={selected.image_id} path={selected.path} editorial alt={coverOnly ? '' : `Event photograph ${index + 1} of ${visible.length}`} /> : <EventArtwork />}
    </div>
    {visible.length > 1 && <div className="student-event-photo-picker" role="group" aria-label="Event photographs">
      <IconButton label="Previous photograph" onClick={() => step(-1)}><ChevronLeft size={16} aria-hidden="true" /></IconButton>
      <div className="student-event-photo-indicators" aria-hidden="true">{visible.map((photo, position) =>
        <span key={photo.image_id} data-current={position === index || undefined} />)}</div>
      <span className="activity-sr-only" role="status">Photograph {index + 1} of {visible.length}</span>
      <IconButton label="Next photograph" onClick={() => step(1)}><ChevronRight size={16} aria-hidden="true" /></IconButton>
    </div>}
  </div>
}

export function AdminRevisionPhotos({ userId, revisionId, initiallyOpen = false, presentation = 'gallery' }: { userId: string; revisionId: string; initiallyOpen?: boolean; presentation?: 'gallery' | 'review' }) {
 return <RevisionPhotoInspection key={`${userId}:${revisionId}`} userId={userId} revisionId={revisionId} initiallyOpen={initiallyOpen || presentation === 'review'} presentation={presentation} />
}
function RevisionPhotoInspection({ userId, revisionId, initiallyOpen, presentation }: { userId: string; revisionId: string; initiallyOpen: boolean; presentation: 'gallery' | 'review' }) {
 const [open, setOpen] = useState(initiallyOpen)
 const focus = useClubRefresh()
 const load = useCallback((signal: AbortSignal) => open ? getAdminRevisionImages(revisionId, signal) : Promise.resolve([]), [revisionId, open])
 const read = useAdminEventRead(userId, load, focus.revision)
 if (presentation === 'review') return <section className="admin-review-media" aria-label="Submitted Event photos">
   {!read && <p role="status">Loading submitted photos…</p>}{read?.error && <p role="alert">{read.error}</p>}
   {read?.data?.length === 0 && <div className="admin-review-media-empty"><span aria-hidden="true">▧</span><p>No Event photos attached</p></div>}
   {read?.data && read.data.length > 0 && <div className="admin-review-photo-grid">{read.data.map((p,index)=><figure key={p.image_id} className={index===0?'admin-review-cover':undefined}><EventImage key={`${p.image_id}:${focus.revision}`} path={p.path}/><figcaption>{index===0?'Submitted cover photo':`Event photo ${index+1}`}</figcaption></figure>)}</div>}
 </section>
 return <section aria-label="Immutable revision photos"><button type="button" className="clubs-secondary" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Hide revision photos' : 'Inspect revision photos'}</button>
   {open && <>{!read && <p role="status">Checking administrator photo access…</p>}{read?.error && <p role="alert">{read.error}</p>}{read?.data?.length === 0 && <p>No photos in this revision.</p>}
   <div className="event-photo-gallery">{read?.data?.map(p => <div key={p.image_id}><EventImage key={`${p.image_id}:${focus.revision}`} path={p.path} /><small>{p.position === 0 ? 'Cover photo' : 'Additional Event photo'}</small></div>)}</div></>}
 </section>
}

export default function EventPhotoEditor({ planId, prepare, published = false, disabled = false, revalidating = false, onDirty }: { onDirty?: () => void; disabled?: boolean; revalidating?: boolean; published?: boolean; planId: string; prepare: RefObject<(() => Promise<string[] | undefined>) | null> }) {
  const [files, setFiles] = useState<File[]>([]), [selected, setSelected] = useState<Photo[] | null>(null)
  const [cover, setCover] = useState<File | string | null>(null)
  const [order, setOrder] = useState<(File | string)[]>([])
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const lock = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      if (await rpc('get_club_event_media_features', {}, signal) !== true) return null
      return schema(await rpc('get_club_event_images', { p_plan_id: planId, p_event_id: null }, signal))
    } catch (e) { if (missing(e)) return null; throw e }
  }, [planId])
  const read = useAsyncLoad(load, 'Could not verify draft photos. Close and reopen before saving.', 0, 0, photoPreparationError)
  const retained = useMemo(() => selected ?? read?.data ?? [], [selected, read?.data])
  const photoOrder = useMemo(() => {
    const all: (File | string)[] = [...retained.map(p => p.image_id), ...files]
    const arranged = [...order.filter(item => all.includes(item)), ...all.filter(item => !order.includes(item))]
    return cover && all.includes(cover) ? [cover, ...arranged.filter(item => item !== cover)] : arranged
  }, [retained, files, order, cover])
  function move<T>(items: T[], from: number, to: number) {
    const result = [...items]; result.splice(to, 0, ...result.splice(from, 1)); return result
  }
  useImperativeHandle(prepare, () => async () => {
      if (revalidating || !read || read.error || lock.current) throw photoFailure('preparation', { code: revalidating ? 'PHOTO_REVALIDATING' : 'PHOTO_NOT_READY' })
      if (read.data === null) return undefined
      // Unchanged published photos inherit the exact base revision in PostgreSQL.
      // Do not upload or resubmit unchanged IDs. The caller still rechecks Event authority/version.
      if (published && selected===null && !files.length && !cover && !order.length) return undefined
      const staged = await uploadEventPhotoFiles(planId, files, retained.length)
      return photoOrder.map(item => typeof item === 'string' ? item : staged[files.indexOf(item)])
  }, [planId, read, retained, files, photoOrder, revalidating,published,selected,cover,order])
  return <section className="clubs-card" aria-label="Event photos"><h3>Event photos</h3>
    {!read && <p role="status">Checking Event image support…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {read?.data === null && <p>Event photo controls are unavailable. Verify the deployed photo RPCs, execution permissions and PostgREST schema cache. Existing text-only arrangements remain available.</p>}
    {read?.data && <><p>The first image is the cover. Up to five JPEG, PNG or WebP photos, 5 MB each. Photos become effective with the published arrangement revision.</p>
      <label htmlFor={inputId}>Event photos (optional)</label><input id={inputId} ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || disabled} onChange={async e => {
        const next = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ''
        if (lock.current) return
        lock.current = true; setBusy(true); setError('')
        try { await validatePostImages(next, retained.length + files.length); setFiles(current => [...current, ...next]); if(next.length) onDirty?.() }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Choose valid images.') }
        finally { lock.current = false; setBusy(false) }
      }} /><button className="clubs-secondary" type="button" disabled={busy || disabled} onClick={() => input.current?.click()}>Choose Event photos</button><p>{retained.length + files.length} of 5 selected · {published ? 'Included in the submitted revision' : 'Saved with Save Draft'}</p>
      <div className="post-images">{photoOrder.map((item, n) => {
        const saved = typeof item === 'string' ? retained.find(p => p.image_id === item) : undefined
        const file = typeof item === 'string' ? undefined : item
        return <div key={saved?.image_id ?? 'file-' + files.indexOf(file!)}>
          {saved ? <EventImage path={saved.path} /> : <LocalImagePreview file={file!} />}
          <small>{file?.name}{n === 0 ? ' · Cover photo' : ' · Additional photo'}</small>
          <IconButton label="Use as cover" disabled={busy || disabled || n===0} onClick={() => { onDirty?.(); setCover(item) }}><Star size={16} aria-hidden="true" /></IconButton>
          <IconButton label="Move photo earlier" disabled={busy || disabled || n === 0} onClick={() => { onDirty?.(); setOrder(move(photoOrder, n, n - 1)); setCover(null) }}><ArrowUp size={16} aria-hidden="true" /></IconButton>
          <IconButton label="Move photo later" disabled={busy || disabled || n === photoOrder.length - 1} onClick={() => { onDirty?.(); setOrder(move(photoOrder, n, n + 1)); setCover(null) }}><ArrowDown size={16} aria-hidden="true" /></IconButton>
          <IconButton label={saved ? 'Remove photo' : 'Remove selected photo'} disabled={busy || disabled} onClick={() => {
            onDirty?.()
            if (cover === item) setCover(null)
            setOrder(photoOrder.filter(key => key !== item))
            if (saved) setSelected(retained.filter(p => p.image_id !== saved.image_id))
            else setFiles(current => current.filter(f => f !== file))
          }}><Trash2 size={16} aria-hidden="true" /></IconButton>
        </div>
      })}</div>
      <details className="event-context-help"><summary>Upload cleanup</summary><button className="clubs-secondary" disabled={busy || disabled} onClick={async () => { setBusy(true); setNotice(''); try { await cleanupEventImages(planId); setNotice('Unused uploads cleaned up.') } catch (cause) { setError(photoFailure('cleanup', cause).message) } finally { setBusy(false) } }}>Clean up unused Event images</button></details>
    </>}{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </section>
}
