import './event-management.css'
import usePlanningDraftGuard, { discardPlanningDraft } from './usePlanningDraftGuard'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { IconButton, CompactPages } from '../../ui/CompactControls'
import { ManagementRecord } from '../../ui/ManagementRecord'
import './event-planning.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { getClub } from '../clubsApi'
import useClubRefresh from '../useClubRefresh'
import useEventRead from './useEventRead'
import { cancelProposal, editProposal, getProposal, getProposalHistory, getProposals, reviewProposal, submitProposal } from './eventProposalsApi'
import { planId, type ConceptInput, type EventProposal, type PlanStatus } from './eventTypes'
import { eventError } from './eventErrors'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import ProposalForm from './ProposalForm'
import { emptyConcept } from './proposalValidation'

const proposalStatus = (status: PlanStatus) => ({ pending_concept: 'Pending', arrangements: 'Accepted — awaiting Leader arrangements', rejected: 'Rejected', cancelled: 'Cancelled', published: 'Published' })[status]
const explanation = 'Accepting advances this concept to Leader arrangements. It does not publish an Event, reserve a university venue or create student registrations.'
const base = (club: string) => `/clubs/${club}/event-proposals`

// A successful proposal read is the exact server-side role gate, independent of
// officer membership-management permissions. The mutation always rechecks it.
async function proposalAccess(clubId: string, userId: string, signal: AbortSignal) {
  await getProposals(clubId, 'pending_concept', { limit: 1, offset: 0 }, signal)
  const club = await getClub(clubId, signal)
  if (!club || club.status !== 'active') throw { code: '42501' }
  return { club, canSubmit: !!club.leader_id && club.leader_id !== userId }
}

export default function EventProposals({ userId }: { userId: string }) {
  const { clubId = '', planId: paramPlan } = useParams()
  const location = useLocation()
  const routePlan = location.pathname.endsWith('/event-proposals/new') ? 'new' : paramPlan
  return <ProposalView key={`${userId}:${clubId}:${routePlan ?? 'list'}:${location.search}`} userId={userId} clubId={clubId} routePlan={routePlan} />
}

