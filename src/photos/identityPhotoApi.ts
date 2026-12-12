import { supabase } from '../lib/supabase'
import { identityPhotoId, identityPhotoMime, identityPhotoSpecs, isIdentityPhotoMime, type IdentityPhotoKind } from '../../supabase/functions/_shared/identityPhotoSpec'

export const showIdentityPhotos = import.meta.env?.VITE_IDENTITY_PHOTOS === 'true'
export const showMarketplacePeerAvatars = showIdentityPhotos && import.meta.env?.VITE_MARKETPLACE_PEER_AVATARS === 'true'
export const showClubMessagingPeerAvatars = showIdentityPhotos && import.meta.env?.VITE_CLUB_MESSAGING_PEER_AVATARS === 'true'
export const peerAvatarLabels = {
  clubs: 'Show my photo in Club directories and on my Club posts',
  messaging: 'Show my photo next to my messages',
} as const
export type PeerAvatarFeature = keyof typeof peerAvatarLabels

type PhotoSlot = { version: number; asset_id: string | null; bucket: string | null; path: string | null; can_manage: boolean; uploads_enabled: boolean; allow_feature_display?: boolean }
type Reservation = { asset_id: string; bucket: string; path: string }
const activePath = /^active\/[0-9a-f-]+\.(jpg|png|webp)$/

export async function readIdentityPhoto(kind: IdentityPhotoKind, subject: string, signal: AbortSignal) {
  const empty = { version: 0, can_manage: false, uploads_enabled: false, asset_id: null, bucket: null, path: null }
  if (!showIdentityPhotos || !identityPhotoId.test(subject)) return empty
  const { data, error } = await supabase.rpc('get_identity_photo', { p_kind: kind, p_subject: subject }).abortSignal(signal)
  if (error) throw error
  const slot = data as PhotoSlot | null
  if (!slot || !Number.isSafeInteger(slot.version) || slot.version < 0) throw new Error('Invalid photo slot.')
  return slot
}

export async function downloadIdentityPhoto(kind: IdentityPhotoKind, slot: Pick<PhotoSlot, 'bucket' | 'path'>, signal: AbortSignal) {
  if (!slot.path || slot.bucket !== identityPhotoSpecs[kind].bucket || !activePath.test(slot.path)) return undefined
  const { data, error } = await supabase.storage.from(slot.bucket).download(slot.path, {}, { signal, cache: 'no-store' })
  if (error) throw error
  return isIdentityPhotoMime(data.type) && data.size <= identityPhotoSpecs[kind].limit ? data : undefined
}

export async function readMarketplacePeerAvatar(listingId: string, signal: AbortSignal) {
  if (!showMarketplacePeerAvatars || !identityPhotoId.test(listingId)) return undefined
  const { data, error } = await supabase.rpc('get_marketplace_listing_avatar', { p_listing_id: listingId }).abortSignal(signal)
  if (error || typeof data !== 'string') return undefined
  return downloadIdentityPhoto('student_avatar', { path: data, bucket: 'student-avatars' }, signal)
}

export async function setAvatarVisibility(actorId: string, visible: boolean) {
  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || auth.user?.id !== actorId) throw new Error('Photo access has changed.')
  const { error } = await supabase.rpc('set_my_avatar_feature_visibility', { p_opt_in: visible })
  if (error) throw error
}

export async function readPeerAvatarConsents(signal: AbortSignal): Promise<PeerAvatarFeature[]> {
  if (!showClubMessagingPeerAvatars) return []
  const { data, error } = await supabase.rpc('get_my_peer_avatar_consents').abortSignal(signal)
  if (error) throw error
  return Array.isArray(data) ? data.filter(value => value === 'clubs' || value === 'messaging') : []
}

export async function setPeerAvatarConsent(actorId: string, feature: PeerAvatarFeature, enabled: boolean) {
  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || auth.user?.id !== actorId) throw new Error('Photo access has changed.')
  const { error } = await supabase.rpc('set_my_peer_avatar_consent', { p_feature: feature, p_enabled: enabled })
  if (error) throw error
}

export async function readClubPeerAvatar(clubId: string, memberId: string, signal: AbortSignal) {
  if (!showClubMessagingPeerAvatars) return
  const { data, error } = await supabase.rpc('get_club_member_avatar', { p_club: clubId, p_member: memberId }).abortSignal(signal)
  if (!error && typeof data === 'string') return downloadIdentityPhoto('student_avatar', { path: data, bucket: 'student-avatars' }, signal)
}

