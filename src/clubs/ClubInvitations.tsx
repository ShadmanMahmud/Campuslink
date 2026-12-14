import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubDateTime, ClubLoadError, ClubPageControls } from './ClubComponents'
import { clubsPageSize, getClub } from './clubsApi'
import InvitationForm from './InvitationForm'
import { cancelInvitation, getInvitations, getPendingInvitations, issueInvitation, offeredTerms, respondToInvitation, type Invitation, type InviteCandidate } from './invitationsApi'
import { getLeadershipInvitations, leadershipStatusLabels, respondToLeadershipInvitation } from './leadershipInvitationsApi'
import { getOfficerPermissions, requireOfficerPermission } from './officersApi'
import { OfficerInbox } from './ClubOfficers'
import { ResultState } from '../ui/InteractionControls'
import { ClubBrandAvatar, StudentClubStatus } from './StudentClubVisuals'
import { RefreshCw } from 'lucide-react'
import { IconButton } from '../ui/CompactControls'
import { requestJoinApproval, type JoinPolicy } from './membershipApi'
import { ClubPaymentProofSubmission } from './ClubPaymentProofs'
import { showClubPaymentProofs } from './paymentProofApi'
const EventInvitations = lazy(() => import('./events/StudentEventLists'))

function invitationError(error: unknown, fallback: string) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  if (code === '42501') return 'You no longer have permission for this invitation action.'
  if (code === 'PT409') return 'The invitation or membership has changed. A fresh invitation may be needed.'
  if (code === 'PT422') return 'The club or recipient is no longer eligible for this invitation action.'
  if (code === '22023') return 'The student is ineligible for this invitation type, or the details are invalid. Check their current or scheduled membership.'
  return fallback
}

function useInvitationAction() {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>()
  async function run(operation: () => Promise<string>, fallback: string) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setFeedback(undefined)
    try {
      setFeedback({ message: await operation(), error: false })
    } catch (error) {
      setFeedback({ message: invitationError(error, fallback), error: true })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, feedback, run, clear: () => setFeedback(undefined) }
}

