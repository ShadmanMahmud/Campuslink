import { useEffect } from 'react'

export const discardPlanningDraft = () => window.confirm('Discard your unsaved Event planning changes?')

// BrowserRouter has no supported transition blocker. Guard ordinary links and
// hard reload/close without rewriting history or interfering with save redirects.
export default function usePlanningDraftGuard(dirty: boolean, busy = false) {
  useEffect(() => {
    if (!dirty && !busy) return
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    const link = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      if (busy || !discardPlanningDraft()) { event.preventDefault(); event.stopPropagation() }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', link, true)
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', link, true) }
  }, [dirty, busy])
}
