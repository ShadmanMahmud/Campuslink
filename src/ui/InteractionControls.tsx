import { useId, type ComponentProps, type HTMLAttributes, type ReactNode } from 'react'
import { CircleAlert, SearchX } from 'lucide-react'
import './interactions.css'

export function ActionButton({ variant = 'secondary', pending, pendingLabel = 'Processing…', children, ...props }:
  ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'destructive'; pending?: boolean; pendingLabel?: string }) {
  return <button type="button" {...props} className={('cl-button ' + (props.className ?? '')).trim()} data-variant={variant}
    disabled={pending || props.disabled} aria-busy={pending || undefined}>{pending ? pendingLabel : children}</button>
}

export function TabNavigation({ className = '', ...props }: HTMLAttributes<HTMLElement>) {
  return <nav {...props} className={'cl-tabs ' + className} />
}

export function ResultState({ kind, children, retry, retryLabel = 'Retry', className }: {
  kind: 'loading' | 'empty' | 'error'
  children: ReactNode
  retry?: () => void
  retryLabel?: string
  className?: string
}) {
  return <div className={className ? `cl-state ${className}` : 'cl-state'} data-kind={kind}>
    {kind === 'empty' && <SearchX size={18} aria-hidden="true" />}
    {kind === 'error' && <CircleAlert size={18} aria-hidden="true" />}
    <p role={kind === 'error' ? 'alert' : kind === 'loading' ? 'status' : undefined}>{children}</p>
    {kind === 'loading' && <div className="cl-state-bars" aria-hidden="true"><span /><span /></div>}
    {retry && <ActionButton onClick={retry}>{retryLabel}</ActionButton>}
  </div>
}

const outcomeTones = {
  approved: 'success', accepted: 'success', confirmed: 'success',
  pending: 'warning', frozen: 'warning',
  cancelled: 'error', rejected: 'error',
} as const

export function StatusBadge({ state, tone, children, className = '' }: {
  state: string; tone?: 'neutral' | 'success' | 'warning' | 'error' | 'info'; children: ReactNode; className?: string
}) {
  const outcome = Object.hasOwn(outcomeTones, state) ? outcomeTones[state as keyof typeof outcomeTones] : 'neutral'
  return <span className={'cl-status ' + className} data-status={state} data-tone={tone ?? outcome}>{children}</span>
}

export function SegmentedControl<T extends string>({ label, value, options, change }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; change: (value: T) => void
}) {
  const name = useId()
  return <fieldset className="cl-segmented">
    <legend>{label}</legend>
    <div>
      {options.map(option => <label key={option.value}>
        <input type="radio" name={name} checked={option.value === value} onChange={() => change(option.value)} />
        <span>{option.label}</span>
      </label>)}
    </div>
  </fieldset>
}
