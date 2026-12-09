import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubDateTime, ClubLoadError, ClubPageControls } from './ClubComponents'
import { clubsPageSize, getClubLeadershipHistory, isMissingClubRpc, nominateClubLeader, searchClubLeaderByStudentId, searchClubLeaderCandidates, type ClubLeaderCandidate, type ManagedClub } from './clubsApi'
import { cancelLeadershipNomination, getLeadershipNominations, getNominationAudit, leadershipStatusLabels, type LeadershipNomination } from './leadershipInvitationsApi'

const searchModes = {
  name: { label: 'Student Name', hint: 'Enter at least 3 characters of a name.' },
  studentId: { label: 'Student ID', hint: 'Enter the complete Student ID, then select Search Student ID.' },
  uuid: { label: 'Auth UUID', hint: 'Paste the complete Auth UUID.' },
}
const authUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const inactiveLeadershipMessage = 'Leadership nominations are only allowed for active clubs.'

function nominationFailure({ code, status }: { code: string; status: number }) {
  const diagnostic = /^[A-Z0-9]{5,8}$/.test(code) ? ` (reference ${code})` : ''
  if (isMissingClubRpc({ code })) return 'The nomination API could not be found. Verify that Stage 2 is applied to the project this app uses.' + diagnostic
  if (code === '42501' || status === 401 || status === 403) return 'The request was denied. Verify your signed-in administrator access. If access is current, check the RPC and database permissions.' + diagnostic
  if (code === 'PT422') return inactiveLeadershipMessage + diagnostic
  if (code === 'PT409' || code === '23505') return 'The club or pending nomination changed. Check the refreshed club and invitations before trying again.' + diagnostic
  if (code === 'P0002') return 'The club could not be found. Check the refreshed club list.' + diagnostic
  if (code === '22023') return 'The database rejected the nomination. Verify the nominee is eligible, has no active rejoin restriction, and the required details are valid.' + diagnostic
  if (code.startsWith('23')) return 'A database integrity check rejected the nomination. Ask the project owner to review the Supabase error before retrying.' + diagnostic
  if (code === '40001' || code === '40P01' || code === '55P03') return 'A concurrent database change interrupted the nomination. Review the refreshed club and pending invitations.' + diagnostic
  if (!status || status >= 500) return 'Could not verify whether the nomination was saved. Check the refreshed club and pending invitations before trying again.' + diagnostic
  return 'The nomination request returned an unexpected response. Check the refreshed club and pending invitations before trying again.' + diagnostic
}

type LeaderFormProps = {
  club: ManagedClub
  saving: boolean
  setSaving: (saving: boolean) => void
  cancel: () => void
  onSaved: (name: string) => void
  onConflict: (message: string) => void
  recheckAccess: () => void
}

