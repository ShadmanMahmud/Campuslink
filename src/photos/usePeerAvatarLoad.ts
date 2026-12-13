import { useCallback, useEffect, useState } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'

const refreshInterval = 30_000

export default function usePeerAvatarLoad<T>(
  enabled: boolean,
  load: (signal: AbortSignal) => Promise<T>,
  revision = 0,
) {
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const revalidate = () => setRefresh(value => value + 1)
    const timer = window.setInterval(() => {
      if (!document.hidden) revalidate()
    }, refreshInterval)
    window.addEventListener('focus', revalidate)
    document.addEventListener('visibilitychange', revalidate)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', revalidate)
      document.removeEventListener('visibilitychange', revalidate)
    }
  }, [enabled])

  const read = useCallback((signal: AbortSignal) =>
    enabled && !document.hidden ? load(signal) : Promise.resolve(undefined), [enabled, load])
  // Drop the old bytes while authorization is being rechecked or if the read fails.
  const result = useAsyncLoad(read, 'Photo unavailable.', revision + refresh)
  return enabled ? result?.data : undefined
}
