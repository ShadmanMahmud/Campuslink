import { useCallback } from 'react'
import useAsyncLoad from '../../lib/useAsyncLoad'
import { eventError } from './eventErrors'

// Default reads clear previous data on refresh. The venue catalogue may opt in
// to same-scope retention to preserve forms; errors never retain old data.
// Account-scoped callback identity still discards previous-account responses.
export default function useEventRead<T>(userId: string, load: (signal: AbortSignal) => Promise<T>, revision = 0, delay = 0, keepPrevious = false) {
  const scopedLoad = useCallback((signal: AbortSignal) => {
    if (!userId) return Promise.reject({ code: '42501' })
    return load(signal)
  }, [load, userId])
  return useAsyncLoad(scopedLoad, 'Could not load Event information.', revision, delay, eventError, keepPrevious, false)
}
