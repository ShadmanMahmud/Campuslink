import { useCallback, useRef, useState } from 'react'
import { membershipError } from './membershipApi'

export default function useMembershipAction() {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [revision, setRevision] = useState(0)
  const [feedback, setFeedback] = useState({ error: '', notice: '' })
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  async function run(action: () => Promise<void>, notice: string) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setFeedback({ error: '', notice: '' })
    try {
      await action()
      setFeedback({ error: '', notice })
    } catch (error) {
      setFeedback({ error: membershipError(error), notice: '' })
    } finally {
      refresh()
      setBusy(false)
      lock.current = false
    }
  }
  return { busy, revision, feedback, refresh, run }
}
