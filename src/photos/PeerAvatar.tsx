import { useCallback } from 'react'
import { VisualAvatar } from '../ui/VisualMedia'
import useAsyncLoad from '../lib/useAsyncLoad'
import { readClubPeerAvatar, readClubPostAvatar } from './identityPhotoApi'
import usePhotoUrl from './usePhotoUrl'

export function PeerAvatar({ name, photo, className }: { name?: string | null; photo?: Blob; className?: string }) {
  const url = usePhotoUrl(photo)
  return <VisualAvatar name={name} photoSrc={url} className={className} />
}

export function ClubPostPeerAvatar({ postId, name }: { postId: string; name?: string | null }) {
  const load = useCallback((signal: AbortSignal) => readClubPostAvatar(postId, signal), [postId])
  const result = useAsyncLoad(load, 'Photo unavailable.')
  return <PeerAvatar name={name} photo={result?.data} />
}

export function ClubPeerAvatar({ clubId, studentId, name, revision }: {
  clubId: string; studentId: string; name?: string | null; revision: number
}) {
  const load = useCallback((signal: AbortSignal) => readClubPeerAvatar(clubId, studentId, signal), [clubId, studentId])
  const result = useAsyncLoad(load, 'Photo unavailable.', revision)
  return <PeerAvatar name={name} photo={result?.data} />
}
