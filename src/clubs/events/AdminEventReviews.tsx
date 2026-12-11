import {ArrowLeft,RefreshCw} from 'lucide-react'
import {IconButton,CompactPages,CompactToolbar} from '../../ui/CompactControls'
import { ManagementRecord } from '../../ui/ManagementRecord'
import { StatusBadge } from '../../ui/InteractionControls'
import './event-reviews.css'
import {reviewApprovalError} from './reviewApprovalErrors'
import { useOfficialAdministration } from './officialAdminApi'
import { OfficialReviewQueues } from './OfficialAdminQueues'
import { AdminRevisionPhotos } from './EventPhotos'
import { useCallback, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { getClub } from '../clubsApi'
import useClubRefresh from '../useClubRefresh'
import { getInitialReviewQueue, getSubmission, getVenues, reviewArrangements } from './eventArrangementsApi'
import { getEventLifecycle, getPendingRevisions, reviewEventRevision } from './eventLifecycleApi'
import { getModerationPlan } from './moderationApi'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { findInitialReview, findPendingRevision } from './adminEventReads'
import { useAdminEventRead, useAdminEventWrite } from './useAdminEvent'
import { revisionId, requestId, type EventRevision } from './eventTypes'
import AdminEventReviewForm from './AdminEventReviewForm'
import { getVenueOptions,validSuggestion } from './venueCalendarApi'
import {getReviewDisplay} from './eventReviewDisplayApi'
import {ReviewComparison} from './eventReviewDisplay'

export default function AdminEventReviews({ userId }: { userId: string }) {
  const { requestId: request } = useParams()
  const [query] = useSearchParams()
  const revision = query.get('revision')
  return request || revision ? <Review key={`${userId}:${request ?? revision}`} userId={userId} request={request} revision={revision} /> : <Queues key={userId} userId={userId} />
}

function Queues({ userId }: { userId: string }) {
  const feature = useOfficialAdministration(userId)
  if (!feature) return <section><h2>Event Approval Reviews</h2><p role="status">Checking review access…</p></section>
  if (feature.error) return <p role="alert">{feature.error}</p>
  return feature.data === 1 ? <OfficialReviewQueues userId={userId} /> : <LegacyQueues userId={userId} />
}
function LegacyQueues({ userId }: { userId: string }) {
  const focus = useClubRefresh()
  const [initialPage, setInitialPage] = useState(0), [revisionPage, setRevisionPage] = useState(0)
  const initialLoad = useCallback((signal: AbortSignal) => getInitialReviewQueue(eventPage(initialPage), signal), [initialPage])
  const revisionLoad = useCallback((signal: AbortSignal) => getPendingRevisions(null, eventPage(revisionPage), signal), [revisionPage])
  const initial = useAdminEventRead(userId, initialLoad, focus.revision)
  const revisions = useAdminEventRead(userId, revisionLoad, focus.revision)
  return <section className="event-student-page event-review-workspace"><CompactToolbar aria-label="Review queue controls"><h2>Event Approval Reviews</h2><IconButton label="Refresh Review Queues" onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></CompactToolbar>
    <section><h3>Initial on-campus submissions</h3>{!initial && <p role="status">Loading initial submissions…</p>}{initial?.error && <p role="alert">{initial.error}</p>}{initial?.data?.length === 0 && <p>No initial submissions awaiting review.</p>}
      {initial?.data?.slice(0, eventPageSize).map(row => <ManagementRecord heading="h4" key={row.revision_id} title={row.title}
        to={`/clubs/admin/events/reviews?revision=${row.revision_id}`} linkLabel={`Inspect Initial Submission: ${row.title}`}
        meta={`${row.club_name} · Submitted ${malaysiaDate(row.submitted_at)} · ${row.venue_name} · ${malaysiaDate(row.starts_at)} – ${malaysiaDate(row.ends_at)}`}
        status={<StatusBadge state={row.can_review?'pending':'not-reviewable'} tone={row.can_review?'warning':'neutral'}>{row.can_review?'Pending review':'Not reviewable'}</StatusBadge>}>
        {!row.can_review && <p>Stale endorsement or club state.</p>}
        <p className="event-inspection-scope">Expected attendance {row.expected_attendance} · Maximum {row.capacity} · Venue capacity {row.venue_capacity ?? 'Unknown'}</p>
      </ManagementRecord>)}
      <CompactPages label="Event page navigation" page={initialPage} more={(initial?.data?.length ?? 0) > eventPageSize} busy={!initial} change={setInitialPage} />
    </section>
    <section><h3>Published-Event revision requests</h3>{!revisions && <p role="status">Loading revision requests…</p>}{revisions?.error && <p role="alert">{revisions.error}</p>}{revisions?.data?.length === 0 && <p>No actionable published-Event revisions.</p>}
      {revisions?.data?.slice(0, eventPageSize).map(row => <ManagementRecord heading="h4" key={row.request_id} title={row.event_title}
        to={`/clubs/admin/events/requests/${row.request_id}`} linkLabel={`Review Published-Event Revision: ${row.event_title}`}
        meta={`${row.club_name} · Revision ${row.revision.revision_number} · Requested ${malaysiaDate(row.requested_at)} · ${row.venue_name ?? 'Off-campus'} · ${malaysiaDate(row.revision.starts_at)} – ${malaysiaDate(row.revision.ends_at)}`}
        status={<StatusBadge state={row.effective_status}>Event · {row.effective_status}</StatusBadge>}>
        <p className="event-inspection-scope">Expected attendance {row.revision.expected_attendance} · Maximum {row.revision.capacity}</p>
      </ManagementRecord>)}
      <CompactPages label="Event page navigation" page={revisionPage} more={(revisions?.data?.length ?? 0) > eventPageSize} busy={!revisions} change={setRevisionPage} />
    </section>
  </section>
}

function Review({ userId, request, revision }: { userId: string; request?: string; revision: string | null }) {
  const location=useLocation()
  const focus = useClubRefresh()
  const [version, setVersion] = useState(0), [venuePage, setVenuePage] = useState(0)
  const refresh = () => setVersion(v => v + 1)
  const write = useAdminEventWrite(refresh,reviewApprovalError)
  const load = useCallback(async (signal: AbortSignal) => {
    if (request) {
      const pending = await findPendingRevision(requestId(request), signal)
      if (!pending) return null
      const lifecycle = await getEventLifecycle(pending.event_id, signal)
      if (lifecycle.event_id !== pending.event_id || lifecycle.version !== pending.event_version || lifecycle.arrangements?.id !== pending.base_revision_id) throw { code: 'PT409' }
      return { kind: 'revision' as const, pending, lifecycle }
    }
    const submission = await getSubmission(revisionId(revision), signal)
    const [entry, plan] = await Promise.all([findInitialReview(submission.revision.id, signal), getModerationPlan(submission.plan_id, signal)])
    if (plan.plan.id !== submission.plan_id || submission.revision.plan_id !== submission.plan_id) throw { code: 'EVENT_CONTRACT' }
    const club = await getClub(plan.plan.club_id, signal)
    const suggestion=validSuggestion(location.state?.venueSuggestion,userId,submission.revision.id,submission.plan_version)
    let alternative=null
    if(suggestion){const options=await getVenueOptions(submission.revision.id,suggestion.start,suggestion.end,suggestion.venue,{limit:1,offset:0},signal);const option=options?.[0];if(!option?.available||!option.policy_enforced)throw{code:'PT409'};alternative={...suggestion,name:option.name}}
    const reviewDisplay=submission.review?(await getReviewDisplay([submission.revision.id],signal))?.[0]:null
    return { kind: 'initial' as const, submission, entry, plan, alternative,reviewDisplay,leaderName: club?.leaderName ?? 'Name unavailable' }
  }, [request, revision,location.state,userId])
  const read = useAdminEventRead(userId, load, focus.revision + version,0,true)
  const venueLoad = useCallback((signal: AbortSignal) => getVenues(false, eventPage(venuePage), signal), [venuePage])
  const venues = useAdminEventRead(userId, venueLoad, focus.revision + version)
  const data = !write.revoked ? read?.data : undefined
  const names = (id: string | null) => venues?.data?.find(v => v.venue_id === id)?.name ?? 'University venue (name not loaded)'
  return <section className="event-student-page admin-review-page event-review-workspace"><div className="admin-review-toolbar"><Link className="event-back-link" to="/clubs/admin/events/reviews"><ArrowLeft size={16} aria-hidden="true" /> Event Approvals</Link><IconButton label="Reload Review" disabled={write.busy} onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>{!data && <h2>{request ? 'Event Revision Review' : 'Event Review'}</h2>}
    {write.notice && <p role="status" className="review-success-panel">{write.notice} <Link to="/clubs/admin/events/reviews?tab=review-history">Return to Review History</Link></p>}{write.error && <section role="alert" className="review-error-panel"><strong>Review request needs attention</strong><p>{write.error}</p><small>No automatic retry was made.</small>{write.blocked&&<small>Check the refreshed Event before retrying. Required decision fields must be entered again.</small>}{write.blocked&&<button disabled={write.busy||!read?.data||!!read.error} onClick={write.acknowledge}>I have checked the refreshed review</button>}</section>}
    {!read && <p role="status">Loading private university review…</p>}{read?.error && !write.error && <p role="alert">{read.error}</p>}{write.revoked && !write.error && !read?.error && <p role="alert">Administrator access is no longer available.</p>}
    {read?.data === null && <p>This request is no longer actionable. It may have been decided, superseded or invalidated. Check the queues before taking another action.</p>}
    {data && <>

      {data.kind === 'initial' ? <>
        <header className="admin-review-heading"><div><h2>{data.submission.revision.title}</h2><StatusBadge state={data.submission.review?.decision ?? (data.submission.is_current_submission && data.entry?.can_review ? "pending" : "historical")} tone={data.submission.review?.decision === "changes_requested" ? "warning" : undefined}>{data.submission.review ? data.submission.review.decision === 'approved' ? 'Approved' : data.submission.review.decision === 'changes_requested' ? 'Changes Requested' : 'Rejected' : data.submission.is_current_submission && data.entry?.can_review ? 'Awaiting University Review' : 'Historical Submission'}</StatusBadge></div><p>{data.plan.club_name} · Submitted {malaysiaDate(data.submission.revision.submitted_at)}</p></header>
        <div className="admin-review-layout"><div className="admin-review-content">
        <AdminRevisionPhotos userId={userId} revisionId={data.submission.revision.id} presentation="review" />
        <RevisionSummary showTitle={false} revision={data.submission.revision} venue={data.submission.revision.requested_venue || data.entry?.venue_name || names(data.submission.revision.venue_id)} />
        <details className="admin-review-people"><summary>People &amp; review context</summary><dl><div><dt>Club Leader</dt><dd>{data.leaderName}</dd></div><div><dt>{data.submission.origin === 'officer' ? 'Officer proposer' : 'Leader proposer'}</dt><dd>{data.submission.proposer_name}</dd></div><div><dt>University administrator</dt><dd>{data.submission.review?(data.submission.review.reviewer_name_snapshot||'University Administrator'):'Decision pending'}</dd></div></dl></details>
        {data.plan.event && <p role="status">Event published. <Link to={`/clubs/${data.plan.plan.club_id}/events/${data.plan.event.id}`}>Open Event</Link></p>}
        {data.submission.review && <section className="admin-review-record"><h3>Recorded University Review</h3><ReviewComparison showOriginal={false} revision={data.submission.revision} review={data.submission.review} reviewer={data.reviewDisplay?.reviewer_name} suggestedVenue={data.reviewDisplay?.alternative_venue_name}/></section>}
        <details className="admin-review-help"><summary>About approval and external arrangements</summary><p>Approval publishes this submitted version and reserves its registered venue in one transaction. Later proposed changes stay separate until approved. Payments and refunds are arranged outside CampusLink.</p></details>
        </div><aside className="admin-review-decision-panel" aria-label="University decision">
        {data.entry?.can_review && !write.notice && data.submission.is_current_submission && !data.submission.review && !data.plan.event ? <>
          <AdminEventReviewForm eventTitle={data.submission.revision.title} expectedVersion={data.submission.plan_version} key={`${version}:${data.submission.revision.id}:${data.submission.plan_version}`} occupancy={{start:data.submission.revision.starts_at,end:data.submission.revision.ends_at,venue:data.submission.revision.venue_id}} suggestionRevision={data.submission.revision.id} alternative={data.alternative} initial external registeredVenue={data.entry.venue_name} resolveVenue={data.submission.revision.venue_id === null} frozen={false} venues={venues?.data?.slice(0, eventPageSize) ?? []} busy={write.busy} blocked={write.blocked} save={input => write.run(async signal => {
            const latest = await getSubmission(data.submission.revision.id, signal)
            const actionable = await findInitialReview(data.submission.revision.id, signal)
            if (signal.aborted || !actionable?.can_review || latest.review || !latest.is_current_submission || latest.plan_version !== data.submission.plan_version || latest.revision.id!==data.submission.revision.id || latest.plan_id!==data.submission.plan_id || actionable.revision_id!==data.submission.revision.id || actionable.plan_version!==latest.plan_version) throw { code: 'REVIEW_STALE' }
            return reviewArrangements(data.submission.revision.id, data.submission.plan_version, input)
          }, () => { write.setNotice('Review decision recorded. Check the refreshed Event status below.'); refresh() })} />
          {venues?.error && <p role="alert">{venues.error}</p>}{venues?.data && (venuePage>0 || venues.data.length > eventPageSize) && <CompactPages label="Event page navigation" page={venuePage} more={venues.data.length>eventPageSize} busy={!venues || write.busy} change={setVenuePage} />}
        </> : <p>No review action is currently available for this submission.</p>}
        </aside></div>
      </> : <>
        <header className="admin-review-heading"><div><h2>{data.pending.event_title}</h2><span className="admin-review-status">Changes awaiting review</span></div><p>{data.pending.club_name} · Requested {malaysiaDate(data.pending.requested_at)}</p></header><p>{data.pending.reason}</p>
        <div className="admin-event-comparison"><section><h3>Currently effective arrangements</h3>{data.lifecycle.arrangements && <RevisionSummary revision={data.lifecycle.arrangements} venue={data.lifecycle.venue_reclaimed ? "Venue reclaimed" : names(data.lifecycle.arrangements.venue_id)} />}<p>Freeze cancellation deadline: {data.lifecycle.freeze_deadline ? malaysiaDate(data.lifecycle.freeze_deadline) : 'Not frozen'}</p></section><section><h3>Proposed immutable revision</h3><RevisionSummary revision={data.pending.revision} venue={data.pending.venue_name ?? 'University venue (name unavailable)'} /></section></div>
        <section><h3>Effective revision photos</h3>{data.lifecycle.arrangements && <AdminRevisionPhotos userId={userId} revisionId={data.lifecycle.arrangements.id} />}</section><section><h3>Proposed revision photos</h3><AdminRevisionPhotos userId={userId} revisionId={data.pending.revision.id} initiallyOpen /></section>
        <p>Existing arrangements and the reservation remain effective until Supabase confirms atomic approval. Confirmed registrations remain valid.</p><p>Occupied places: {data.pending.occupied} · Venue capacity: {data.pending.venue_capacity ?? 'Unknown / off-campus'}</p>
        <AdminEventReviewForm eventTitle={data.pending.event_title} expectedVersion={data.pending.event_version} key={`${version}:${data.pending.revision_id}:${data.pending.event_version}`} occupancy={{start:data.pending.revision.starts_at,end:data.pending.revision.ends_at,venue:data.pending.revision.venue_id}} initial={false} external={data.pending.requires_external_availability_verification} frozen={data.pending.requires_frozen_reschedule_authorization} preserveFreezeDeadline={data.lifecycle.reclamation_active_episode} venues={[]} busy={write.busy} blocked={write.blocked} save={input => void write.run(async signal => {
          const latest = await findPendingRevision(data.pending.request_id, signal)
          if (signal.aborted || !latest || latest.event_version !== data.pending.event_version || latest.revision_id !== data.pending.revision_id || latest.base_revision_id !== data.pending.base_revision_id) throw { code: 'PT409' }
          return reviewEventRevision(data.pending.request_id, data.pending.event_version, input)
        }, result => { write.setNotice(result.status === 'applied' ? 'Approved revision activated.' : 'Review decision recorded.'); refresh() })} />
      </>}
    </>}
  </section>
}

function RevisionSummary({ revision, venue, showTitle = true }: { revision: EventRevision; venue: string; showTitle?: boolean }) {
  const date = (value: string) => new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeZone:'Asia/Kuala_Lumpur'}).format(new Date(value))
  const time = (value: string) => new Intl.DateTimeFormat('en-MY',{timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'}).format(new Date(value))
  return <article className="admin-event-detail-card">{showTitle && <h4>{revision.title}</h4>}<h3>Event Overview</h3><p className="proposal-body">{revision.description}</p><dl className="admin-review-detail-grid">
    <div className="review-schedule-row"><dt>Schedule · Malaysia</dt><dd>{date(revision.starts_at)} · {time(revision.starts_at)} – {date(revision.starts_at)!==date(revision.ends_at)&&`${date(revision.ends_at)} · `}{time(revision.ends_at)}</dd></div>
    <div><dt>{revision.campus_kind==='on_campus'?'Venue':'Off-campus location'}</dt><dd>{revision.campus_kind==='on_campus'?venue:revision.external_location}</dd><dt>Maximum participants</dt><dd>{revision.capacity}</dd></div><div><dt>Audience &amp; registration</dt><dd>{revision.audience==='club'?'Club members':revision.audience==='officers'?'Officers and Leader':'Public'} · {revision.registration_mode==='open'?'Open registration':'Invitation-only'}</dd></div>
    <div><dt>Expected attendance</dt><dd>{revision.expected_attendance}</dd></div><div><dt>Informational fee</dt><dd>{revision.fee_myr===0?'Free':`RM ${revision.fee_myr.toFixed(2)}`}</dd></div>
  </dl></article>
}
