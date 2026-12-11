import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { Link } from 'react-router-dom'
import { nextOptionIndex } from './optionNavigation'
import './interactions.css'

export type ContextAction = {
  label: string
  icon?: ReactNode
  disabled?: boolean
  disabledReason?: string
  destructive?: boolean
  separator?: boolean
  checked?: boolean
} & ({ to: string; run?: never } | { run: () => void; to?: never })

export function ContextMenu({ label, actions, className = '', triggerIcon }: { label: string; actions: ContextAction[]; className?: string; triggerIcon?: ReactNode }) {
  const root = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const popover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

  const close = useCallback((restoreFocus = false) => {
    if (root.current) root.current.open = false
    if (popover && panel.current?.matches(':popover-open')) panel.current.hidePopover()
    if (restoreFocus) trigger.current?.focus()
  }, [popover])

  function place() {
    const anchor = trigger.current
    const menu = panel.current
    if (!anchor || !menu || !root.current?.open) return
    const bounds = anchor.getBoundingClientRect()
    const viewport = window.visualViewport
    const leftEdge = viewport?.offsetLeft ?? 0
    const topEdge = viewport?.offsetTop ?? 0
    const rightEdge = leftEdge + (viewport?.width ?? document.documentElement.clientWidth)
    const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight)
    const gutter = 8
    const below = bottomEdge - bounds.bottom - gutter * 2
    const above = bounds.top - topEdge - gutter * 2
    const flip = below < menu.scrollHeight && above > below
    menu.style.setProperty('--cl-menu-top', String(flip ? Math.max(topEdge + gutter, bounds.top - gutter - menu.offsetHeight) : bounds.bottom + gutter) + 'px')
    menu.style.setProperty('--cl-menu-left', String(Math.max(leftEdge + gutter, Math.min(bounds.right - menu.offsetWidth, rightEdge - menu.offsetWidth - gutter))) + 'px')
    menu.style.setProperty('--cl-menu-available', String(Math.max(0, flip ? above : below)) + 'px')
    menu.style.setProperty('--cl-menu-sheet-bottom', String(Math.max(0, window.innerHeight - bottomEdge)) + 'px')
  }

  useEffect(() => {
    function outside(event: Event) {
      if (root.current?.open && event.target instanceof Node && !root.current.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [close])

  useEffect(() => {
    const viewport = window.visualViewport
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
    }
  }, [])

  if (!actions.length) return null
  return <details ref={root} className={'cl-context ' + className} onToggle={event => {
    if (event.target !== event.currentTarget) return
    const menu = panel.current
    if (!event.currentTarget.open) {
      if (popover && menu?.matches(':popover-open')) menu.hidePopover()
      return
    }
    if (popover && menu && !menu.matches(':popover-open')) menu.showPopover()
    place()
  }} onKeyDown={event => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const items = [...(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') ?? [])]
      if (!items.length || !event.currentTarget.open) return
      event.preventDefault()
      const index = items.indexOf(document.activeElement as HTMLElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
        nextOptionIndex(index, items.length, event.key === 'ArrowDown' ? 1 : -1)
      items[next]?.focus()
    }
  }}>
    <summary ref={trigger} className="activity-icon-button" aria-label={label} title={label} aria-controls={panelId}>
      {triggerIcon ?? <Ellipsis size={18} aria-hidden="true" />}
    </summary>
    <div ref={panel} id={panelId} className="cl-context-panel" popover={popover ? 'manual' : undefined} role="group" aria-label={label}>
      {actions.map(action => <div className="cl-context-row" data-separator={action.separator || undefined} key={action.label}>
        {action.to && !action.disabled
          ? <Link className="cl-context-action" data-destructive={action.destructive || undefined} to={action.to} onClick={() => close(true)}>{action.icon}{action.label}</Link>
          : <button className="cl-context-action" type="button" data-destructive={action.destructive || undefined}
              disabled={action.disabled} aria-pressed={action.checked} onClick={() => { close(true); action.run?.() }}>{action.icon}{action.label}</button>}
        {action.disabled && action.disabledReason && <small>{action.disabledReason}</small>}
      </div>)}
    </div>
  </details>
}