function NominateLeaderForm({ club, saving, setSaving, cancel, onSaved, onConflict }: Omit<LeaderFormProps, 'recheckAccess'>) {
  const [mode, setMode] = useState<keyof typeof searchModes>('name')
  const [searchInput, setSearchInput] = useState('')
  const [submittedId, setSubmittedId] = useState('')
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<ClubLeaderCandidate>()
  const [saveError, setSaveError] = useState('')
  const [review, setReview] = useState<{ candidate: ClubLeaderCandidate; reason: string; authorization: string; club: ManagedClub }>()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const suggestionsRef = useRef<HTMLUListElement>(null)
  const submitting = useRef(false)
  const hintId = useId()
  const term = searchInput.trim()
  const byStudentId = mode === 'studentId'
  const validTerm = mode === 'uuid' ? authUuid.test(term) : term.length >= 3
  const searchTerm = selected ? '' : byStudentId ? submittedId : validTerm ? term : ''
  const load = useCallback(async (signal: AbortSignal) => {
    if (!searchTerm) return []
    const matches = await (byStudentId ? searchClubLeaderByStudentId : searchClubLeaderCandidates)(searchTerm, signal)
    if (byStudentId && matches.length !== 1) return []
    return matches.filter((candidate) => candidate.student_uuid !== club.leader_id)
  }, [searchTerm, club.leader_id, byStudentId])
  const candidates = useAsyncLoad(load, 'Could not look up eligible students.', revision, byStudentId ? 0 : 275)
  const matches = candidates?.data ?? []
  const currentName = club.leaderName ?? (club.leader_id ? 'Name unavailable' : 'Unassigned')

  function reviewNomination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (review || saving || submitting.current || !club.leadership_revision || !selected || selected.student_uuid === club.leader_id) return
    const fields = new FormData(event.currentTarget)
    const reason = String(fields.get('reason') ?? '').trim()
    const authorization = String(fields.get('authorization') ?? '').trim()
    setSaveError('')
    if (!reason || reason.length > 1000 || !authorization || authorization.length > 2000) {
      setSaveError('Enter a reason of 1–1,000 characters and authorization details of 1–2,000 characters.')
      return
    }

    setReview({ candidate: selected, reason, authorization, club })
  }

  async function confirmNomination() {
    if (!review || saving || submitting.current) return
    if (club.leadership_revision !== review.club.leadership_revision || club.status !== 'active') {
      onConflict('The club changed after review. Check the refreshed club before making a new nomination.')
      return
    }
    submitting.current = true
    setSaving(true)
    try {
      const failure = await nominateClubLeader(review.club, review.candidate.student_uuid, review.reason, review.authorization)
      if (failure) {
        onConflict(nominationFailure(failure))
        return
      }
      onSaved(review.candidate.display_name || 'Name unavailable')
    } catch {
      onConflict('Could not verify whether the nomination was saved. Check the refreshed club and pending invitations before trying again.')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <section className="clubs-management" aria-label={`Nominate a leader for ${club.name}`}>
      <h4>Nominate Leader</h4>
      <p>Current leader <strong>{currentName}</strong></p>
      <div hidden={Boolean(review)}>
        <form className="auth-form clubs-form" onSubmit={(event) => {
          event.preventDefault()
          if (!byStudentId || !term || saving) return
          setSelected(undefined)
          setSaveError('')
          setSubmittedId(term)
          setRevision((value) => value + 1)
        }}>
          <label>Search by
            <select value={mode} disabled={saving} onChange={(event) => {
              setMode(event.target.value as keyof typeof searchModes)
              setSearchInput('')
              setSubmittedId('')
              setSelected(undefined)
              setSaveError('')
            }}>
              {Object.entries(searchModes).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>{searchModes[mode].label}
            <input
              ref={searchInputRef}
              type="search"
              autoComplete="off"
              aria-describedby={hintId}
              value={searchInput}
              maxLength={120}
              disabled={saving}
              onChange={(event) => {
                setSearchInput(event.target.value)
                setSubmittedId('')
                setSelected(undefined)
                setSaveError('')
              }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowDown') return
                const first = suggestionsRef.current?.querySelector('button')
                if (first) {
                  event.preventDefault()
                  first.focus()
                }
              }}
            />
          </label>
          <small id={hintId}>{searchModes[mode].hint}</small>
          {byStudentId && (
            <button className="clubs-secondary" type="submit" disabled={saving || !term}>Search Student ID</button>
          )}
        </form>

        {searchTerm && !candidates && <p role="status">Searching verified students…</p>}
        {searchTerm && candidates?.error && <ClubLoadError message={candidates.error} retry={() => setRevision((value) => value + 1)} />}
        {searchTerm && candidates?.data && (
          matches.length === 0 ? <p role="status">{byStudentId ? 'No unique eligible student found.' : 'No eligible students matched that search.'}</p> : (
            <ul className="clubs-history" ref={suggestionsRef} aria-label="Leadership candidates">
              {matches.map((candidate) => {
                const name = candidate.display_name || 'Name unavailable'
                const duplicate = matches.some((other) => other.student_uuid !== candidate.student_uuid
                  && other.display_name?.toLowerCase() === candidate.display_name?.toLowerCase())

                if (mode === 'name' && duplicate) return <li key={candidate.student_uuid}>{name} · Search by exact Student ID</li>
                return (
                  <li key={candidate.student_uuid}>
                    <button
                      type="button"
                      className="clubs-secondary"
                      disabled={saving}
                      onClick={() => {
                        setSelected(candidate)
                        setSaveError('')
                        if (byStudentId) {
                          setSearchInput('')
                          setSubmittedId('')
                        }
                        searchInputRef.current?.focus()
                      }}
                    >
                      {name}
                    </button>
                  </li>
                )
              })}
            </ul>
          )
        )}
        {selected && (
          <form className="auth-form clubs-form" onSubmit={reviewNomination}>
            <p>Selected nominee <strong>{selected.display_name || 'Name unavailable'}</strong></p>
            <label>Reason for changing leadership
              <textarea name="reason" rows={3} required maxLength={1000} disabled={saving} />
            </label>
            <label>External Taylor’s University authorization reference or notes
              <textarea name="authorization" rows={3} required maxLength={2000} disabled={saving} />
            </label>
            <small>These details are recorded in the administrator-only leadership history.</small>
            {saveError && <p className="auth-error" role="alert">{saveError}</p>}
            <button className="auth-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Review nomination'}</button>
          </form>
        )}
      </div>
      {review && (
        <section className="clubs-management" aria-label="Review nomination">
          <h5>Confirm leadership nomination</h5>
          <p><strong>Club</strong> {review.club.name}</p>
          <p><strong>Current leader</strong> {currentName}</p>
          <p><strong>Nominee</strong> {review.candidate.display_name || 'Name unavailable'}</p>
          <p><strong>Reason</strong> {review.reason}</p>
          <p><strong>University authorization</strong> {review.authorization}</p>
          <p>{review.club.leader_id ? 'The current leader loses leadership privileges immediately.' : 'The club is already without a leader.'}
            {' '}The club stays active and leaderless until the nominee accepts. The invitation expires after 14 days.</p>
          <div className="clubs-actions">
            <button type="button" className="auth-button" disabled={saving} onClick={() => void confirmNomination()}>
              {saving ? 'Sending…' : 'Confirm Nomination'}
            </button>
            <button type="button" className="clubs-secondary" disabled={saving} onClick={() => setReview(undefined)}>Back to edit</button>
          </div>
        </section>
      )}
      <div className="clubs-actions">
        <button className="clubs-secondary" type="button" onClick={cancel} disabled={saving}>Cancel</button>
      </div>
    </section>
  )
}

