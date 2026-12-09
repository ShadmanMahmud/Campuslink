import { useEffect, useState } from 'react'
import useClubRefresh from './useClubRefresh'

const changed = 'campuslink:announcement-moderated'
// Only invalidation messages cross tabs; no titles, bodies or account data.
export function notifyAnnouncementModeration() {
  window.dispatchEvent(new Event(changed))
  if (typeof window.BroadcastChannel === 'function') {
    const channel = new window.BroadcastChannel(changed)
    channel.postMessage('invalidate'); channel.close()
  }
}
export function watchAnnouncementModeration(refresh: () => void) {
  window.addEventListener(changed, refresh)
  const channel = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel(changed) : null
  if (channel) channel.onmessage = refresh
  return () => { window.removeEventListener(changed, refresh); channel?.close() }
}
export default function usePostRefresh() {
  const result = useClubRefresh()
  const refresh = result.refresh
  const [privacyRevision, setPrivacyRevision] = useState(0)
  useEffect(() => watchAnnouncementModeration(() => { setPrivacyRevision(value => value + 1); refresh() }), [refresh])
  return { ...result, privacyRevision }
}