function InvitationFeedback({ feedback }: { feedback?: { message: string; error: boolean } }) {
  if (!feedback) return null
  return <p className={feedback.error ? 'auth-error' : 'profile-success'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>
}

export function ManageInvitations({ clubId, duration, fee, isLeader, policy }: {
  clubId: string; duration: number; fee: number; isLeader?: boolean; policy?: JoinPolicy
}) {
  const { state } = useLocation()
  const proposed = state?.membershipContact as { id?: string; name?: string } | undefined
  const initialCandidate: InviteCandidate | undefined = proposed && typeof proposed.name==='string' && typeof proposed.id==='string' && /^[a-f\d-]{36}$/i.test(proposed.id) ?
    {student_uuid:proposed.id,display_name:proposed.name,ambiguous_name:false,restricted:false} : undefined
  const renewalsOnly = policy === 'request_approval' || (policy === 'leader_only' && !isLeader)
  const [open, setOpen] = useState(!renewalsOnly)
  const [revision, setRevision] = useState(0)
  const action = useInvitationAction()

  return (
    <section className="clubs-management" aria-label="Manage Invitations">
      <InvitationFeedback feedback={action.feedback} />
      <InvitationManagementNav clubId={clubId} inviteLabel={renewalsOnly ? 'Renew Membership' : 'Invite Student'} onInvite={() => { action.clear(); setOpen(true) }} />
      {open && (
        <InvitationForm initialCandidate={initialCandidate} clubId={clubId} duration={duration} fee={fee} busy={action.busy} membershipRevision={revision}
          onClose={() => { setOpen(false); action.clear() }}
          renewalsOnly={renewalsOnly}
          requiresApproval={policy === 'officer_approval' && !isLeader}
          onIssue={(candidate, purpose, months) => void action.run(async () => {
            await requireOfficerPermission(clubId, 'manage_invitations')
            if (purpose === 'join' && policy === 'officer_approval' && !isLeader) {
              await requestJoinApproval(clubId, candidate.student_uuid)
              setOpen(false)
              return 'Invitation submitted for Leader approval.'
            }
            await issueInvitation(clubId, candidate.student_uuid, purpose, months)
            setOpen(false)
            return purpose === 'renew' ? 'Renewal invitation sent.' : 'Membership invitation sent.'
          }, 'Could not confirm issuance. Check pending invitations before trying again.').finally(() => setRevision((value) => value + 1))} />
      )}
    </section>
  )
}

function InvitationManagementNav({ clubId, onInvite, inviteLabel = 'Invite Student' }: { clubId: string; onInvite?: () => void; inviteLabel?: string }) {
  const path = `/clubs/${clubId}/invitations`
  return <nav className="clubs-actions club-invitation-nav" aria-label="Invitation management">
    {onInvite ? <button className="clubs-secondary" type="button" aria-current="page" onClick={onInvite}>{inviteLabel}</button> :
      <Link className="clubs-secondary" to={path}>Invite Student</Link>}
    <Link className="clubs-secondary" aria-current={onInvite ? undefined : 'page'} to={path + '/pending'}>Pending Invitations</Link>
  </nav>
}

export function PendingInvitations() {
  const { clubId = '' } = useParams()
  const [cancelId, setCancelId] = useState<string>()
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const action = useInvitationAction()
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const load = useCallback(async (signal: AbortSignal) => {
    const club = await getClub(clubId, signal)
    const permissions = await getOfficerPermissions(clubId, signal)
    if (!club || !permissions.manage_invitations || club.status !== 'active') return null
    const started = performance.now()
    const rows = await getPendingInvitations(clubId, page, signal)
    return { rows, started }
  }, [clubId, page])
  const pending = useAsyncLoad(load, 'Could not load pending invitations. Invitation management permission is required in an active Restricted club.', revision)
  const data = pending?.data
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  useEffect(() => {
    if (!data?.rows.length) return
    const firstExpiry = Math.min(...data.rows.map((row) => row.milliseconds_until_expiry))
    const delay = Math.min(2_147_483_647, Math.max(1000, firstExpiry - (performance.now() - data.started)))
    const timer = window.setTimeout(refresh, delay)
    return () => window.clearTimeout(timer)
  }, [data, refresh])

  return (
    <section className="section-card clubs-card club-management-surface club-invitation-management" aria-label="Pending Invitations">
      <h2>Manage Invitations</h2>
      <InvitationFeedback feedback={action.feedback} />
      {!pending && <p role="status">Loading pending invitations…</p>}
      {pending?.error && <ClubLoadError message={pending.error} retry={refresh} />}
      {data === null && <p>Invitation management is unavailable for this club or account.</p>}
      {data && <>
        <InvitationManagementNav clubId={clubId} />
        {data.rows.length === 0 && <p>{page ? 'No pending invitations on this page.' : 'No pending invitations.'}</p>}
        <ul className="clubs-member-list">
          {data.rows.slice(0, clubsPageSize).map((row) => (
            <li className="clubs-member-row" key={row.invitation_id}>
              <div className="clubs-member-identity">
                <strong>{row.recipient_name ?? 'Name unavailable'}</strong>
                <small>{row.purpose === 'renew' ? 'Renewal' : 'New Membership'} · {row.duration_months} {row.duration_months === 1 ? 'month' : 'months'} · Expires <ClubDateTime value={row.expires_at} /></small>
                <small>Sent by {row.issuer_name || 'Name unavailable'}</small>
              </div>
              {row.can_cancel && <button type="button" className="clubs-secondary" disabled={action.busy}
                aria-label={`Cancel invitation for ${row.recipient_name ?? 'unnamed student'}`}
                aria-expanded={cancelId === row.invitation_id}
                onClick={() => { action.clear(); setCancelId(row.invitation_id) }}>Cancel</button>}
            </li>
          ))}
        </ul>
        {cancelId && data.rows.slice(0, clubsPageSize).some((row) => row.invitation_id === cancelId && row.can_cancel) && (
          <form className="auth-form clubs-form" onSubmit={(event) => {
            event.preventDefault()
            const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
            if (action.busy) return
            if (!reason) {
              const field = event.currentTarget.elements.namedItem('reason') as HTMLTextAreaElement
              field.setCustomValidity('Enter a cancellation reason.')
              field.reportValidity()
              return
            }
            if (!window.confirm('Cancel this invitation? The student will no longer be able to accept it.')) return
            void action.run(async () => {
              await requireOfficerPermission(clubId, 'manage_invitations')
              const result = await cancelInvitation(cancelId, reason)
              return result === 'expired' ? 'This invitation had already expired.' : 'Invitation cancelled.'
            }, 'Could not confirm cancellation. Check the refreshed list.').finally(() => {
              setCancelId(undefined)
              setPage(0)
              refresh()
            })
          }}>
            <label>Cancellation reason
              <textarea name="reason" rows={2} required maxLength={1000} disabled={action.busy}
                onInput={(event) => event.currentTarget.setCustomValidity('')} />
              <small>The recipient can read this reason.</small>
            </label>
            <div className="clubs-actions">
              <button type="submit" className="auth-button" disabled={action.busy}>Confirm cancellation</button>
              <button type="button" className="clubs-secondary" disabled={action.busy} onClick={() => setCancelId(undefined)}>Keep invitation</button>
            </div>
          </form>
        )}
        <ClubPageControls page={page} count={data.rows.length} disabled={action.busy}
          onPage={(next) => { setCancelId(undefined); setPage(next) }} />
      </>}
    </section>
  )
}

function MyLeadershipInvitations() {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const action = useInvitationAction()
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  const load = useCallback((signal: AbortSignal) => getLeadershipInvitations(page, signal), [page])
  const result = useAsyncLoad(load, 'Could not load club leadership invitations.', revision)

  function respond(invitationId: string, clubName: string, response: 'accept' | 'decline') {
    if (response === 'accept' && !window.confirm(
      `Accept leadership of “${clubName}”? You will become responsible for the club and its membership management.`,
    )) return
    void action.run(async () => {
      const outcome = await respondToLeadershipInvitation(invitationId, response)
      if (outcome === 'accepted') return 'This leadership invitation was accepted. View current leadership in My Clubs or on the club page.'
      if (outcome === 'declined') return 'This leadership invitation was declined.'
      if (outcome === 'cancelled') return 'This leadership invitation was cancelled.'
      return 'This leadership invitation has expired.'
    }, 'Could not confirm your response. Check the refreshed leadership invitation before trying again.').finally(refresh)
  }

  return (
    <section className="clubs-management" aria-label="Leadership Invitations">
      <div className="club-inbox-tools"><IconButton label="Refresh leadership invitations" disabled={action.busy} onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>
      <InvitationFeedback feedback={action.feedback} />
      {!result && <p role="status">Loading leadership invitations…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={refresh} />}
      {result?.data && <>
        {result.data.length === 0 && <p>{page ? 'No leadership invitations on this page.' : 'No leadership invitations.'}</p>}
        <div className="clubs-list">
          {result.data.slice(0, clubsPageSize).map((invitation) => (
            <article className="section-card clubs-card" key={invitation.invitation_id}>
              <div className="clubs-card-heading">
                <h3>{invitation.club_name}</h3>
                <StudentClubStatus status={invitation.status} label={leadershipStatusLabels[invitation.status]} />
              </div>
              <p className="student-club-meta">Leadership nomination · Expires <ClubDateTime value={invitation.expires_at} /></p>
              {invitation.status === 'pending' && <>
                <div className="clubs-actions">
                  <button type="button" className="auth-button" disabled={action.busy}
                    onClick={() => respond(invitation.invitation_id, invitation.club_name, 'accept')}>Accept Leadership</button>
                  <button type="button" className="clubs-secondary" disabled={action.busy}
                    onClick={() => respond(invitation.invitation_id, invitation.club_name, 'decline')}>Decline</button>
                </div>
              </>}
              {invitation.status === 'accepted' && <Link to={`/clubs/${invitation.club_id}`}>View club</Link>}
            </article>
          ))}
        </div>
        <ClubPageControls page={page} count={result.data.length} disabled={action.busy} onPage={setPage} />
      </>}
    </section>
  )
}

function ClubMembershipInbox({ userId }: { userId: string }) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const action = useInvitationAction()
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  const load = useCallback((signal: AbortSignal) => getInvitations(userId, page, signal), [userId, page])
  const result = useAsyncLoad(load, 'Could not load invitations.', revision)
  const data = result?.data

  function respond(invitation: Invitation, response: 'accept' | 'decline') {
    if (response === 'accept' && !window.confirm(
      'Accept this ' + (invitation.purpose === 'renew' ? 'renewal' : 'membership') + ' invitation?\n\nOffered terms: ' +
      offeredTerms(invitation.duration_months, invitation.fee_myr) + '.' +
      (Number(invitation.fee_myr) > 0 ? ' Any payment arrangements take place outside CampusLink.' : ''),
    )) return
    void action.run(async () => {
      const outcome = await respondToInvitation(invitation.id, response)
      if (outcome.invitation_status === 'expired') return 'This invitation has expired. Ask the club leader for a fresh invitation.'
      if (outcome.invitation_status === 'declined') return 'Invitation declined.'
      if (outcome.already_accepted) return 'This invitation was already accepted. View the recorded term below or in My Clubs.'
      return invitation.purpose === 'renew' ? 'Renewal accepted. View the membership dates below or in My Clubs.'
        : 'Invitation accepted. Your membership is available in My Clubs.'
    }, 'Could not confirm your response. Check the refreshed list before trying again.').finally(refresh)
  }

  return (
    <section className="section-card clubs-card student-club-inbox" aria-label="Club Membership Invitations">
      <div className="club-inbox-tools"><IconButton label="Refresh club invitations" disabled={action.busy || !result} onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>
      <InvitationFeedback feedback={action.feedback} />
      {!result && <ResultState kind="loading">Loading invitations…</ResultState>}
      {result?.error && <ClubLoadError message={result.error} retry={refresh} />}
      {data && <>
        {!data.invitations.length && <ResultState kind="empty">{page === 0 ? 'No Club invitations yet.' : 'No Club invitations on this page.'}</ResultState>}
        {data.invitations.length > 0 && <div className="clubs-list student-membership-list">
          {data.invitations.slice(0, clubsPageSize).map((invitation) => {
            const expired = invitation.status === 'pending' && Date.parse(invitation.expires_at) <= data.asOf
            const status = expired ? 'expired' : invitation.status
            const term = data.terms.get(invitation.id)
            return (
              <article className="section-card clubs-card" key={invitation.id}>
                <div className="student-club-identity-row">
                  <ClubBrandAvatar club={invitation.clubs && { id: invitation.club_id, ...invitation.clubs }} userId={userId} />
                  <div><h3>{invitation.clubs?.name ?? 'Club unavailable'}</h3><StudentClubStatus status={status} /></div>
                </div>
                <p className="student-membership-terms">{invitation.purpose === 'renew' ? 'Renew Membership' : 'New Membership'} · {offeredTerms(invitation.duration_months, invitation.fee_myr)}</p>
                <p className="student-club-meta">Expires <ClubDateTime value={invitation.expires_at} /></p>
                <details className="club-details"><summary>Invitation details</summary>
                  <p>Issued <ClubDateTime value={invitation.issued_at} /></p>
                  {term && <p>{Date.parse(term.started_at) > data.asOf ? 'Scheduled start' : 'Term started'} <ClubDateTime value={term.started_at} />{term.expires_at && <> · Term expires <ClubDateTime value={term.expires_at} /></>}</p>}
                  {Number(invitation.fee_myr) > 0 && <p>Payment arrangements are handled outside CampusLink.</p>}
                </details>
                {status === 'pending' && <>
                  <div className="clubs-actions">
                    {showClubPaymentProofs && Number(invitation.fee_myr) > 0 && invitation.clubs?.status === 'active'
                      ? <ClubPaymentProofSubmission invitationId={invitation.id} invitationRevision={revision} accept={<button type="button" className="auth-button"
                        disabled={action.busy} onClick={() => respond(invitation, 'accept')}>Accept</button>} />
                      : <button type="button" className="auth-button" disabled={action.busy || invitation.clubs?.status !== 'active'} onClick={() => respond(invitation, 'accept')}>Accept</button>}
                    <button type="button" className="clubs-secondary" disabled={action.busy} onClick={() => respond(invitation, 'decline')}>Decline</button>
                  </div>
                  {invitation.clubs?.status !== 'active' && <p>This club is unavailable for acceptance.</p>}
                </>}
              </article>
            )
          })}
        </div>}
        <ClubPageControls page={page} count={data.invitations.length} disabled={action.busy} onPage={setPage} />
      </>}
    </section>
  )
}


