import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { Camera, X } from 'lucide-react'
import { identityPhotoSpecs, type IdentityPhotoKind } from '../../supabase/functions/_shared/identityPhotoSpec'
import { IconButton } from '../ui/CompactControls'
import { ActionButton } from '../ui/InteractionControls'
import { centeredPhotoCrop, clampPhotoPosition, decodeIdentityPhoto, drawIdentityPhoto, encodeIdentityPhoto, photoCropBounds } from './identityPhotoCrop'
import { discardIdentityPhotoDraft, rememberIdentityPhotoCrop, rememberIdentityPhotoDraft, restoreIdentityPhotoDraft } from './identityPhotoDraft'
import '../ui/confirmation.css'

type Props = {
  kind: IdentityPhotoKind
  draftScope: string
  version: number
  label: string
  photoSrc?: string
  hasPhoto: boolean
  save: (photo: Blob, version: number, progress: (message: string) => void) => Promise<void>
  remove: (version: number) => Promise<void>
}

function photoError(failure: unknown) {
  const code = typeof failure === 'object' && failure && 'code' in failure ? failure.code : undefined
  if (code === '42501') return 'You no longer have permission to change this photo.'
  if (code === 'PT409') return 'This photo changed elsewhere. Reopen the editor to load the latest version.'
  if (code === 'PT429') return 'Too many photo attempts. Wait a few minutes and try again.'
  if (code === 'PT503') return 'Photo processing is temporarily unavailable.'
  return failure instanceof Error ? failure.message : 'The photo change could not be confirmed. Try again.'
}

