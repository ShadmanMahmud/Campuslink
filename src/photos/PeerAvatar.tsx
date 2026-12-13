import { useCallback } from 'react'
import { VisualAvatar } from '../ui/VisualMedia'
import { readClubPeerAvatar, readClubPostAvatar, showClubMessagingPeerAvatars } from './identityPhotoApi'
import usePhotoUrl from './usePhotoUrl'
import usePeerAvatarLoad from './usePeerAvatarLoad'

export function PeerAvatar({ name, photo, className }: { name?: string | null; photo?: Blob; className?: string }) {
  const url = usePhotoUrl(photo)
  return <VisualAvatar name={name} photoSrc={url} className={className} />
}

export function ClubPostPeerAvatar({ postId, name }: { postId: string; name?: string | null }) {
  const load = useCallback((signal: AbortSignal) => readClubPostAvatar(postId, signal), [postId])
  const photo = usePeerAvatarLoad(showClubMessagingPeerAvatars, load)
  return <PeerAvatar name={name} photo={photo} />
}

export function ClubPeerAvatar({ clubId, studentId, name, revision }: {
  clubId: string; studentId: string; name?: string | null; revision: number
}) {
  const load = useCallback((signal: AbortSignal) => readClubPeerAvatar(clubId, studentId, signal), [clubId, studentId])
  const photo = usePeerAvatarLoad(showClubMessagingPeerAvatars, load, revision)
  return <PeerAvatar name={name} photo={photo} />
}