function ProposalView({ userId, clubId, routePlan }: { userId: string; clubId: string; routePlan?: string }) {
  const navigate = useNavigate()
  const focus = useClubRefresh()
  const [page, setPage] = useState(0)
  const location = useLocation()
  const [status, setStatus] = useState<PlanStatus | ''>(() => new URLSearchParams(location.search).get('status') === 'arrangements' ? 'arrangements' : 'pending_concept')
  const [historyPage, setHistoryPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [conceptDraft, setConceptDraft] = useState<ConceptInput | null>(null)
  const [editing, setEditing] = useState<EventProposal | null>(null)
  const [decision, setDecision] = useState<'accept' | 'reject' | 'cancel' | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [blocked, setBlocked] = useState(false)
  const decisionBase = useRef<EventProposal | null>(null)
  const lock = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const load = useCallback(async (signal: AbortSignal) => {
    const access = await proposalAccess(clubId, userId, signal)
    if (!routePlan) return { access, rows: await getProposals(clubId, status || null, eventPage(page), signal), history: [] }
    if (routePlan === 'new') return { access, rows: [], history: [] }
    const id = planId(routePlan)
    const rows = await getProposal(id, signal)
    if (rows.length !== 1 || rows[0].club_id !== clubId || rows[0].proposal_id !== id) throw { code: '42501' }
    const history = await getProposalHistory(id, eventPage(historyPage), signal)
    return { access, rows, history }
  }, [clubId, userId, routePlan, status, page, historyPage])
  const read = useEventRead(userId, load, revision + focus.revision)
  // Remove private drafts immediately after a confirmed read/authorization failure.
  // Clear retained private drafts after an authoritative read failure.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error) { setEditing(null); setConceptDraft(null); setDecision(null); setReason('') } }, [read?.error])
  const draftDirty = !!conceptDraft && JSON.stringify(conceptDraft) !== JSON.stringify(editing ? conceptOf(editing) : emptyConcept)
  usePlanningDraftGuard(draftDirty && !read?.error, busy)
  const refresh = (force = false, preserveDraft = false) => {
    const dirty = conceptDraft && JSON.stringify(conceptDraft) !== JSON.stringify(editing ? conceptOf(editing) : emptyConcept)
    if (!force && dirty && !discardPlanningDraft()) return
    if (!preserveDraft) setConceptDraft(null)
    setEditing(null); setDecision(null); setReason(''); setRevision(v => v + 1)
  }
  async function mutate(work: () => Promise<unknown>, message: string, creating = false) {
    if (lock.current || blocked) return
    lock.current = true; setBusy(true); setNotice(''); setFailure('')
    try {
      const result = await work()
      if (!mounted.current) return
      setNotice(message); refresh(true)
      if (creating) navigate(`${base(clubId)}/${String(result)}`, { replace: true })
    } catch (error) {
      if (!mounted.current) return
      setFailure(eventError(error)); setBlocked(true); refresh(true, true)
    } finally { lock.current = false; if (mounted.current) setBusy(false) }
  }
  const current = read?.data?.rows[0]
  async function fresh(expected: EventProposal) {
    const rows = await getProposal(expected.proposal_id)
    if (!mounted.current) throw { code: '42501' }
    const row = rows[0]
    if (!row || row.club_id !== clubId || row.version !== expected.version) throw { code: 'PT409' }
    return row
  }
  const heading = !routePlan ? 'Event Proposals' : routePlan === 'new' ? 'Propose an Event' : 'Event Proposal'
  return <section className="event-student-page proposal-page event-planning-page event-management-workspace"><header className="proposal-page-header">
      <Link className="event-back-link" to={`/clubs/${clubId}`}><ArrowLeft size={16} aria-hidden="true" /> Back to Club</Link>
      <div className="clubs-card-heading"><h2>{heading}</h2>
        <IconButton label="Refresh Proposals" disabled={busy} onClick={() => refresh()}><RefreshCw size={18} aria-hidden="true" /></IconButton>
      </div>
    </header>
    {notice && <p role="status">{notice}</p>}{failure && <p role="alert">{failure} No automatic retry was made.</p>}
    {blocked && <p>{routePlan === 'new' ? <>Submission may have completed. <Link to={base(clubId)}>Inspect your proposals before starting another submission.</Link></> : <>Review the refreshed record before retrying. <button disabled={busy || !read?.data} onClick={() => { setBlocked(false); setFailure('') }}>I have checked the current status</button></>}</p>}
    {blocked && read?.data && conceptDraft && <details className="planning-recovery"><summary>Local concept from the failed request</summary><h3>{conceptDraft.title}</h3><p className="proposal-body">{conceptDraft.description}</p><p>Check the authoritative status before retrying. This local copy is not proof of a saved submission.</p></details>}
    {!read && <p role="status">Loading proposals…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {read?.data && <>
      {!read.data.access.club.leader_id && <p role="status">Leadership is vacant. Eligible Officers may edit or cancel their existing pending proposals; submissions and reviews are paused.</p>}
      {routePlan === 'new' ? read.data.access.canSubmit && !blocked ? <ProposalForm guard={false} draft={conceptDraft ?? undefined} onInputChange={setConceptDraft} initial={emptyConcept} busy={busy} cancel={() => navigate(base(clubId))} save={input => {
        if (!window.confirm('Submit this concept for Leader review? This does not publish an Event or reserve a venue.')) return
        void mutate(async () => { const access = await proposalAccess(clubId, userId, new AbortController().signal); if (!mounted.current || !access.canSubmit) throw { code: '42501' }; return submitProposal(clubId, input) }, 'Proposal submitted.', true)
      }} /> : <p>New proposals require an eligible Officer and an active club with a current Leader.</p> : !routePlan ? <>
        <div className="clubs-actions proposal-toolbar">{read.data.access.club.leader_id === userId && <Link to={`/clubs/${clubId}/my-events`}>My Club Events</Link>}{read.data.access.canSubmit && <Link to={`${base(clubId)}/new`}>New Event Proposal</Link>}<label>Status<select value={status} onChange={e => { setStatus(e.target.value as PlanStatus | ''); setPage(0); setNotice('') }}><option value="">All statuses</option>{(['pending_concept', 'arrangements', 'rejected', 'cancelled', 'published'] as PlanStatus[]).map(s => <option key={s} value={s}>{proposalStatus(s)}</option>)}</select></label></div>
        {!read.data.rows.length && <p>No proposals match this view.</p>}
        {read.data.rows.slice(0, eventPageSize).map(row => <ManagementRecord key={row.proposal_id} title={row.title} to={`${base(clubId)}/${row.proposal_id}`}
          meta={`${row.proposer_name || 'Name unavailable'} · ${malaysiaDate(row.created_at)}`}
          status={<span className="proposal-status" data-status={row.status}>{proposalStatus(row.status)}</span>}>
          <p>{row.description.slice(0, 220)}{row.description.length > 220 ? '…' : ''}</p>{row.status === 'arrangements' && read.data?.access.club.leader_id === userId && <Link to={`/clubs/${clubId}/event-plans/${row.proposal_id}/arrangements`}>Open Leader Arrangements</Link>}{!row.can_review && !row.can_edit && !row.can_cancel && <small>Read only</small>}</ManagementRecord>)}
        <CompactPages label="Event page navigation" page={page} more={read.data.rows.length > eventPageSize} busy={busy} change={setPage} />
      </> : current && <>
        <article className="clubs-card"><h3>{current.title}</h3><p className="proposal-body">{current.description}</p><p>{proposalStatus(current.status)}</p><p>Submitted by {current.proposer_name || 'Name unavailable'} · {malaysiaDate(current.created_at)}</p><p>Updated {malaysiaDate(current.updated_at)} · Version {current.version}</p><p>Audience: {current.audience} · {current.campus_kind === 'on_campus' ? 'On-campus' : 'Off-campus'} · {current.registration_mode === 'open' ? 'Open registration' : 'Invitation-only'} · RM {current.fee_myr.toFixed(2)}</p>{current.decided_at && <p>Decision by {current.deciding_leader_name || 'Name unavailable'} · {malaysiaDate(current.decided_at)}</p>}{current.rejection_reason && <p>Rejection reason: {current.rejection_reason}</p>}{current.status === 'arrangements' && <><p>{explanation}</p>{read.data.access.club.leader_id === userId && <Link to={`/clubs/${clubId}/event-plans/${current.proposal_id}/arrangements`}>Open Leader Arrangements</Link>}</>}
          <div className="clubs-actions">{current.can_edit && <button disabled={busy || blocked} onClick={() => { setConceptDraft(conceptOf(current)); setEditing(current); setDecision(null); setNotice('') }}>Edit Proposal</button>}{current.can_cancel && <button disabled={busy || blocked} onClick={() => { decisionBase.current = current; setDecision('cancel'); setEditing(null); setReason(''); setNotice('') }}>Cancel Proposal</button>}{current.can_review && read.data.access.club.leader_id === userId && <><button disabled={busy || blocked} onClick={() => { decisionBase.current = current; setDecision('accept'); setEditing(null); setReason(''); setNotice('') }}>Accept Proposal</button><button disabled={busy || blocked} onClick={() => { decisionBase.current = current; setDecision('reject'); setEditing(null); setReason(''); setNotice('') }}>Reject Proposal</button></>}</div>
        </article>
        {editing && <ProposalForm draft={conceptDraft ?? undefined} onInputChange={setConceptDraft} key={editing.version} initial={conceptOf(editing)} busy={busy} cancel={() => { setEditing(null); setConceptDraft(null) }} save={input => void mutate(async () => { const row = await fresh(editing); if (!row.can_edit) throw { code: '42501' }; return editProposal(row.proposal_id, editing.version, input) }, 'Proposal saved.')} />}
        {decision && <form className="auth-form" onSubmit={e => { e.preventDefault(); const action = decision; const expected = decisionBase.current; if (!expected) return; if (!window.confirm(action === 'accept' ? explanation : `Confirm ${action === 'reject' ? 'rejection' : 'cancellation'} of this proposal?`)) return; void mutate(async () => { const row = await fresh(expected); if (action === 'cancel' ? !row.can_cancel : !row.can_review) throw { code: '42501' }; return action === 'cancel' ? cancelProposal(row.proposal_id, expected.version, reason.trim()) : reviewProposal(row.proposal_id, expected.version, action, reason.trim() || null) }, action === 'accept' ? explanation : 'Proposal status updated.') }}><h3>{decision === 'accept' ? 'Accept proposal' : decision === 'reject' ? 'Reject proposal' : 'Cancel proposal'}</h3>{decision === 'accept' && <p>{explanation}</p>}<label>Reason {decision === 'accept' ? '(optional)' : '(required)'}<textarea maxLength={2000} required={decision !== 'accept'} value={reason} onChange={e => setReason(e.target.value)} /></label><div className="clubs-actions"><button disabled={busy || blocked || (decision !== 'accept' && !reason.trim())}>Confirm {decision}</button><button type="button" disabled={busy} onClick={() => { setDecision(null); setReason('') }}>Close</button></div></form>}
        <section><h3>Decision and Proposal History</h3>{!read.data.history.length && <p>No history entries.</p>}{read.data.history.slice(0, eventPageSize).map((entry, index) => <article className="clubs-card" key={`${entry.recorded_at}:${index}`}><p>{entry.action} · {entry.actor_name || 'Name unavailable'} · {malaysiaDate(entry.recorded_at)}</p>{entry.reason && <p>{entry.reason}</p>}<p>Version {entry.previous_version ?? '—'} → {entry.resulting_version ?? '—'}</p></article>)}<CompactPages label="Event page navigation" page={historyPage} more={read.data.history.length > eventPageSize} busy={busy} change={setHistoryPage} /></section>
      </>}
    </>}
  </section>
}

function conceptOf(row: EventProposal): ConceptInput { return { title: row.title, description: row.description, audience: row.audience, campusKind: row.campus_kind, registrationMode: row.registration_mode, feeMyr: row.fee_myr } }
