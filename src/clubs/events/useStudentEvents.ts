import { useCallback, useEffect, useRef, useState } from 'react'
import useClubRefresh from '../useClubRefresh'
import { eventError } from './eventErrors'
import { checkActive, participationMessage, performStudentEventAction, type StudentAction } from './studentEventActions'
import type { EventId } from './eventTypes'

const changed = 'campuslink:student-event-change'
export function useStudentEventRefresh(userId: string) {
  const { revision, refresh } = useClubRefresh()
  useEffect(() => {
    const update = (event: Event) => { if ((event as CustomEvent<{ userId: string }>).detail?.userId === userId) refresh() }
    window.addEventListener(changed, update)
    return () => window.removeEventListener(changed, update)
  }, [userId, refresh])
  return { revision, refresh }
}

export function useStudentEventAction(userId: string) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [needsReload, setNeedsReload] = useState(false)
  const locked = useRef(false)
  const blocked = useRef(false)
  const active = useRef<AbortController | null>(null)
  const invalidate = useCallback(() => window.dispatchEvent(new CustomEvent(changed, { detail: { userId } })), [userId])
  useEffect(() => () => { active.current?.abort() }, [userId])

  async function run(event: EventId, action: StudentAction) {
    if (locked.current || blocked.current) return
    locked.current = true; setBusy(true); setNotice(''); setError('')
    const controller = new AbortController(); active.current = controller
    try {
      const result = await performStudentEventAction(event, action, controller.signal, message => window.confirm(message))
      if (!controller.signal.aborted && result) setNotice(participationMessage(result, action.kind))
    } catch (failure) {
      if (!controller.signal.aborted) { blocked.current = true; setNeedsReload(true); setError(eventError(failure) + ' Reload current state before another action.') }
    } finally {
      if (!controller.signal.aborted) { locked.current = false; setBusy(false); invalidate() }
    }
  }
  async function reload(check: (signal: AbortSignal) => Promise<unknown>) {
    if (locked.current) return
    locked.current = true; setBusy(true); setNotice(''); setError('')
    const controller = new AbortController(); active.current = controller
    invalidate() // immediately invalidate any displayed private response
    try {
      await check(controller.signal); checkActive(controller.signal)
      blocked.current = false; setNeedsReload(false)
    } catch (failure) {
      if (!controller.signal.aborted) { blocked.current = true; setNeedsReload(true); setError(eventError(failure)) }
    } finally {
      if (!controller.signal.aborted) { locked.current = false; setBusy(false); invalidate() }
    }
  }
  return { busy, notice, error, needsReload, run, reload }
}
