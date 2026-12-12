import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import { ImagePlus } from 'lucide-react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { IconButton } from '../ui/CompactControls'
import { ActionButton } from '../ui/InteractionControls'
import { useConfirmation } from '../ui/useConfirmation'
import type { IdentityPhotoKind } from '../../supabase/functions/_shared/identityPhotoSpec'
import { downloadIdentityPhoto, prepareIdentityPhoto, readIdentityPhoto, removeIdentityPhoto, saveIdentityPhoto, setAvatarVisibility, showIdentityPhotos, showMarketplacePeerAvatars } from './identityPhotoApi'
import usePhotoUrl from './usePhotoUrl'
import { peerAvatarLabels, readPeerAvatarConsents, setPeerAvatarConsent, showClubMessagingPeerAvatars, type PeerAvatarFeature } from './identityPhotoApi'
import './identity-photo.css'

export function IdentityPhotoSlot({ actorId, kind, subject, label, manage = false, children }: {
  actorId?: string
  kind: IdentityPhotoKind
  subject: string
  label: string
  manage?: boolean
  children?: (photoSrc?: string, editor?: ReactNode) => ReactNode
}) {
  if (!showIdentityPhotos || !actorId) return children?.()
  return <LiveIdentityPhotoSlot key={`${actorId}:${kind}:${subject}`} {...{ actorId, kind, subject, label, manage, children }} />
}

function LiveIdentityPhotoSlot({ actorId, kind, subject, label, manage, children }: {
  actorId: string
  kind: IdentityPhotoKind
  subject: string
  label: string
  manage: boolean
  children?: (photoSrc?: string, editor?: ReactNode) => ReactNode
}) {
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState<Blob>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const fieldId = useId()
  const confirmation = useConfirmation()
  const load = useCallback(async (signal: AbortSignal) => {
    const slot = await readIdentityPhoto(kind, subject, signal)
    const image = await downloadIdentityPhoto(kind, slot, signal).catch(() => undefined)
    const consents = kind === 'student_avatar' && manage ? await readPeerAvatarConsents(signal).catch(() => null) : null
    return { slot, image, consents }
  }, [kind, subject, manage])
  const result = useAsyncLoad(load, `Could not load ${label}.`, revision)
  const photoSrc = usePhotoUrl(result?.data?.image)
  const preview = usePhotoUrl(pending)
  const slot = result?.data?.slot
  const update = () => setRevision(value => value + 1)

  async function change(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setPending(undefined)
    } catch (failure) {
      const code = typeof failure === 'object' && failure && 'code' in failure ? failure.code : null
      setError(code === '42501' ? 'You no longer have permission to change this photo.' :
        code === 'PT409' ? 'The photo changed elsewhere. Check the refreshed photo before trying again.' :
          'Could not confirm the photo change. Check access and try again.')
    } finally {
      update()
      setBusy(false)
    }
  }
  const controls = <>
    {confirmation.dialog}
    {manage && !result && <p className="identity-photo-loading" role="status">Loading {label.toLowerCase()}…</p>}
    {manage && result?.error && <div className="identity-photo-controls"><p role="status">{result.error}</p>
      <ActionButton onClick={update}>Retry</ActionButton></div>}
    {manage && slot?.can_manage && slot.uploads_enabled && <div className="identity-photo-controls" aria-busy={busy}>
      <span>{label}</span>
      <input ref={input} id={fieldId} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={async event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (!file || busy) return
        setBusy(true)
        setError('')
        setPending(undefined)
        try { setPending(await prepareIdentityPhoto(file, kind)) }
        catch { setError('Choose a valid JPEG, PNG or WebP photo with smaller dimensions.') }
        finally { setBusy(false) }
      }} />
      <IconButton label={slot.asset_id ? `Replace ${label.toLowerCase()}` : `Choose ${label.toLowerCase()}`}
        aria-controls={fieldId} disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={17} aria-hidden="true" /></IconButton>
      {slot.asset_id && !pending && <ActionButton disabled={busy} onClick={() => void confirmation.confirm({
        title: 'Remove photo?', description: 'The default image will be shown.', confirmLabel: 'Remove photo', destructive: true,
      }, () => change(() => removeIdentityPhoto(actorId, kind, subject, slot.version)))}>Remove</ActionButton>}
      {preview && pending && <div className="identity-photo-preview">
        <img src={preview} alt={`${label} preview`} />
        <div>
          <ActionButton variant="primary" pending={busy} pendingLabel="Saving photo…" onClick={() =>
            void change(() => saveIdentityPhoto(actorId, kind, subject, slot.version, pending))}>Save photo</ActionButton>
          <ActionButton disabled={busy} onClick={() => setPending(undefined)}>Cancel</ActionButton>
        </div>
      </div>}
      {error && <p role="alert">{error}</p>}
    </div>}
    {showMarketplacePeerAvatars && manage && kind === 'student_avatar' && slot?.can_manage && slot.asset_id && !pending &&
      <label className="identity-photo-visibility"><input type="checkbox" checked={slot.allow_feature_display === true} disabled={busy}
        onChange={event => { const checked = event.target.checked; void change(() => setAvatarVisibility(actorId, checked)) }} />
        Show my photo to eligible Marketplace viewers
      </label>}
    {showClubMessagingPeerAvatars && manage && kind === 'student_avatar' && slot?.can_manage && slot.asset_id && !pending &&
      result?.data?.consents ? (Object.keys(peerAvatarLabels) as PeerAvatarFeature[]).map(feature =>
        <label key={feature} className="identity-photo-visibility"><input type="checkbox" disabled={busy}
          checked={result.data?.consents?.includes(feature) ?? false}
          onChange={event => { const checked = event.target.checked; void change(() => setPeerAvatarConsent(actorId, feature, checked)) }} />
          {peerAvatarLabels[feature]}</label>) : null}
  </>
  return children ? children(photoSrc, controls) : controls
}