const eventLabels = {
  nominated: 'Nominated', vacancy_opened: 'Leadership vacancy opened',
  accepted: 'Accepted', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired',
}

function NominationAudit({ nomination }: { nomination: LeadershipNomination }) {
  const [retry, setRetry] = useState(0)
  const load = useCallback((signal: AbortSignal) => getNominationAudit(nomination.invitation_id, signal), [nomination.invitation_id])
  const result = useAsyncLoad(load, 'Could not load nomination events.', retry)
  return (
    <>
      {!result && <p role="status">Loading nomination events…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRetry((value) => value + 1)} />}
      {result?.data?.length === 0 && <p>No recorded events.</p>}
      {result?.data?.map((event) => (
        <p key={event.event_type}>{eventLabels[event.event_type]} · {event.actor_name} · <ClubDateTime value={event.recorded_at} /></p>
      ))}
    </>
  )
}

function NominationHistory({ clubId }: { clubId: string }) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [auditId, setAuditId] = useState<string>()
  const load = useCallback((signal: AbortSignal) => getLeadershipNominations(clubId, page, signal), [clubId, page])
  const result = useAsyncLoad(load, 'Could not load nomination history.', revision)
  return (
    <>
      {!result && <p role="status">Loading nomination history…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {result?.data?.length === 0 && <p>No nominations on this page.</p>}
      {result?.data && <>
        <ol className="clubs-history">
          {result.data.slice(0, clubsPageSize).map((nomination) => (
            <li key={nomination.invitation_id}>
              <p><strong>{nomination.nominee_name}</strong> · {leadershipStatusLabels[nomination.status]}</p>
              <p>Nominated by {nomination.administrator_name} on <ClubDateTime value={nomination.issued_at} /></p>
              <p>Outgoing leader {nomination.outgoing_leader_name} · Expires <ClubDateTime value={nomination.expires_at} /></p>
              {nomination.decided_at && <p>Decided <ClubDateTime value={nomination.decided_at} /></p>}
              <p className="clubs-description">Reason {nomination.reason}</p>
              <p className="clubs-description">External authorization {nomination.external_authorization}</p>
              {nomination.cancellation_reason && <p className="clubs-description">Cancellation reason {nomination.cancellation_reason}</p>}
              <button type="button" className="clubs-secondary" aria-expanded={auditId === nomination.invitation_id}
                onClick={() => setAuditId(auditId === nomination.invitation_id ? undefined : nomination.invitation_id)}>Nomination events</button>
              {auditId === nomination.invitation_id && <NominationAudit nomination={nomination} />}
            </li>
          ))}
        </ol>
        <ClubPageControls page={page} count={result.data.length} onPage={setPage} />
      </>}
    </>
  )
}