export function MyInvitations({ userId }: { userId: string }) {
  return <InvitationCategories key={userId} userId={userId} />
}

function InvitationCategories({ userId }: { userId: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const prefix = useId()
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const [eventRefresh, setEventRefresh] = useState<HTMLDivElement | null>(null)
  const categories = [
    { name: 'Club Invitations', hash: '#club-invitations' },
    { name: 'Event Invitations', hash: '#event-invitations' },
    { name: 'Officer Invitations', hash: '#officer-invitations' },
    { name: 'Leadership Invitations', hash: '#leadership-invitations' },
  ]
  // Existing APIs are paginated and return no authoritative aggregate counts.
  // Honor explicit Event deep links; otherwise default to Club Invitations.
  const hash = location.hash === '#leadership-nominations' ? '#leadership-invitations' : location.hash
  const selected = Math.max(0, categories.findIndex(category => category.hash === hash))
  function select(index: number, focus = false) {
    navigate({ pathname: location.pathname, search: location.search, hash: categories[index].hash }, { replace: true })
    if (focus) buttons.current[index]?.focus()
  }
  return <section className="event-student-page club-invitation-page" aria-label="My Invitations">
    <h2>My Invitations</h2>
    <div className="club-invitation-category-bar" data-event={selected === 1 || undefined}>
    <nav className="clubs-nav invitation-tabs student-invitation-tabs" role="tablist" aria-label="Invitation categories">
      {categories.map((category, index) => <button key={category.hash} ref={element => { buttons.current[index] = element }}
        type="button" role="tab" id={prefix + '-tab-' + index} aria-controls={prefix + '-panel-' + index}
        aria-selected={selected === index} tabIndex={selected === index ? 0 : -1} className="clubs-secondary"
        onClick={() => select(index)} onKeyDown={event => {
          let next: number
          if (event.key === 'ArrowRight') next = (index + 1) % categories.length
          else if (event.key === 'ArrowLeft') next = (index + categories.length - 1) % categories.length
          else if (event.key === 'Home') next = 0
          else if (event.key === 'End') next = categories.length - 1
          else return
          event.preventDefault(); select(next, true)
        }}>{category.name}</button>)}
    </nav>
    {selected === 1 && <div ref={setEventRefresh} />}
    </div>
    {categories.map((category, index) => <div key={category.hash} role="tabpanel" id={prefix + '-panel-' + index}
      aria-labelledby={prefix + '-tab-' + index} hidden={selected !== index} tabIndex={0}>
      {selected === index && (index === 0 ? <ClubMembershipInbox userId={userId} />
        : index === 1 ? <Suspense fallback={<p role="status">Loading Event invitations…</p>}><EventInvitations userId={userId} refreshTarget={eventRefresh} /></Suspense>
          : index === 2 ? <OfficerInbox /> : <MyLeadershipInvitations />)}
    </div>)}
  </section>
}
