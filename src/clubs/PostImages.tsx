import { useCallback, useEffect, useRef, useState } from 'react'
import { cleanupPostImages, downloadPostImage, getPostImages, hasPostImageCleanup } from './postImagesApi'
import useAsyncLoad from '../lib/useAsyncLoad'
import useClubRefresh from './useClubRefresh'
import { watchAnnouncementModeration } from './usePostRefresh'
export function PostImageCleanupButton({ clubId, revision, report }: { clubId: string; revision: number; report: (message: string) => void }) {
  const focus = useClubRefresh()
  const [busy, setBusy] = useState(false)
  const load = useCallback((signal: AbortSignal) => hasPostImageCleanup(clubId, signal), [clubId])
  const result = useAsyncLoad(load, 'Image cleanup availability could not be checked. Refresh to retry.', revision + focus.revision)
  return <>{result?.error && <p role="status">{result.error}</p>}{result?.data === true && <button type="button" className="clubs-secondary" disabled={busy} onClick={async () => {
    if (busy) return
    setBusy(true); report('')
    try { await cleanupPostImages(clubId); report('Image cleanup completed.') }
    catch { report('Some unused images could not be cleaned up. Use Clean up uploads to retry; deleted posts remain hidden.') }
    finally { setBusy(false); focus.refresh() }
  }}>{busy ? 'Cleaning up…' : 'Clean up uploads'}</button>}</>
}
export function LocalImagePreview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const preview = URL.createObjectURL(file); let active = true
    queueMicrotask(() => { if (active) setUrl(preview) })
    return () => { active = false; URL.revokeObjectURL(preview) }
  }, [file])
  return <img src={url || undefined} alt="Selected attachment preview" />
}
export function PrivatePostImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    let controller: AbortController | undefined; let currentUrl = ''; let disposed = false
    const clear = () => { if (currentUrl) URL.revokeObjectURL(currentUrl); currentUrl = ''; setUrl(''); dialog.current?.close() }
    const load = async () => {
      controller?.abort(); controller = new AbortController(); const active = controller
      clear(); setError('')
      try {
        const blob = await downloadPostImage(path, active.signal)
        if (active.signal.aborted || disposed) return
        currentUrl = URL.createObjectURL(blob); setUrl(currentUrl)
      } catch (failure) {
        if (!active.signal.aborted && !disposed) setError(failure instanceof Error && failure.message.startsWith('Image unavailable') ? failure.message : 'Image unavailable (display failed)')
      }
    }
    void load(); const refresh = () => { void load() }
    const stopModeration = watchAnnouncementModeration(refresh)
    window.addEventListener('focus', refresh); const timer = window.setInterval(refresh, 60_000)
    return () => { disposed = true; controller?.abort(); stopModeration(); window.removeEventListener('focus', refresh); window.clearInterval(timer); if (currentUrl) URL.revokeObjectURL(currentUrl) }
  }, [path])
  return <div className="post-photo">{url ? <>
    <button type="button" className="post-photo-open" onClick={() => dialog.current?.showModal()} aria-label={`Enlarge ${alt}`}><img src={url} alt={alt} /></button>
    <dialog ref={dialog} className="post-lightbox" aria-label={alt}><button type="button" className="clubs-secondary" onClick={() => dialog.current?.close()}>Close image</button><img src={url} alt={alt} /></dialog>
  </> : <small>{error || 'Loading image…'}</small>}</div>
}
export default function PostImages({ postId }: { postId: string }) {
  const [images, setImages] = useState<{ path: string }[]>([])
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    getPostImages(postId, controller.signal).then(data => { if (!controller.signal.aborted) setImages(data) }, () => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [postId])
  return <>{error && <small>Images could not be loaded. The image database update may be required.</small>}<div className="post-images">{images.map((image, index) => <PrivatePostImage key={image.path} path={image.path} alt={`Post attachment ${index + 1}`} />)}</div></>
}
