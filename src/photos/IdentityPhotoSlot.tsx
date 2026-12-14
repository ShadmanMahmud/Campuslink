import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import type { IdentityPhotoKind } from '../../supabase/functions/_shared/identityPhotoSpec'
import { downloadIdentityPhoto, readIdentityPhoto, removeIdentityPhoto, saveIdentityPhoto, setAvatarVisibility, showIdentityPhotos, showMarketplacePeerAvatars } from './identityPhotoApi'
import usePhotoUrl from './usePhotoUrl'
import { peerAvatarLabels, readPeerAvatarConsents, setPeerAvatarConsent, showClubMessagingPeerAvatars, type PeerAvatarFeature } from './identityPhotoApi'
import IdentityPhotoEditor from './IdentityPhotoEditor'
import './identity-photo.css'

const photoChanged = 'campuslink:identity-photo-changed'

export function IdentityPhotoSlot({ actorId, kind, subject, label, manage = false, refreshKey, children }: {
  actorId?: string
  kind: IdentityPhotoKind
  subject: string
  label: string
  manage?: boolean
  refreshKey?: string
  children?: (photoSrc?: string, editor?: ReactNode, settings?: ReactNode) => ReactNode
}) {
  if (!showIdentityPhotos || !actorId || (kind === 'student_avatar' && actorId !== subject)) return children?.()
  return <LiveIdentityPhotoSlot key={`${actorId}:${kind}:${subject}`} {...{ actorId, kind, subject, label, manage, refreshKey, children }} />
}

function LiveIdentityPhotoSlot({ actorId, kind, subject, label, manage, refreshKey, children }: {
  actorId: string
  kind: IdentityPhotoKind
  subject: string
  label: string
  manage: boolean
  refreshKey?: string
  children?: (photoSrc?: string, editor?: ReactNode, settings?: ReactNode) => ReactNode
}) {
  const [{ revision, recent }, setRead] = useState<{ revision: number; recent?: { revision: number; version: number; image?: Blob } }>({ revision: 0 })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const previousRefreshKey = useRef(refreshKey)
  const update = useCallback(() => setRead(previous => ({ ...previous, revision: previous.revision + 1 })), [])
  useEffect(() => {
    if (previousRefreshKey.current === refreshKey) return
    previousRefreshKey.current = refreshKey
    update()
  }, [refreshKey, update])
  useEffect(() => {
    function changed(event: Event) {
      const detail = (event as CustomEvent<{ actorId: string; kind: IdentityPhotoKind; subject: string; version: number; image?: Blob }>).detail
      if (detail?.actorId !== actorId || detail.kind !== kind || detail.subject !== subject) return
      setRead(previous => {
        const revision = previous.revision + 1
        return { revision, recent: { revision, version: detail.version, image: detail.image } }
      })
    }
    window.addEventListener('focus', update)
    window.addEventListener(photoChanged, changed)
    return () => {
      window.removeEventListener('focus', update)
      window.removeEventListener(photoChanged, changed)
    }
  }, [actorId, kind, subject, update])
  const load = useCallback(async (signal: AbortSignal) => {
    const slot = await readIdentityPhoto(kind, subject, signal)
    const image = await downloadIdentityPhoto(kind, slot, signal).catch(() => undefined)
    const consents = kind === 'student_avatar' && manage ? await readPeerAvatarConsents(signal).catch(() => null) : null
    return { slot, image, consents }
  }, [kind, subject, manage])
  const result = useAsyncLoad(load, `Could not load ${label}.`, revision, 0, undefined, true, false)
  const slot = result?.data?.slot
  const local = !result?.error && recent && (!result || result.revision < recent.revision) && (!slot || slot.version < recent.version) ? recent : undefined
  const photoSrc = usePhotoUrl(local ? local.image : result?.data?.image)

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
    window.dispatchEvent(new CustomEvent(photoChanged, { detail: { actorId, kind, subject, version, image } }))
  }
  const actionVersion = local?.version ?? slot?.version
  const editor = manage && slot?.can_manage && slot.uploads_enabled && <IdentityPhotoEditor kind={kind}
    draftScope={`${actorId}:${kind}:${subject}`} version={actionVersion ?? slot.version} label={label} photoSrc={photoSrc}
    hasPhoto={local ? Boolean(local.image) : Boolean(slot.asset_id)}
    save={async (photo, expectedVersion, progress) => {
      try { await saveIdentityPhoto(actorId, kind, subject, expectedVersion, photo, progress) }
      catch (failure) { update(); throw failure }
      photoSaved(expectedVersion + 1, photo)
    }} remove={async expectedVersion => {
      try { await removeIdentityPhoto(actorId, kind, subject, expectedVersion) }
      catch (failure) { update(); throw failure }
      photoSaved(expectedVersion + 1)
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
