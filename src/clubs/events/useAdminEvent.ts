import { useCallback, useEffect, useRef, useState } from 'react'
import { getClubsAdminStatus } from '../clubsApi'
import useEventRead from './useEventRead'
import { authorizationLost, eventError, eventErrorCode } from './eventErrors'

export async function requireEventAdmin(signal: AbortSignal) {
  // An unavailable check blocks the operation, but is not proof that an
  // already verified administrator was revoked.
  let administrator:boolean
  try{administrator=await getClubsAdminStatus(signal)}catch(cause){if(authorizationLost(cause))throw cause;throw{code:'ADMIN_CHECK_UNAVAILABLE'}}
  if (!administrator) throw { code: 'ADMIN_ACCESS_REVOKED' }
  if (signal.aborted) throw new DOMException('Aborted','AbortError')
}
async function classifyAdminFailure(cause: unknown, signal: AbortSignal) {
  if (eventErrorCode(cause) !== '42501') return {cause, revoked: authorizationLost(cause)}
  try {
    const administrator = await getClubsAdminStatus(signal)
    return administrator ? {cause:{code:'ADMIN_RECORD_UNAVAILABLE'},revoked:false} : {cause:{code:'ADMIN_ACCESS_REVOKED'},revoked:true}
  } catch (error) { return {cause:authorizationLost(error)?error:{code:'ADMIN_CHECK_UNAVAILABLE'},revoked:authorizationLost(error)} }
}
export function useAdminEventRead<T>(userId: string, load: (signal: AbortSignal) => Promise<T>, revision: number, delay = 0, keepPrevious = false) {
  const [denied, setDenied] = useState(false)
  useEffect(() => {
    const revoke = (event: Event) => { if ((event as CustomEvent<string>).detail === userId) setDenied(true) }
    window.addEventListener('campuslink:admin-event-access-lost', revoke)
    return () => window.removeEventListener('campuslink:admin-event-access-lost', revoke)
  }, [userId])
  const authorized = useCallback(async (signal: AbortSignal) => {
    try {
      if (denied) throw { code: '42501' }
      await requireEventAdmin(signal)
      return await load(signal)
    } catch (cause) {
      const failure = await classifyAdminFailure(cause,signal)
      // Clear sibling administrator panels too, not just the failing request.
      if (!signal.aborted && failure.revoked && !denied) window.dispatchEvent(new CustomEvent('campuslink:admin-event-access-lost', { detail: userId }))
      throw failure.cause
    }
  }, [load, userId, denied])
  return useEventRead(userId, authorized, revision, delay, keepPrevious)
}
export function useAdminEventWrite(refresh: () => void, formatError: (error: unknown) => string = eventError) {
  const [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [revoked, setRevoked] = useState(false)
  const lock = useRef(false), controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function run<T>(work: (signal: AbortSignal) => Promise<T>, success: (result: T) => void) {
    if (lock.current || blocked || revoked) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    const request = new AbortController(); controller.current = request
    try { await requireEventAdmin(request.signal); const result = await work(request.signal); if (!request.signal.aborted) success(result) }
    catch (cause) { const failure = await classifyAdminFailure(cause,request.signal); if (!request.signal.aborted) { setError(formatError(failure.cause)); setBlocked(true); if (failure.revoked) setRevoked(true); refresh() } }
    finally { lock.current = false; if (!request.signal.aborted) setBusy(false) }
  }
  return { busy, blocked, error, notice, revoked, run, setNotice, acknowledge: () => { setBlocked(false); setError('') } }
}
