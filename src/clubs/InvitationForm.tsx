import { useCallback, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubLoadError } from './ClubComponents'
import { getInvitationEligibility, searchInviteCandidates, type InviteCandidate, type InviteMode, type InvitePurpose } from './invitationsApi'
import { showClubPaymentProofs } from './paymentProofApi'

const labels = { name: 'Student Name', student_id: 'Student ID' }
const membershipLabels = {
  not_eligible: 'Not eligible. An active rejoin restriction or another eligibility rule may apply.',
  pending: 'Already has a pending invitation.',
  scheduled: 'Renewal already scheduled.',
  current: 'Current member.',
  expired: 'Membership expired.',
  not_a_member: 'Not a member.',
}

export default function InvitationForm({ clubId, duration, fee, busy, membershipRevision, onIssue, onClose, initialCandidate, renewalsOnly, requiresApproval }: {
  clubId: string
  duration: number
  fee: number
  busy: boolean
  membershipRevision: number
  onIssue: (candidate: InviteCandidate, purpose: InvitePurpose, renewalMonths: number | null) => void
  onClose: () => void
  initialCandidate?: InviteCandidate
  renewalsOnly?: boolean
  requiresApproval?: boolean
}) {
  const [mode, setMode] = useState<InviteMode>('name')
  const [input, setInput] = useState('')
  const [exact, setExact] = useState('')
  const [selected, setSelected] = useState(initialCandidate)
  const [customDuration, setCustomDuration] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [eligibilityRetry, setEligibilityRetry] = useState(0)
  const suggestions = useRef<HTMLUListElement>(null)
  const term = input.trim()
  const validExact = Boolean(term)
  const query = selected ? '' : mode === 'name' ? (term.length >= 3 ? term : '') : exact
  const load = useCallback((signal: AbortSignal) => query
    ? searchInviteCandidates(clubId, query, mode, signal) : Promise.resolve([]), [clubId, query, mode])
  const result = useAsyncLoad(load, 'Could not search for eligible students.', revision, mode === 'name' ? 275 : 0)
  const selectedId = selected?.student_uuid
  const loadEligibility = useCallback((signal: AbortSignal) => selectedId
    ? getInvitationEligibility(clubId, selectedId, signal) : Promise.resolve(null), [clubId, selectedId])
  const eligibility = useAsyncLoad(loadEligibility, 'Could not check invitation eligibility.', membershipRevision + eligibilityRetry)
  const purpose = eligibility?.data?.purpose
  const allowedPurpose = purpose && (purpose === 'renew' || !renewalsOnly)
  const matches = result?.data ?? []
  const maxDuration = Math.max(36, duration)
  const offeredDuration = purpose === 'renew' ? Number(customDuration ?? duration) : duration
  const validDuration = Number.isInteger(offeredDuration) && offeredDuration >= 1 && offeredDuration <= maxDuration

  function resetLookup() {
    setExact('')
    setSelected(undefined)
    setCustomDuration(undefined)
  }

  return (
    <div className="clubs-management">
      <form className="auth-form clubs-form club-invitation-lookup" onSubmit={(event) => {
        event.preventDefault()
        if (busy || mode === 'name' || !validExact) return
        setSelected(undefined)
        setExact(term)
        setRevision((value) => value + 1)
      }}>
        <label>Search by
          <select value={mode} disabled={busy} onChange={(event) => {
            setMode(event.target.value as InviteMode)
            setInput('')
            resetLookup()
          }}>
            {Object.entries(labels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>{labels[mode]}
          <input type="search" autoComplete="off" maxLength={120} disabled={busy} value={input}
            placeholder={mode === 'name' ? 'Enter at least 3 characters' : 'Enter the complete identifier'}
            onChange={(event) => { setInput(event.target.value); resetLookup() }}
            onKeyDown={(event) => {
              const first = suggestions.current?.querySelector('button')
              if (event.key === 'ArrowDown' && first) {
                event.preventDefault()
                first.focus()
              }
            }} />
        </label>
        {mode === 'student_id' && <button className="clubs-secondary" disabled={busy || !validExact}>Search Student ID</button>}
      </form>
      {query && !result && <p role="status">Searching eligible students…</p>}
      {query && result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {query && result?.data && matches.length === 0 && <p role="status">No unique eligible student found.</p>}
      {query && matches.some((candidate) => candidate.ambiguous_name) && <p role="status">For duplicate names, search by exact Student ID.</p>}
      {query && matches.some((candidate) => candidate.restricted) && (
        <p>The rejoin restriction must be lifted before you can send an invitation. <Link to={`/clubs/${clubId}/members?view=restrictions`}>View Rejoin Restrictions</Link></p>
      )}
      {query && matches.length > 0 && (
        <ul className="clubs-history" ref={suggestions} aria-label="Matching students" onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'ArrowDown' ? index + 1 : index - 1
          if (buttons[next]) {
            event.preventDefault()
            buttons[next].focus()
          }
        }}>
          {matches.map((candidate) => {
            const name = candidate.display_name?.trim() || 'Name unavailable'
            return <li key={candidate.student_uuid}>
              {candidate.restricted || candidate.ambiguous_name ? (
                <>{name}{candidate.restricted && <> · <strong>Restricted</strong></>}</>
              ) : <button type="button" className="clubs-secondary" disabled={busy}
                onClick={() => { setSelected(candidate); setInput(''); setExact(''); setCustomDuration(undefined) }}>
                {name}
              </button>}
            </li>
          })}
        </ul>
      )}
      <form className="auth-form clubs-form" onSubmit={(event) => {
        event.preventDefault()
        if (selected && allowedPurpose && validDuration && !busy) onIssue(selected, purpose, purpose === 'renew' ? offeredDuration : null)
      }}>
        {selected && <p role="status">Selected student <strong>{selected.display_name || 'Name unavailable'}</strong></p>}
        {selected && !eligibility && <p role="status">Checking membership eligibility…</p>}
        {selected && eligibility?.error && <ClubLoadError message={eligibility.error} retry={() => setEligibilityRetry((value) => value + 1)} />}
        {selected && eligibility?.data && (
          <p role="status">
            {membershipLabels[eligibility.data.membership_status]}
            {purpose ? <strong> {purpose === 'join' ? 'New Membership' : 'Renew Membership'}</strong>
              : eligibility.data.membership_status === 'current' && ' This membership cannot be renewed.'}
          </p>
        )}
        {purpose === 'join' && renewalsOnly && <p>Use the Club’s current joining policy for new memberships.</p>}
        {purpose === 'renew' && (
          <label>Renewal duration in months
            <input type="number" min={1} max={maxDuration} step={1} required disabled={busy}
              value={customDuration ?? duration} onChange={(event) => setCustomDuration(event.target.value)} />
            <small>Enter a whole number from 1 to {maxDuration}.</small>
          </label>
        )}
        {validDuration && <dl className="club-invitation-terms" aria-label="Offered terms">
          <div><dt>Membership duration</dt><dd>{offeredDuration} {offeredDuration === 1 ? 'month' : 'months'}</dd></div>
          <div><dt>Fee</dt><dd>{Number(fee) > 0 ? `RM ${Number(fee).toFixed(2)}` : 'Free'}</dd></div>
        </dl>}
        {Number(fee) > 0 && <p>{showClubPaymentProofs ? 'Arrange payment outside CampusLink.' : 'Arrange and verify payment outside CampusLink before sending.'}</p>}
        <div className="clubs-actions">
          <button type="submit" className="auth-button" disabled={!selected || !allowedPurpose || !validDuration || busy}>{busy ? 'Please wait…' : purpose === 'join' && requiresApproval ? 'Request Leader approval' : 'Send Invitation'}</button>
          <button type="button" className="clubs-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  )
}