export async function readClubPostAvatar(postId: string, signal: AbortSignal) {
  if (!showClubMessagingPeerAvatars) return
  const { data, error } = await supabase.rpc('get_club_post_author_avatar', { p_post: postId }).abortSignal(signal)
  if (!error && typeof data === 'string') return downloadIdentityPhoto('student_avatar', { path: data, bucket: 'student-avatars' }, signal)
}

export async function readMessagePeerAvatars(scope: string, clubId: string | undefined, thread: string, ids: string[], signal: AbortSignal) {
  const result = new Map<string, Blob>()
  if (!showClubMessagingPeerAvatars || scope === 'administrator' || !ids.length) return result
  const { data, error } = await supabase.rpc('get_conversation_message_avatars', {
    p_scope: scope, p_club: clubId ?? null, p_thread: thread, p_messages: ids,
  }).abortSignal(signal)
  if (error || !Array.isArray(data)) return result
  const paths = new Map<string, Promise<Blob | undefined>>()
  for (const row of data as { message_id: string; path: string }[]) {
    if (!paths.has(row.path)) paths.set(row.path, downloadIdentityPhoto('student_avatar', {
      path: row.path, bucket: 'student-avatars',
    }, signal).catch(() => undefined))
  }
  await Promise.all((data as { message_id: string; path: string }[]).map(async ({ message_id, path }) => {
    const blob = await paths.get(path)
    if (blob) result.set(message_id, blob)
  }))
  return result
}

export async function saveIdentityPhoto(actorId: string, kind: IdentityPhotoKind, subject: string, version: number, file: Blob) {
  if (!isIdentityPhotoMime(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.')
  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || auth.user?.id !== actorId) throw new Error('Photo access has changed. Sign in and try again.')
  const { data, error } = await supabase.rpc('reserve_identity_photo', {
    p_kind: kind, p_subject: subject, p_version: version, p_request_id: crypto.randomUUID(), p_mime: file.type,
  })
  if (error) throw error
  const reservation = data as Reservation | null
  if (!reservation || !identityPhotoId.test(reservation.asset_id) || reservation.bucket !== identityPhotoSpecs[kind].bucket ||
    reservation.path !== `staged/${reservation.asset_id}.${identityPhotoMime[file.type]}`) throw new Error('Invalid photo reservation.')

  const { error: uploadError } = await supabase.storage.from(reservation.bucket).upload(reservation.path, file, {
    contentType: file.type, upsert: false,
  })
  if (uploadError) throw uploadError
  const { data: validated, error: validationError } = await supabase.functions.invoke('validate-identity-photo', {
    body: { assetId: reservation.asset_id },
  })
  if (validationError || validated?.validated !== true) throw new Error('Could not validate the photo. Try another image or retry.')
  const { error: finalizeError } = await supabase.rpc('finalize_identity_photo', {
    p_asset_id: reservation.asset_id, p_version: version,
  })
  if (finalizeError) throw finalizeError
}

export async function removeIdentityPhoto(actorId: string, kind: IdentityPhotoKind, subject: string, version: number) {
  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || auth.user?.id !== actorId) throw new Error('Photo access has changed. Sign in and try again.')
  const { error } = await supabase.rpc('remove_identity_photo', { p_kind: kind, p_subject: subject, p_version: version })
  if (error) throw error
}

export async function prepareIdentityPhoto(file: File, kind: IdentityPhotoKind) {
  if (!isIdentityPhotoMime(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP photo under 15 MB.')
  }
  const spec = identityPhotoSpecs[kind]
  const bitmap = await createImageBitmap(file)
  try {
    if (bitmap.width * bitmap.height > 35_000_000) throw new Error('Choose a photo with smaller dimensions.')
    const canvas = document.createElement('canvas')
    canvas.width = spec.width
    canvas.height = spec.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare the image.')
    const cropWidth = Math.min(bitmap.width, bitmap.height * spec.width / spec.height)
    const cropHeight = cropWidth * spec.height / spec.width
    context.drawImage(bitmap, (bitmap.width - cropWidth) / 2, (bitmap.height - cropHeight) / 2, cropWidth, cropHeight,
      0, 0, spec.width, spec.height)
    const encode = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
    const first = await encode('image/webp', .82)
    const mime = first?.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const photo = first?.type === mime && first.size <= spec.target ? first : await encode(mime, .65)
    if (!photo || photo.size > spec.limit || photo.type !== mime) throw new Error('Choose a smaller photo.')
    return photo
  } finally {
    bitmap.close()
  }
}