export function LeadershipNominations({ club, saving, setSaving, cancel, onSaved, onConflict, recheckAccess, onCancelled }: LeaderFormProps & {
  onCancelled: (message: string) => void
}) {
  const [revision, setRevision] = useState(0)
  const [confirmCancel, setConfirmCancel] = useState<string>()
  const [error, setError] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const cancelling = useRef(false)
  const load = useCallback((signal: AbortSignal) => getLeadershipNominations(club.id, 0, signal), [club.id])
  const result = useAsyncLoad(load, 'Could not check pending nominations.', revision)
  const pending = result?.data?.find((nomination) => nomination.status === 'pending')

  async function submitCancellation(event: FormEvent<HTMLFormElement>, nomination: LeadershipNomination) {
    event.preventDefault()
    if (saving || cancelling.current) return
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    setError('')
    if (!reason || reason.length > 1000) {
      setError('Enter a cancellation reason of 1–1,000 characters.')
      return
    }
    if (!window.confirm(`Cancel the nomination for ${nomination.nominee_name}? This will not assign a club leader.`)) return
    cancelling.current = true
    setSaving(true)
    try {
      const outcome = await cancelLeadershipNomination(nomination.invitation_id, reason)
      setConfirmCancel(undefined)
      onCancelled(outcome === 'cancelled' ? 'Nomination cancelled.' : `Nomination is already ${leadershipStatusLabels[outcome].toLowerCase()}.`)
    } catch (failure) {
      const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : null
      if (code === '42501') recheckAccess()
      else onConflict('Could not confirm cancellation. Review the refreshed nomination status.')
    } finally {
      cancelling.current = false
      setSaving(false)
    }
  }

  return (
    <section className="clubs-management" id={`nominate-leader-${club.id}`} aria-label={`Leadership nominations for ${club.name}`}>
      {!result && <p role="status">Checking pending nominations…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {pending && <>
        <p><strong>Pending nomination</strong> · {pending.nominee_name} · Expires <ClubDateTime value={pending.expires_at} /></p>
        {confirmCancel === pending.invitation_id ? (
          <form className="auth-form clubs-form" onSubmit={(event) => void submitCancellation(event, pending)}>
            <label>Private cancellation reason
              <textarea name="reason" rows={2} required maxLength={1000} disabled={saving} />
            </label>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <div className="clubs-actions">
              <button className="auth-button" disabled={saving}>Confirm cancellation</button>
              <button type="button" className="clubs-secondary" disabled={saving} onClick={() => { setError(''); setConfirmCancel(undefined) }}>Keep nomination</button>
            </div>
          </form>
        ) : <button type="button" className="clubs-secondary" disabled={saving} onClick={() => setConfirmCancel(pending.invitation_id)}>Cancel Nomination</button>}
      </>}
      {result?.data && !pending && club.status === 'active' &&
        <NominateLeaderForm {...{ club, saving, setSaving, cancel, onSaved, onConflict }} />}
      <button type="button" className="clubs-secondary" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
        {showHistory ? 'Hide nomination history' : 'View nomination history'}
      </button>
      {showHistory && <NominationHistory clubId={club.id} />}
    </section>
  )
}

export function LeadershipHistory({ club }: { club: ManagedClub }) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => getClubLeadershipHistory(club.id, page, signal), [club.id, page])
  const result = useAsyncLoad(load, 'Could not load leadership history.', revision)

  return (
    <section className="clubs-management" id={`leadership-history-${club.id}`} aria-label={`Leadership history for ${club.name}`}>
      <h4>Leadership History</h4>
      {!result && <p role="status">Loading leadership history…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {result?.data && (
        <>
          {result.data.length === 0 ? <p>No leadership changes on this page.</p> : (
            <ol className="clubs-history" start={page * clubsPageSize + 1}>
              {result.data.slice(0, clubsPageSize).map((change) => (
                <li key={change.id}>
                  <p><strong>Changed</strong> <ClubDateTime value={change.changed_at} /></p>
                  <p><strong>Previous leader</strong> {change.previous_leader_name?.trim() || 'Name unavailable'}</p>
                  <p><strong>New leader</strong> {change.new_leader_name?.trim() || 'Name unavailable'}</p>
                  <p><strong>Administrator</strong> {change.administrator_name?.trim() || 'Name unavailable'}</p>
                  <p className="clubs-description"><strong>Reason</strong> {change.reason}</p>
                  <p className="clubs-description"><strong>External authorization</strong> {change.external_authorization}</p>
                </li>
              ))}
            </ol>
          )}
          <ClubPageControls page={page} count={result.data.length} onPage={setPage} />
        </>
      )}
    </section>
  )
}
