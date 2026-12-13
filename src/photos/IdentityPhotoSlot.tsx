import { useCallback, useEffect, useState, type ReactNode } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import type { IdentityPhotoKind } from '../../supabase/functions/_shared/identityPhotoSpec'
import { downloadIdentityPhoto, readIdentityPhoto, removeIdentityPhoto, saveIdentityPhoto, setAvatarVisibility, showIdentityPhotos, showMarketplacePeerAvatars } from './identityPhotoApi'
import usePhotoUrl from './usePhotoUrl'
import { peerAvatarLabels, readPeerAvatarConsents, setPeerAvatarConsent, showClubMessagingPeerAvatars, type PeerAvatarFeature } from './identityPhotoApi'
import IdentityPhotoEditor from './IdentityPhotoEditor'
import { ownPhotoChanged, type OwnPhotoChange } from './ownPhotoChange'
import './identity-photo.css'

export function IdentityPhotoSlot({ actorId, kind, subject, label, manage = false, children }: {
  actorId?: string
  kind: IdentityPhotoKind
  subject: string
  label: string
  manage?: boolean
  children?: (photoSrc?: string, editor?: ReactNode, settings?: ReactNode) => ReactNode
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
  children?: (photoSrc?: string, editor?: ReactNode, settings?: ReactNode) => ReactNode
}) {
  const [revision, setRevision] = useState(0)
  const [recent, setRecent] = useState<{ revision: number; version: number; image?: Blob }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [focusRevision, setFocusRevision] = useState(0)
  useEffect(() => {
    if (!manage || kind === 'student_avatar') return
    const recheck = () => setFocusRevision(value => value + 1)
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [kind, manage])
  const readRevision = revision + focusRevision
  const load = useCallback(async (signal: AbortSignal) => {
    const slot = await readIdentityPhoto(kind, subject, signal)
    const image = await downloadIdentityPhoto(kind, slot, signal).catch(() => undefined)
    const consents = kind === 'student_avatar' && manage ? await readPeerAvatarConsents(signal).catch(() => null) : null
    return { slot, image, consents }
  }, [kind, subject, manage])
  const result = useAsyncLoad(load, `Could not load ${label}.`, readRevision, 0, undefined, true, false)
  const slot = result?.data?.slot
  const local = !result?.error && recent?.revision === revision && (!slot || slot.version < recent.version) ? recent : undefined
  const photoSrc = usePhotoUrl(local ? local.image : result?.data?.image)
  const update = () => setRevision(value => value + 1)

  async function change(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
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
  function photoSaved(version: number, image?: Blob) {
    setRecent({ revision: revision + 1, version, image })
    update()
    if (kind === 'student_avatar') window.dispatchEvent(new CustomEvent<OwnPhotoChange>(ownPhotoChanged, { detail: { subject, image } }))
  }
  const actionVersion = local?.version ?? slot?.version
  const editor = manage && slot?.can_manage && slot.uploads_enabled && <IdentityPhotoEditor kind={kind} label={label} photoSrc={photoSrc}
    hasPhoto={local ? Boolean(local.image) : Boolean(slot.asset_id)}
    save={async (photo, progress) => {
      if (actionVersion === undefined) throw new Error('The photo is refreshing. Try again in a moment.')
      try { await saveIdentityPhoto(actorId, kind, subject, actionVersion, photo, progress) }
      catch (failure) { update(); throw failure }
      photoSaved(actionVersion + 1, photo)
    }} remove={async () => {
      if (actionVersion === undefined) throw new Error('The photo is refreshing. Try again in a moment.')
      try { await removeIdentityPhoto(actorId, kind, subject, actionVersion) }
      catch (failure) { update(); throw failure }
      photoSaved(actionVersion + 1)
    }} />
  const settings = <>
    {error && <p role="alert">{error}</p>}
    {showMarketplacePeerAvatars && manage && kind === 'student_avatar' && slot?.can_manage && slot.asset_id &&
      <label className="identity-photo-visibility"><input type="checkbox" checked={slot.allow_feature_display === true} disabled={busy}
        onChange={event => { const checked = event.target.checked; void change(() => setAvatarVisibility(actorId, checked)) }} />
        Show my photo to eligible Marketplace viewers
      </label>}
    {showClubMessagingPeerAvatars && manage && kind === 'student_avatar' && slot?.can_manage && slot.asset_id &&
      result?.data?.consents ? (Object.keys(peerAvatarLabels) as PeerAvatarFeature[]).map(feature =>
        <label key={feature} className="identity-photo-visibility"><input type="checkbox" disabled={busy}
          checked={result.data?.consents?.includes(feature) ?? false}
          onChange={event => { const checked = event.target.checked; void change(() => setPeerAvatarConsent(actorId, feature, checked)) }} />
          {peerAvatarLabels[feature]}</label>) : null}
  </>
  return children ? children(photoSrc, editor, settings) : editor
}
