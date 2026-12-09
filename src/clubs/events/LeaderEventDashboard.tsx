import CancellationRequestTiming from './CancellationRequestTiming'
import {RefreshCw, Plus} from 'lucide-react'
import {CompactSearch, CompactPages, IconButton, CompactToolbar} from '../../ui/CompactControls'
import './event-management.css'
import {getReviewDisplay} from './eventReviewDisplayApi'
import { getCancellationRequests } from './eventCancellationRequestsApi'
import {ReviewComparison} from './eventReviewDisplay'
import { useCallback, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { dashboardPath, dashboardTabs, getLeaderEventDashboard, type DashboardEvent, type DashboardTab } from './eventDashboardApi'
import useEventRead from './useEventRead'
import { useStudentEventRefresh } from './useStudentEvents'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'

const labels: Record<DashboardTab, string> = { drafts: 'Drafts', pending_approval: 'Pending Approval', published: 'Published', needs_attention: 'Needs Attention', history: 'History' }
const feedback: Record<string, string> = { submitted: 'Submitted for university approval. The Event is not yet published.', published: 'Event published.' }
const editorPath = (club: string, plan: string) => `/clubs/${club}/event-plans/${plan}/arrangements`
function status(row: DashboardEvent) {
  if (row.reclamation_stage === 'awaiting_resumption') return 'Frozen · Awaiting Resumption'
  if (row.reclamation_stage === 'awaiting_approval') return 'Frozen · Awaiting Replacement Approval'
  if (row.venue_reclaimed && row.effective_status === 'frozen') return 'Frozen · Venue Reassignment Required'
  if (row.category === 'drafts') return row.origin === 'officer' ? 'Accepted proposal — ready for arrangements' : 'Draft';
  if (row.category === 'pending_approval') return 'Awaiting University Approval'
  if (row.category === 'needs_attention' && row.event_id) return row.effective_status==='frozen'?'Frozen':row.effective_status==='started'?'In progress':'Published'
  if (row.category === 'needs_attention') return (row.event_id ? row.revision_decision : row.initial_decision) === 'changes_requested' ? 'Changes Requested' : (row.event_id ? row.revision_decision : row.initial_decision) === 'rejected' ? 'Submission Rejected' : 'Submission needs updating'
  return row.effective_status === 'frozen' ? 'Frozen' : row.effective_status === 'started' ? 'In progress' : row.effective_status === 'completed' ? 'Completed' : row.effective_status === 'cancelled' || row.plan_status === 'cancelled' ? 'Cancelled' : row.plan_status === 'rejected' ? 'Proposal Rejected' : 'Published'
}
export default function LeaderEventDashboard({ userId }: { userId: string }) {
  const { clubId = '' } = useParams()
  return <Dashboard key={`${userId}:${clubId}`} userId={userId} club={clubId} />
}
function Dashboard({ userId, club }: { userId: string; club: string }) {
  const [params] = useSearchParams()
  const requested = params.get('tab')
  const tab: DashboardTab = dashboardTabs.find(tab => tab === requested) ?? 'drafts'
  const [search, setSearch] = useState(''), [page, setPage] = useState(0)
  const location = useLocation(), focus = useStudentEventRefresh(userId)
  const cancellationLoad = useCallback((signal: AbortSignal) => getCancellationRequests(null, club, true, { limit: 1, offset: 0 }, signal), [club])
  const cancellationRead = useEventRead(userId, cancellationLoad, focus.revision)
  const cancellationPending = !!cancellationRead?.data?.length
  const load = useCallback(async(signal: AbortSignal) => {const rows=await getLeaderEventDashboard(club,tab,search,eventPage(page),signal);const details=tab==='needs_attention'?await getReviewDisplay(rows.map(r=>r.cancellation_request_pending?r.effective_revision_id:r.event_id?r.requested_revision_id:r.submitted_revision_id).filter((id):id is NonNullable<typeof id>=>!!id),signal):[];return rows.map(row=>{const approval=details?.find(d=>d.revision.id===row.effective_revision_id&&d.revision.plan_id===row.plan_id);return {...row,detail:row.cancellation_request_pending?undefined:details?.find(d=>d.revision.id===(row.event_id?row.requested_revision_id:row.submitted_revision_id)),cancellationApprovedAt:approval?.review?.decision==='approved'?approval.review.reviewed_at:null}})}, [club, tab, search, page])
  const read = useEventRead(userId, load, focus.revision, 275)
  const rows = read?.data?.slice(0, eventPageSize)
  const message = location.state && typeof location.state === 'object' && 'eventFeedback' in location.state ? feedback[String(location.state.eventFeedback)] : undefined
  return <section className="event-student-page leader-event-dashboard event-management-workspace"><Link to={`/clubs/${club}/about`}>About &amp; Management</Link>
    <header><h2>My Club Events</h2></header>
    {message && read?.data && <p role="status">{message}</p>}
    <nav className="clubs-nav event-dashboard-tabs" aria-label="My Club Events categories">{dashboardTabs.map(item => <Link key={item} to={dashboardPath(club, item)} aria-current={tab === item ? 'page' : undefined} onClick={() => setPage(0)}>{labels[item]}{item === 'needs_attention' && cancellationPending && <span aria-label="Cancellation request requires attention"> •</span>}</Link>)}</nav>
    <CompactToolbar aria-label="Event dashboard controls"><CompactSearch label="Search Event titles" value={search} change={value=>{setSearch(value);setPage(0)}} /><IconButton label="Refresh" onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton>{read?.data && <Link className="clubs-secondary" to={`/clubs/${club}/event-plans/new`}><Plus size={16} aria-hidden="true" /> Create Event Plan</Link>}</CompactToolbar>
    {!read && <p role="status">Loading {labels[tab].toLowerCase()}…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {cancellationRead?.error && <p role="status">Cancellation request indicators are unavailable. {cancellationRead.error}</p>}
    {rows && <>{!rows.length && <p>{search ? 'No Events match your search in this category.' : `No Events in ${labels[tab].toLowerCase()} yet.`}</p>}
      <div className="clubs-list">{rows.map(row => <article className="clubs-card section-card" key={row.plan_id}>
        <div className="clubs-card-heading"><h3>{row.title}</h3>{!row.detail&&<span className="clubs-status">{status(row)}</span>}</div>{row.event_id && ['active','started'].includes(row.effective_status??'') && <p className="event-timing-label">{row.effective_status === 'active' ? 'Upcoming' : row.effective_status === 'started' ? 'Ongoing' : row.effective_status === 'completed' ? 'Completed' : row.effective_status === 'frozen' ? 'Frozen' : 'Cancelled'}</p>}{row.category === 'needs_attention' && !row.cancellation_request_pending && <strong className="event-action-required">Action Required</strong>}
        {(!row.detail || row.reclamation_stage)&&<><p>{row.starts_at ? malaysiaDate(row.starts_at) : 'Details incomplete'}{row.ends_at && ` – ${malaysiaDate(row.ends_at)}`}</p>{row.location && !row.venue_reclaimed && <p>{row.location}</p>}</>}
        {(row.venue_reclaimed || row.reclamation_stage) && row.reclamation && <aside className="event-administrative-notice">
          <strong>{row.reclamation_stage === 'awaiting_resumption' ? 'Replacement arrangements approved. Awaiting university administrator resumption.' : row.reclamation_stage === 'awaiting_approval' ? 'Replacement submitted for university approval' : 'Venue Reassignment Required'}</strong>
          <p>Released venue: {row.reclamation.venue_name}</p>
          {row.reclamation.freeze_reason && <p>Freeze reason: {row.reclamation.freeze_reason}</p>}
          <p>Reclamation reason: {row.reclamation.reason}</p>
          <p>Cancellation deadline: {malaysiaDate(row.reclamation.freeze_deadline)}</p>
        </aside>}
        {tab==='published' && (row.cancellation_request_pending || row.revision_attention_current) && <Link className="event-attention-indicator" to={dashboardPath(club,'needs_attention')}>Needs Attention</Link>}
        {row.category === 'pending_approval' && <p>Submitted {row.submitted_at ? malaysiaDate(row.submitted_at) : 'for review'}. This Event is not published.</p>}
        {row.revision_state === 'pending_approval' && row.pending_revision && <aside className="event-pending-changes"><strong>Changes Pending Approval</strong><p>{row.venue_reclaimed ? 'The Event remains frozen while the replacement is reviewed.' : 'Currently published arrangements above remain effective.'}</p><p>Proposed: {row.pending_revision.title} · {malaysiaDate(row.pending_revision.starts_at)} – {malaysiaDate(row.pending_revision.ends_at)} · {row.pending_revision.location || 'Location not set'}</p></aside>}
        {row.detail&&<><p>{row.detail.club_name}</p><ReviewComparison compact revision={row.detail.revision} review={row.detail.review} originalVenue={row.detail.original_venue_name} suggestedVenue={row.detail.alternative_venue_name} reviewer={row.detail.reviewer_name}/></>}
        {tab==='needs_attention' && row.cancellation_request_pending && row.cancellation_request && <aside className="event-administrative-notice"><strong>University cancellation request pending</strong><p className="proposal-body">{row.cancellation_request.reason}</p><p>{row.cancellation_request.administrator_name} · {malaysiaDate(row.cancellation_request.requested_at)}</p><CancellationRequestTiming request={{requested_at:row.cancellation_request.requested_at,status:'pending'}} context={{version:row.event_version,status:row.effective_status,startsAt:row.starts_at,endsAt:row.ends_at,approvedAt:row.cancellationApprovedAt}}/><p>{row.venue_reclaimed ? 'The venue has already been released. This request is separate from the Event cancellation action.' : 'The cancellation request does not cancel the Event or release its current booking.'}</p></aside>}
        {row.category === 'needs_attention' && !row.detail && !row.cancellation_request_pending && !row.venue_reclaimed && !row.reclamation_stage && <p>{(row.event_id ? row.revision_attention_current && row.revision_reason : row.initial_reason) || 'Review and update the arrangements before submitting again.'}</p>}
        {row.category === 'needs_attention' && row.event_id && !row.cancellation_request_pending && !row.venue_reclaimed && !row.reclamation_stage && <p>The Event remains published with the effective arrangements shown above. The proposed changes were not applied.</p>}
        <div className="clubs-actions">
          {row.category === 'drafts' && <Link to={editorPath(club, row.plan_id)}>Continue Editing</Link>}
          {!row.event_id && row.category === 'needs_attention' && row.plan_status === 'arrangements' && <Link to={editorPath(club, row.plan_id)}>Review Changes</Link>}
          {!row.event_id && row.category === 'pending_approval' && <Link to={editorPath(club, row.plan_id)}>View Submission</Link>}
          {row.event_id && <Link className="clubs-secondary" to={`/clubs/${club}/events/${row.event_id}/manage?from=${tab}${tab === 'history' ? '&tab=history' : ''}`}>Manage Event</Link>}
          {!row.event_id && row.category === 'history' && <Link to={`/clubs/${club}/event-proposals/${row.plan_id}`}>View Proposal History</Link>}
        </div>
      </article>)}</div></>}
    <CompactPages label="Event page navigation" page={page} more={(read?.data?.length ?? 0) > eventPageSize} busy={!read} change={setPage} />
  </section>
}
