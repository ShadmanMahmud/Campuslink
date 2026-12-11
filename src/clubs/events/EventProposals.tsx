import './event-management.css'
import usePlanningDraftGuard, { discardPlanningDraft } from './usePlanningDraftGuard'
import { ArrowLeft, ListFilter, Plus, RefreshCw } from 'lucide-react'
import { IconButton, CompactPages, CompactSearch, CompactToolbar } from '../../ui/CompactControls'
import { ContextMenu } from '../../ui/ContextMenu'
import { ActionButton, ResultState, StatusBadge } from '../../ui/InteractionControls'
import { useConfirmation } from '../../ui/useConfirmation'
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
const filters = { '': 'All', pending_concept: 'Pending', arrangements: 'Accepted', rejected: 'Rejected', cancelled: 'Cancelled', published: 'Published' } as const
const tones = { pending_concept: 'warning', arrangements: 'success', rejected: 'error', cancelled: 'error', published: 'success' } as const
const historyLabels: Record<string,string> = { concept_created: 'Proposal submitted', concept_edited: 'Proposal edited', concept_accepted: 'Proposal accepted', concept_rejected: 'Proposal rejected', concept_cancelled: 'Proposal cancelled' }
const explanation = 'Accepting opens Event arrangements. Publication, venue booking and student registration remain separate.'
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
  const [search, setSearch] = useState('')
  const location = useLocation()
  const [status, setStatus] = useState<PlanStatus | ''>(() => new URLSearchParams(location.search).get('status') === 'arrangements' ? 'arrangements' : 'pending_concept')
  const [historyPage, setHistoryPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [conceptDraft, setConceptDraft] = useState<ConceptInput | null>(null)
  const [editing, setEditing] = useState<EventProposal | null>(null)
  const confirmation = useConfirmation()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [blocked, setBlocked] = useState(false)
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
  // Clear retained private drafts after an authoritative read failure.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error) { setEditing(null); setConceptDraft(null) } }, [read?.error])
  const draftDirty = !!conceptDraft && JSON.stringify(conceptDraft) !== JSON.stringify(editing ? conceptOf(editing) : emptyConcept)
  usePlanningDraftGuard(draftDirty && !read?.error, busy)
  const refresh = (force = false, preserveDraft = false) => {
    const dirty = conceptDraft && JSON.stringify(conceptDraft) !== JSON.stringify(editing ? conceptOf(editing) : emptyConcept)
    if (!force && dirty && !discardPlanningDraft()) return
    if (!preserveDraft) setConceptDraft(null)
    setEditing(null); setRevision(v => v + 1)
  }
  async function mutate(work: () => Promise<unknown>, message: string, creating = false) {
    if (lock.current || blocked) return false
    lock.current = true; setBusy(true); setNotice(''); setFailure('')
    try {
      const result = await work()
      if (!mounted.current) return false
      setNotice(message); refresh(true)
      if (creating) navigate(`${base(clubId)}/${String(result)}`, { replace: true })
      return true
    } catch (error) {
      if (!mounted.current) return false
      setFailure(eventError(error)); setBlocked(true); refresh(true, true)
      return false
    } finally { lock.current = false; if (mounted.current) setBusy(false) }
  }
  function decide(expected: EventProposal, action: 'accept' | 'reject' | 'cancel') {
    const title = action === 'accept' ? 'Accept Proposal' : action === 'reject' ? 'Reject Proposal' : 'Cancel Proposal'
    if (draftDirty && !discardPlanningDraft()) return
    setEditing(null); setConceptDraft(null)
    void confirmation.confirm({
      title, description: action === 'accept' ? explanation : action === 'reject' ? 'This proposal will close with the decision recorded in its history.' : 'This pending proposal will close and remain in history.',
      confirmLabel: title, destructive: action !== 'accept',
      ...(action === 'accept' ? { optionalReason: 'Reason (optional)' } : { requiredReason: 'Reason' }),
    }, reason => mutate(async () => {
      const row = await fresh(expected)
      if (action === 'cancel' ? !row.can_cancel : !row.can_review) throw { code: '42501' }
      return action === 'cancel' ? cancelProposal(row.proposal_id, expected.version, reason ?? '') : reviewProposal(row.proposal_id, expected.version, action, reason || null)
    }, action === 'accept' ? 'Proposal accepted.' : action === 'reject' ? 'Proposal rejected.' : 'Proposal cancelled.'))
  }
  const current = routePlan && routePlan !== 'new' ? read?.data?.rows[0] : undefined
  async function fresh(expected: EventProposal) {
    const rows = await getProposal(expected.proposal_id)
    if (!mounted.current) throw { code: '42501' }
    const row = rows[0]
    if (!row || row.club_id !== clubId || row.version !== expected.version) throw { code: 'PT409' }
    return row
  }
  const isLeader = read?.data?.access.club.leader_id === userId
  const query = search.trim().toLocaleLowerCase()
  const rows = read?.data?.rows.slice(0, eventPageSize).filter(row =>
    !query || [row.title, row.proposer_name].some(value => value?.toLocaleLowerCase().includes(query)))
  const heading = !routePlan ? 'Event Proposals' : routePlan === 'new' ? 'Propose an Event' : current?.title ?? 'Event Proposal'
  const refreshButton = <IconButton label="Refresh proposals" disabled={busy} onClick={() => refresh()}><RefreshCw size={18} aria-hidden="true" /></IconButton>
  return <section className="event-student-page proposal-page event-planning-page event-management-workspace">
    <header className="proposal-page-header">
      <Link className="event-back-link" to={routePlan ? base(clubId) : `/clubs/${clubId}`}><ArrowLeft size={16} aria-hidden="true" />{routePlan ? 'Proposals' : 'Back to Club'}</Link>
      <div className="clubs-card-heading"><h2>{heading}</h2>{routePlan && refreshButton}</div>
      {current && <div className="proposal-identity">
        <StatusBadge state={current.status} tone={tones[current.status]}>{proposalStatus(current.status)}</StatusBadge>
        <span>{current.proposer_name || 'Name unavailable'} · {malaysiaDate(current.created_at)}</span>
      </div>}
    </header>
    {notice && <p role="status">{notice}</p>}{failure && <ResultState kind="error">{failure}</ResultState>}
    {blocked && <div className="planning-toolbar">{routePlan === 'new' ? <Link to={base(clubId)}>Check proposals before submitting again.</Link> :
      <ActionButton disabled={busy || !read?.data} onClick={() => { setBlocked(false); setFailure('') }}>Use refreshed record</ActionButton>}</div>}
    {blocked && read?.data && conceptDraft && <details className="planning-recovery"><summary>Unsaved text from the failed request</summary><h3>{conceptDraft.title}</h3><p className="proposal-body">{conceptDraft.description}</p></details>}
    {!read && <ResultState kind="loading">Loading proposals…</ResultState>}{read?.error && <ResultState kind="error" retry={() => refresh()}>{read.error}</ResultState>}
    {read?.data && <>
      {!read.data.access.club.leader_id && <p role="status">Leadership is vacant. New proposals and decisions are paused. Eligible Officers can still edit or cancel pending proposals.</p>}
      {routePlan === 'new' && read.data.access.canSubmit && !blocked && <ProposalForm guard={false} draft={conceptDraft ?? undefined}
        onInputChange={setConceptDraft} initial={emptyConcept} busy={busy} submitLabel="Submit Proposal" cancel={() => navigate(base(clubId))}
        save={input => void confirmation.confirm({ title: 'Submit Proposal', description: 'Send this proposal to the Club Leader for review.', confirmLabel: 'Submit Proposal' },
          () => mutate(async () => {
            const access = await proposalAccess(clubId, userId, new AbortController().signal)
            if (!mounted.current || !access.canSubmit) throw { code: '42501' }
            return submitProposal(clubId, input)
          }, 'Proposal submitted.', true))} />}
      {routePlan === 'new' && !read.data.access.canSubmit && <p>New proposals require an eligible Officer and a current Leader.</p>}
      {!routePlan && <>
        <CompactToolbar aria-label="Proposal directory controls">
          <CompactSearch label="Search proposals on this page" value={search} change={setSearch} />
          <ContextMenu label={`Proposal status: ${filters[status]}`} triggerIcon={<ListFilter size={18} aria-hidden="true" />} actions={
            (Object.entries(filters) as [PlanStatus | '', string][]).map(([value,label]) => ({
              label, checked: value === status, run: () => { setStatus(value); setPage(0); setNotice('') },
            }))} />
          {refreshButton}
          {read.data.access.canSubmit && <Link className="cl-icon-button activity-icon-button" to={`${base(clubId)}/new`} aria-label="New Event Proposal" title="New Event Proposal"><Plus size={18} aria-hidden="true" /></Link>}
        </CompactToolbar>
        {!rows?.length && <ResultState kind="empty">{query ? 'No proposals match on this page.' : 'No proposals match this status.'}</ResultState>}
        <div className="management-record-list">{rows?.map(row => <ManagementRecord key={row.proposal_id} title={row.title} to={`${base(clubId)}/${row.proposal_id}`}
          meta={`${row.proposer_name || 'Name unavailable'} · ${malaysiaDate(row.created_at)}`}
          status={<StatusBadge state={row.status} tone={tones[row.status]}>{filters[row.status]}</StatusBadge>} />)}</div>
        <CompactPages label="Proposal pages" page={page} more={read.data.rows.length > eventPageSize} busy={busy} change={setPage} />
      </>}
      {current && <>
        {editing ? <ProposalForm draft={conceptDraft ?? undefined} onInputChange={setConceptDraft} key={editing.version} initial={conceptOf(editing)} busy={busy}
          cancel={() => { setEditing(null); setConceptDraft(null) }}
          save={input => void mutate(async () => {
            const row = await fresh(editing)
            if (!row.can_edit) throw { code: '42501' }
            return editProposal(row.proposal_id, editing.version, input)
          }, 'Proposal saved.')} /> : <article className="clubs-card proposal-overview">
          <p className="proposal-body">{current.description}</p>
          <dl className="planning-summary">
            <div><dt>Audience</dt><dd>{current.audience === 'club' ? 'Club members' : current.audience === 'officers' ? 'Officers and Club Leader' : 'Verified Taylor’s students'}</dd></div>
            <div><dt>Location</dt><dd>{current.campus_kind === 'on_campus' ? 'On-campus' : 'Off-campus'}</dd></div>
            <div><dt>Registration</dt><dd>{current.registration_mode === 'open' ? 'Open registration' : 'Invitation-only'}</dd></div>
            <div><dt>Admission fee</dt><dd>{current.fee_myr ? `RM ${current.fee_myr.toFixed(2)}` : 'Free'}</dd></div>
          </dl>
          {current.rejection_reason && <p className="proposal-body"><strong>Rejection reason</strong><br />{current.rejection_reason}</p>}
          <CompactToolbar aria-label="Proposal actions">
            {current.status === 'arrangements' && isLeader && <Link className="cl-button" data-variant="primary" to={`/clubs/${clubId}/event-plans/${current.proposal_id}/arrangements`}>Open Arrangements</Link>}
            {current.can_review && isLeader && <>
              <ActionButton variant="primary" disabled={busy || blocked} onClick={() => decide(current,'accept')}>Accept Proposal</ActionButton>
              <ActionButton disabled={busy || blocked} onClick={() => decide(current,'reject')}>Reject Proposal</ActionButton>
            </>}
            <ContextMenu label="Proposal actions" actions={[
              ...(current.can_edit ? [{ label: 'Edit Proposal', disabled: busy || blocked, run: () => { setConceptDraft(conceptOf(current)); setEditing(current); setNotice('') } }] : []),
              ...(current.can_cancel ? [{ label: 'Cancel Proposal', destructive: true, disabled: busy || blocked, run: () => decide(current,'cancel') }] : []),
            ]} />
          </CompactToolbar>
        </article>}
        <section className="proposal-history">
          <h3>Proposal history</h3>
          {!read.data.history.length && <p>No history entries.</p>}
          <div className="management-record-list">{read.data.history.slice(0, eventPageSize).map((entry, index) => <ManagementRecord
            key={`${entry.recorded_at}:${index}`} title={historyLabels[entry.action] ?? 'Proposal updated'} heading="h4"
            meta={`${entry.actor_name || 'Name unavailable'} · ${malaysiaDate(entry.recorded_at)}`}>
            <p>{entry.previous_version ? `Version ${entry.previous_version} → ${entry.resulting_version}` : `Version ${entry.resulting_version ?? 'unavailable'}`}</p>
            {entry.reason && <p className="proposal-body">{entry.reason}</p>}
          </ManagementRecord>)}</div>
          <CompactPages label="Proposal history pages" page={historyPage} more={read.data.history.length > eventPageSize} busy={busy} change={setHistoryPage} />
        </section>
      </>}
    </>}
    {confirmation.dialog}
  </section>
}

function conceptOf(row: EventProposal): ConceptInput { return { title: row.title, description: row.description, audience: row.audience, campusKind: row.campus_kind, registrationMode: row.registration_mode, feeMyr: row.fee_myr } }
