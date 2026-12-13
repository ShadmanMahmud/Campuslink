import { useCallback, useEffect, useState } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { downloadIdentityPhoto, readIdentityPhoto, showIdentityPhotos } from './identityPhotoApi'
import { ownPhotoChanged, type OwnPhotoChange } from './ownPhotoChange'
import usePhotoUrl from './usePhotoUrl'

export default function useOwnPhotoUrl(subject: string | undefined) {
  const [change, setChange] = useState<(OwnPhotoChange & { revision: number })>()
  const current = change?.subject === subject ? change : undefined
  const revision = current?.revision ?? 0
  useEffect(() => {
    if (!subject || !showIdentityPhotos) return
    const refresh = (event: Event) => {
      const next = (event as CustomEvent<OwnPhotoChange>).detail
      if (next?.subject === subject) setChange(previous => ({ ...next, revision: (previous?.revision ?? 0) + 1 }))
    }
    window.addEventListener(ownPhotoChanged, refresh)
    return () => window.removeEventListener(ownPhotoChanged, refresh)
  }, [subject])

  const load = useCallback(async (signal: AbortSignal) => {
    if (!subject || !showIdentityPhotos) return
    const slot = await readIdentityPhoto('student_avatar', subject, signal)
    return downloadIdentityPhoto('student_avatar', slot, signal)
  }, [subject])
  const result = useAsyncLoad(load, 'Account photo unavailable.', revision)
  return usePhotoUrl(subject && showIdentityPhotos ? result ? result.data : current?.image : undefined)
}
