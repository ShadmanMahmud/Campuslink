import { Users } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import useMembershipAction from './useMembershipAction'
import { ClubDateTime, ClubLoadError, ClubPageControls } from './ClubComponents'
import { clubsPageSize, type Club } from './clubsApi'
import { decideJoinApproval, getJoinApprovals, getMembership, getMyTerms, joinPoliciesEnabled, joinPolicyLabels, membershipAction, requestJoinApproval, type JoinPolicy, type Settings } from './membershipApi'
import { getOfficerPermissions, permissionDescription } from './officersApi'
import useClubRefresh from './useClubRefresh'
import { ActionButton, ResultState, StatusBadge } from '../ui/InteractionControls'
import { CompactPages } from '../ui/CompactControls'
import { useConfirmation } from '../ui/useConfirmation'
import { ManagementRecord } from '../ui/ManagementRecord'
import { showClubPaymentProofs } from './paymentProofApi'
import { VisualAvatar } from '../ui/VisualMedia'
import { StudentClubStatus } from './StudentClubVisuals'

export function Feedback({ error, notice }: { error: string; notice: string }) {
  return <>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="profile-success" role="status">{notice}</p>}
  </>
}

export function SettingsForm({ settings, busy, save, cancel }: { settings: Settings | null; busy: boolean; save: (value: Settings) => void; cancel: () => void }) {
  const [selection, setSelection] = useState(settings?.policy ?? settings?.mode ?? 'open')
  const mode = selection === 'open' ? 'open' : 'restricted'
  const [error, setError] = useState('')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const duration = Number(fields.get('duration'))
    const fee = Number(fields.get('fee'))
    if (mode === 'restricted' && (!Number.isInteger(duration) || duration < 1 || duration > 2147483647 ||
      !Number.isFinite(fee) || fee < 0 || fee > 99999999.99)) {
      setError('Enter a positive whole number of months and a valid MYR fee.')
      return
    }
    setError('')
    const policy = selection !== 'open' && selection !== 'restricted' ? selection : undefined
    save({ mode, policy, duration_months: mode === 'restricted' ? duration : null, fee_myr: mode === 'restricted' ? fee : 0 })
  }
  return (
    <form className="auth-form clubs-form" onSubmit={submit}>
      <label>Membership type
        <select value={selection} disabled={busy} onChange={(event) => setSelection(event.target.value as typeof selection)}>
          <option value="open">Open</option>
          <option value="restricted">Restricted</option>
          {joinPoliciesEnabled && Object.entries(joinPolicyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {mode === 'open' ? <p>Free to join with no expiration.</p> : <>
        <label>Duration in months
          <input name="duration" type="number" min={1} max={2147483647} step={1} required disabled={busy} defaultValue={settings?.duration_months ?? ''} />
        </label>
        <label>Fee (MYR)
          <input name="fee" type="number" min={0} max={99999999.99} step="0.01" disabled={busy} defaultValue={settings?.fee_myr ?? 0} />
        </label>
      </>}
      <p>Existing membership terms keep their original dates.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="clubs-actions">
        <button type="submit" className="auth-button" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="clubs-secondary" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </form>
  )
}

export function ClubMembership({ club, userId, isLeader }: {
  club: Club & { leader_id: string | null; leaderName: string | null }
  userId: string
  isLeader: boolean
}) {
  const action = useMembershipAction()
  const { refresh } = action
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  const focus = useClubRefresh()
  const load = useCallback(async (signal: AbortSignal) => {
    const [membership, permissions] = await Promise.all([
      getMembership(club.id, userId, signal), getOfficerPermissions(club.id, signal),
    ])
    return { ...membership, permissions }
  }, [club.id, userId])
  const result = useAsyncLoad(load, 'Could not load membership information.', action.revision + focus.revision)
  const { settings, term, restricted, permissions, requestStatus } = result?.data ?? {}
  return (
    <section id="club-membership" className="clubs-management student-membership-card" aria-label="Club membership">
      <div className="clubs-card-heading"><h3>Membership</h3>{result?.data && <StudentClubStatus
        status={restricted ? 'restricted' : term && club.status !== 'active' ? 'hold' : isLeader || permissions?.can_post || term ? 'current' : 'none'}
        label={restricted ? 'Rejoin restricted' : isLeader ? 'Club Leader' : permissions?.can_post ? 'Club Officer' : term ? 'Member' : 'Not a member'} />}</div>
      {(isLeader || term) && !restricted && club.status === 'active' && (
        <Link className="cl-button" to={`/clubs/${club.id}/members`}><Users size={16} aria-hidden="true" />View Members</Link>
      )}
      <Feedback {...action.feedback} />
      {!result && <ResultState kind="loading">Loading membership…</ResultState>}
      {result?.error && <ClubLoadError message={result.error} retry={action.refresh} />}
      {result?.data && <>
        {club.status !== 'active' ? <p>Joining and membership management are unavailable while this club is inactive.</p> :
          !settings ? <p>Joining is not configured yet.</p> :
            settings.mode === 'open' ? <p className="student-membership-terms">Open · Free to join</p> :
              <>
                <p className="student-membership-terms">{settings.policy ? joinPolicyLabels[settings.policy] : 'Restricted'} · {settings.duration_months} months · {settings.fee_myr > 0 ? `RM ${Number(settings.fee_myr).toFixed(2)}` : 'Free'}</p>
                {!isLeader && (club.leader_id ? <details className="club-details"><summary>Membership policy</summary><p>{settings.policy === 'request_approval' ? 'The Club Leader reviews your request before sending an invitation.' : <>Membership is by invitation. Contact the Club Leader{club.leaderName ? ` (${club.leaderName})` : ''} to arrange membership.</>} Any payment arrangements take place outside CampusLink.</p></details> : <p>Restricted membership invitations are paused until a club leader is in place.</p>)}
              </>}
        {!isLeader && term && <p>{club.status === 'active' ? 'Current member' : 'Membership on hold'}{term.expires_at && <> · Expires <ClubDateTime value={term.expires_at} /></>}</p>}
        {!isLeader && !term && !restricted && <p>No current membership. <Link to="/clubs/mine">View membership history</Link>.</p>}
        {!isLeader && term && !term.expires_at && <p>No expiration date applies to this membership term.</p>}
        {!isLeader && term && settings?.mode === 'restricted' && <p>Renewal requires an authorized invitation. Payments remain external.</p>}
        {restricted && <p>You cannot rejoin until the club leader lifts your restriction.</p>}
        {isLeader && <p>Transfer leadership before leaving this club.</p>}
        {!isLeader && permissions?.can_post && <p>Club Officer · {permissionDescription(permissions.manage_invitations, permissions.manage_members)}</p>}
        {!isLeader && term && (
          <button className="clubs-secondary" type="button" disabled={action.busy} onClick={() => {
            if (window.confirm(`Leave “${club.name}”?`)) void action.run(() => membershipAction('leave_club', club.id), 'You left the club.')
          }}>Leave Club</button>
        )}
        {!isLeader && !term && !restricted && club.status === 'active' && settings?.mode === 'open' && (
          <button className="auth-button" type="button" disabled={action.busy} onClick={() => void action.run(() => membershipAction('join_open_club', club.id), 'You joined the club.')}>
            {action.busy ? 'Joining…' : 'Join Club'}
          </button>
        )}
        {!isLeader && !term && !restricted && club.status === 'active' && club.leader_id && settings?.policy === 'request_approval' && <>
          {requestStatus === 'pending' && <div role="status"><StatusBadge state="pending" tone="warning">Awaiting Leader approval</StatusBadge></div>}
          {requestStatus === 'approved' && <Link to="/clubs/invitations">Check your invitations</Link>}
          {requestStatus === 'rejected' && <p>Your previous request was declined.</p>}
          {requestStatus !== 'pending' && requestStatus !== 'approved' && <ActionButton variant="primary"
            pending={action.busy} pendingLabel="Sending request…" onClick={() => void action.run(() => requestJoinApproval(club.id), 'Membership request sent.')}>Request membership</ActionButton>}
        </>}
      </>}
    </section>
  )
}

export function ClubJoinApprovals({ clubId, policy, fee }: { clubId: string; policy: JoinPolicy; fee: number }) {
  const [page, setPage] = useState(0)
  const action = useMembershipAction()
  const confirmation = useConfirmation()
  const load = useCallback((signal: AbortSignal) => getJoinApprovals(clubId, page, signal), [clubId, page])
  const result = useAsyncLoad(load, 'Could not load membership approvals.', action.revision)
  return <section className="club-join-approvals" aria-label="Membership approvals">
    <h3>{policy === 'request_approval' ? 'Membership requests' : 'Officer invitation approvals'}</h3>
    {confirmation.dialog}
    <Feedback {...action.feedback} />
    {!result && <ResultState kind="loading">Loading approvals…</ResultState>}
    {result?.error && <ClubLoadError message={result.error} retry={action.refresh} />}
    {result?.data && <>
      {!result.data.length && <ResultState kind="empty">No pending approvals on this page.</ResultState>}
      <div className="clubs-list">{result.data.slice(0, 20).map(request => <ManagementRecord key={request.id}
        title={request.recipient_name ?? 'Student'} heading="h4" meta={<ClubDateTime value={request.created_at} />}
        actions={<div className="clubs-actions">
          <ActionButton variant="primary" disabled={action.busy} onClick={() => {
            const send = () => action.run(() => decideJoinApproval(clubId, request.id, true), 'Invitation sent.')
            if (fee > 0 && !showClubPaymentProofs) void confirmation.confirm({
              title: 'Approve and send an invitation?',
              description: `Verify the RM ${Number(fee).toFixed(2)} membership payment outside CampusLink before sending.`,
              confirmLabel: 'Payment verified and send',
            }, send)
            else void send()
          }}>Approve and invite</ActionButton>
          <ActionButton disabled={action.busy} onClick={() => void confirmation.confirm({
            title: 'Decline membership request?',
            description: `No invitation will be issued to ${request.recipient_name ?? 'this student'}.`,
            confirmLabel: 'Decline request',
          }, () => action.run(() => decideJoinApproval(clubId, request.id, false), 'Request declined.'))}>Decline</ActionButton>
        </div>} />)}</div>
      <CompactPages page={page} more={result.data.length > 20} busy={action.busy} change={setPage} />
    </>}
  </section>
}

export function JoinedClubs({ userId }: { userId: string }) {
  const [history, setHistory] = useState(false)
  const [page, setPage] = useState(0)
  const action = useMembershipAction()
  const { refresh } = action
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  const load = useCallback((signal: AbortSignal) => getMyTerms(page, history, signal), [page, history])
  const result = useAsyncLoad(load, 'Could not load your memberships.', action.revision)
  const membershipPage = result?.data
  return (
    <section className="clubs-management student-joined-clubs" aria-label="Joined clubs">
      <h3>Clubs you’ve joined</h3>
      <div className="clubs-actions">
        <button type="button" className="clubs-secondary" disabled={action.busy} aria-pressed={!history} onClick={() => { setPage(0); setHistory(false) }}>Current memberships</button>
        <button type="button" className="clubs-secondary" disabled={action.busy} aria-pressed={history} onClick={() => { setPage(0); setHistory(true) }}>Membership history</button>
      </div>
      <Feedback {...action.feedback} />
      {!result && <ResultState kind="loading">Loading memberships…</ResultState>}
      {result?.error && <ClubLoadError message={result.error} retry={action.refresh} />}
      {membershipPage && <>
        {!membershipPage.terms.length && <ResultState kind="empty">{history ? 'No membership history on this page.' : 'No current memberships on this page.'}</ResultState>}
        {membershipPage.terms.length > 0 && <div className="clubs-list student-membership-list">
          {membershipPage.terms.slice(0, clubsPageSize).map((term) => {
            const now = membershipPage.asOf
            const ended = Boolean(term.ended_at && Date.parse(term.ended_at) <= now)
            const expired = Boolean(term.expires_at && Date.parse(term.expires_at) <= now)
            const scheduled = Date.parse(term.started_at) > now
            const current = !ended && !expired && !scheduled
            const club = term.clubs
            const name = club?.name ?? 'Club unavailable'
            const label = ended ? `Ended (${term.end_reason ?? 'closed'})` : expired ? 'Expired' :
              scheduled ? 'Scheduled' : club?.status === 'active' ? 'Current member' : 'Membership on hold'
            return (
              <article key={term.id} className="section-card clubs-card">
                <div className="student-club-identity-row">
                  <VisualAvatar name={club?.name} />
                  <div><h4>{club ? <Link to={`/clubs/${club.id}`}>{name}</Link> : name}</h4>
                    <StudentClubStatus status={ended ? 'ended' : expired ? 'expired' : scheduled ? 'scheduled' : club?.status === 'active' ? 'current' : 'hold'} label={label} />
                  </div>
                </div>
                <p>{scheduled ? 'Starts' : 'Started'} <ClubDateTime value={term.started_at} /></p>
                {ended && term.ended_at ? <p>Ended <ClubDateTime value={term.ended_at} /></p> :
                  term.expires_at && <p>Expires <ClubDateTime value={term.expires_at} /></p>}
                {current && (club?.leader_id === userId ? <p>Transfer leadership before leaving this club.</p> : (
                  <div className="clubs-actions">
                    <button type="button" className="clubs-secondary" disabled={action.busy} onClick={() => {
                      if (!window.confirm(club ? `Leave “${name}”?` : 'Leave this unavailable club?')) return
                      void action.run(async () => {
                        await membershipAction('leave_club', term.club_id)
                        if (!history && page > 0 && membershipPage.terms.length === 1) setPage(page - 1)
                      }, 'You left the club.')
                    }}>Leave Club</button>
                  </div>
                ))}
              </article>
            )
          })}
        </div>}
        <ClubPageControls page={page} count={membershipPage.terms.length} disabled={action.busy} onPage={setPage} />
      </>}
    </section>
  )
}
