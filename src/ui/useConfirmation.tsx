import { useCallback, useEffect, useRef, useState } from 'react'
import ConfirmationDialog, { type ConfirmationRequest, type ConfirmationOptions } from './ConfirmationDialog'

export function useConfirmation() {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null)
  const current = useRef<ConfirmationRequest | null>(null)
  useEffect(() => () => { current.current?.resolve(false); current.current = null }, [])
  function confirm(options: ConfirmationOptions, run: ConfirmationRequest['run']) {
    if (current.current) return Promise.resolve(false)
    const active = document.activeElement as HTMLElement | null
    const origin = (active?.closest('details')?.querySelector('summary') as HTMLElement | null) ?? active
    return new Promise<boolean>(resolve => {
      const next = { ...options, run, resolve, origin, section:active?.closest('section') ?? null, main:active?.closest('main') ?? null }
      current.current = next
      setRequest(next)
    })
  }
  const finish = useCallback((confirmed: boolean) => {
    const previous = current.current
    current.current = null
    setRequest(null)
    previous?.resolve(confirmed)
    if (previous?.origin?.isConnected) previous.origin.focus()
    else {
      const fallback = previous?.section?.isConnected ? previous.section : previous?.main?.isConnected ? previous.main : null
      if (fallback) {
        const previousTabIndex = fallback.getAttribute('tabindex')
        fallback.setAttribute('tabindex','-1'); fallback.focus()
        if (previousTabIndex === null) fallback.removeAttribute('tabindex')
        else fallback.setAttribute('tabindex',previousTabIndex)
      }
    }
  }, [])
  const dismiss = useCallback(() => finish(false), [finish])
  return { confirm, dismiss, dialog: request && <ConfirmationDialog request={request} finish={finish} /> }
}