export default function IdentityPhotoEditor({ kind, draftScope, version, label, photoSrc, hasPhoto, save, remove }: Props) {
  const name = label.toLowerCase()
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const editingVersion = useRef(version)
  const selected = useRef<ImageBitmap | null>(null)
  const drag = useRef<{ pointer: number; x: number; y: number; cropX: number; cropY: number }>(null)
  const [bitmap, setBitmap] = useState<ImageBitmap>()
  const [crop, setCrop] = useState(centeredPhotoCrop)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const spec = identityPhotoSpecs[kind]

  useEffect(() => () => { selected.current?.close() }, [])
  useEffect(() => {
    let mounted = true
    void restoreIdentityPhotoDraft(draftScope).then(async restored => {
      if (!mounted || !restored || dialog.current?.open) return
      try {
        const decoded = await decodeIdentityPhoto(restored.file)
        if (!mounted || !dialog.current || dialog.current.open) { decoded.close(); return }
        selected.current = decoded
        editingVersion.current = restored.version
        setCrop(restored.crop)
        setBitmap(decoded)
        dialog.current.showModal()
      } catch { discardIdentityPhotoDraft(draftScope) }
    })
    return () => { mounted = false }
  }, [draftScope])
  useEffect(() => {
    if (bitmap && canvas.current) {
      drawIdentityPhoto(canvas.current, bitmap, crop)
      rememberIdentityPhotoCrop(draftScope, crop)
    }
  }, [bitmap, crop, draftScope])

  function reset() {
    discardIdentityPhotoDraft(draftScope)
    selected.current?.close()
    selected.current = null
    setBitmap(undefined)
    setCrop(centeredPhotoCrop)
    setError('')
    setConfirmRemove(false)
    drag.current = null
  }

  async function choose(file: File) {
    setError('')
    setProgress('Opening photo…')
    try {
      const decoded = await decodeIdentityPhoto(file)
      if (!dialog.current?.open) { decoded.close(); return }
      await rememberIdentityPhotoDraft(draftScope, editingVersion.current, file, () => dialog.current?.open === true)
      if (!dialog.current?.open) { decoded.close(); return }
      selected.current?.close()
      selected.current = decoded
      setCrop(centeredPhotoCrop)
      setBitmap(decoded)
    } catch (failure) { setError(photoError(failure)) }
    finally { setProgress('') }
  }

  async function submit() {
    if (progress || (!bitmap && !confirmRemove)) return
    setError('')
    setProgress(confirmRemove ? 'Removing photo…' : 'Preparing crop…')
    try {
      if (confirmRemove) await remove(editingVersion.current)
      else if (bitmap) await save(await encodeIdentityPhoto(bitmap, kind, crop), editingVersion.current, setProgress)
      dialog.current?.close()
    } catch (failure) { setError(photoError(failure)) }
    finally { setProgress('') }
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current
    if (!start || !bitmap || event.pointerId !== start.pointer) return
    const rect = event.currentTarget.getBoundingClientRect()
    const bounds = photoCropBounds(bitmap, spec.width / spec.height, crop)
    const xRange = bitmap.width - bounds.width
    const yRange = bitmap.height - bounds.height
    setCrop(current => ({ ...current,
      x: xRange ? clampPhotoPosition(start.cropX - 2 * (event.clientX - start.x) * bounds.width / rect.width / xRange) : 0,
      y: yRange ? clampPhotoPosition(start.cropY - 2 * (event.clientY - start.y) * bounds.height / rect.height / yRange) : 0,
    }))
  }

  return <>
    <IconButton className="identity-photo-trigger" label={hasPhoto ? `Edit ${name}` : `Choose ${name}`} aria-haspopup="dialog" onClick={() => {
      editingVersion.current = version
      dialog.current?.showModal()
      dialog.current?.querySelector('button')?.focus()
      if (!hasPhoto) input.current?.click()
    }}><Camera size={17} aria-hidden="true" /></IconButton>
    <dialog ref={dialog} className="cl-confirmation identity-photo-editor" aria-labelledby={title} aria-busy={!!progress}
      onClose={reset} onCancel={event => { if (progress) event.preventDefault() }}>
      <div className="cl-confirmation-content">
        <header className="identity-photo-editor-heading"><h2 id={title}>{confirmRemove ? `Remove ${name}?` : `Edit ${name}`}</h2>
          <IconButton label="Close photo editor" disabled={!!progress} onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></IconButton>
        </header>
        <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void choose(file)
        }} />
        {confirmRemove ? <p>The default image will be shown.</p> : <>
          {bitmap && <>
            <canvas ref={canvas} className="identity-photo-crop" data-landscape={kind === 'club_cover' || undefined}
              width={spec.width} height={spec.height} tabIndex={0} aria-label="Crop preview. Use arrow keys to reposition the photo."
              onPointerDown={event => {
                if (progress || event.button !== 0) return
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, cropX: crop.x, cropY: crop.y }
              }} onPointerMove={move} onLostPointerCapture={() => { drag.current = null }}
              onKeyDown={event => {
                const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
                if (!direction || progress) return
                event.preventDefault()
                setCrop(current => ({ ...current, x: clampPhotoPosition(current.x + direction[0] * .1),
                  y: clampPhotoPosition(current.y + direction[1] * .1) }))
              }} />
            <label className="identity-photo-zoom">Zoom <input type="range" min={1} max={3} step={.01} value={crop.zoom}
              disabled={!!progress} onChange={event => setCrop(current => ({ ...current, zoom: event.target.valueAsNumber }))} /></label>
          </>}
          {!bitmap && photoSrc && <img src={photoSrc} alt={`Current ${name}`} className="identity-photo-crop" data-landscape={kind === 'club_cover' || undefined} />}
          <ActionButton disabled={!!progress} onClick={() => input.current?.click()}>{bitmap || hasPhoto ? 'Choose another photo' : 'Choose photo'}</ActionButton>
        </>}
        {progress && <p role="status">{progress}</p>}
        {error && <p className="cl-field-error" role="alert">{error}</p>}
        <div className="cl-confirmation-actions identity-photo-editor-actions">
          {hasPhoto && !confirmRemove && <ActionButton variant="destructive" disabled={!!progress} onClick={() => { setError(''); setConfirmRemove(true) }}>Remove photo</ActionButton>}
          <ActionButton disabled={!!progress} onClick={() => confirmRemove ? setConfirmRemove(false) : dialog.current?.close()}>Cancel</ActionButton>
          {(bitmap || confirmRemove) && <ActionButton variant={confirmRemove ? 'destructive' : 'primary'} disabled={!!progress}
            onClick={() => void submit()}>{confirmRemove ? 'Remove photo' : 'Save photo'}</ActionButton>}
        </div>
      </div>
    </dialog>
  </>
}
