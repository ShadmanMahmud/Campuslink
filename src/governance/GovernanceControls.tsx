import { useEffect, useRef, useState, type FormEvent } from 'react'
import { RefreshCw } from 'lucide-react'
import { IconButton } from '../ui/CompactControls'
import { ActionButton, ResultState, StatusBadge } from '../ui/InteractionControls'
import { governanceConflict, governanceDate, governanceError, type Restriction } from './governanceApi'
import './student-governance.css'

export function GovernanceRefresh({label, refresh}: {label: string; refresh: () => void}) {
  return <IconButton label={label} onClick={refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton>
}

export function GovernanceReadState({read, loading, refresh}: {
  read: {error?: string} | undefined; loading: string; refresh: () => void
}) {
  if (!read) return <ResultState kind="loading">{loading}</ResultState>
  if (read.error) return <ResultState kind="error" retry={refresh}>{read.error}</ResultState>
  return null
}

export function RestrictionStatus({restriction, unavailable = 'No active restriction'}: {
  restriction: Restriction | null; unavailable?: string
}) {
  return restriction?.active ? <StatusBadge state="restricted" tone="warning">
    {restriction.expires ? `Until ${governanceDate(restriction.expires)}` : 'Indefinite'}
  </StatusBadge> : <StatusBadge state="clear">{unavailable}</StatusBadge>
}

export type DecisionInput = { reason: string; explanation: string; expires: string | null }

export function GovernanceDecisionForm({title, submitLabel, publicLabel = 'Student-facing explanation', confidential = true,
  expiration = false, destructive = false, save, close, refresh}: {
  title: string; submitLabel: string; publicLabel?: string | null; confidential?: boolean; expiration?: boolean;
  destructive?: boolean; save: (input: DecisionInput) => Promise<unknown>; close: () => void; refresh: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const inFlight = useRef(false)
  const firstField = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const origin = document.activeElement as HTMLElement | null
    firstField.current?.focus()
    return () => { if (origin?.isConnected) origin.focus() }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current || stale) return
    const form = new FormData(event.currentTarget)
    const reason = String(form.get('reason') ?? '').trim()
    const explanation = String(form.get('explanation') ?? '').trim()
    const rawExpiry = String(form.get('expires') ?? '')
    const expiry = rawExpiry ? new Date(rawExpiry) : null
    if (!reason || (confidential && publicLabel && !explanation)) { setError('Complete the required fields.'); return }
    if (expiry && !(expiry.getTime() > Date.now())) { setError('Choose a future expiration or leave it blank.'); return }
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await save({reason, explanation, expires: expiry?.toISOString() ?? null})
      close()
      refresh()
    } catch (failure) {
      setStale(governanceConflict(failure))
      setError(!confidential && governanceConflict(failure) ? 'This decision changed or already has an appeal. Refresh to check eligibility.' : governanceError(failure))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return <form className="sg-form" aria-label={title} onSubmit={event => void submit(event)}>
    <h3>{title}</h3>
    <label className="cl-field">{confidential ? 'Confidential administrative reason' : 'Appeal explanation'}
      <textarea ref={firstField} name="reason" rows={3} required maxLength={2000} disabled={busy} />
    </label>
    {publicLabel && <label className="cl-field">{publicLabel}
      <textarea name="explanation" rows={3} required={confidential} maxLength={confidential ? 1000 : 2000} disabled={busy} />
    </label>}
    {expiration && <label className="cl-field">Expiration (optional)<input name="expires" type="datetime-local" disabled={busy} /></label>}
    {error && <ResultState kind="error" retry={stale ? () => {close(); refresh()} : undefined} retryLabel="Refresh record">{error}</ResultState>}
    <div className="sg-actions">
      <ActionButton variant="ghost" disabled={busy} onClick={close}>Cancel</ActionButton>
      <ActionButton type="submit" variant={destructive ? 'destructive' : 'primary'} pending={busy} disabled={stale}>{submitLabel}</ActionButton>
    </div>
  </form>
}
