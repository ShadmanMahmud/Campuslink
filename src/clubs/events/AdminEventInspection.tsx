import { ContextMenu } from '../../ui/ContextMenu'
import {getEventLifecycle} from './eventLifecycleApi'
import Lifecycle from './EventLifecycleWorkspace'
import {ArrowLeft,RefreshCw} from 'lucide-react'
import {CompactPages,CompactSearch,CompactToolbar,IconButton} from '../../ui/CompactControls'
import { ManagementRecord } from '../../ui/ManagementRecord'
import { StatusBadge } from '../../ui/InteractionControls'
import './event-management.css'
import { OfficialInspectionQueue } from './OfficialAdminQueues'
import { getOfficialEvent, useOfficialAdministration } from './officialAdminApi'
import { AdminRevisionPhotos } from './EventPhotos'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { planId, eventId } from './eventTypes'
import { governanceAccountsEnabled } from '../../auth/accountContext'
import { getModerationEvents, getModerationPlan, getModerationRevisions, getModerationEventAudit } from './moderationApi'
import { useAdminEventRead } from './useAdminEvent'
import useClubRefresh from '../useClubRefresh'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { AdminClubFilter, ArrangementInspection } from './AdminInspectionComponents'

export default function AdminEventInspection({ userId }: { userId: string }) {
  const { planId: raw } = useParams()
  const feature = useOfficialAdministration(userId)
  if (!feature) return <section><h2>Event Inspection</h2><p role="status">Checking Event inspection access…</p></section>
  if (feature.error) return <p role="alert">{feature.error}</p>
  const official = feature.data === 1
  return raw ? <Inspection key={`${userId}:${raw}:${official}`} userId={userId} raw={raw} official={official} /> : official ? <OfficialInspectionQueue userId={userId} /> : <Queue key={userId} userId={userId} />
}
function Queue({ userId }: { userId: string }) {
  const focus = useClubRefresh()
  const [page, setPage] = useState(0), [club, setClub] = useState(''), [search, setSearch] = useState('')
  const [status, setStatus] = useState<NonNullable<Parameters<typeof getModerationEvents>[0]>['status']>(null)
  const load = useCallback((signal: AbortSignal) => getModerationEvents({ clubId: club || null, status, search }, eventPage(page), signal), [club, status, search, page])
  const read = useAdminEventRead(userId, load, focus.revision, 275)
  return <section className="event-student-page"><h2>Event Inspection</h2><p>University administrator inspection includes private Officer concepts, Leader plans, drafts and historical Events. Inspection does not grant Club membership or publishing rights.</p><CompactToolbar className="event-filters management-toolbar" aria-label="Event inspection filters"><CompactSearch label="Search Event titles" value={search} change={value => { setSearch(value.slice(0, 160)); setPage(0) }} /><label>Event or plan status<select value={status ?? ''} onChange={e => { setStatus((e.target.value || null) as typeof status); setPage(0) }}><option value="">All concepts, plans and Events</option>{['pending_concept','arrangements','rejected','cancelled','published','active','frozen','started','completed'].map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label><AdminClubFilter userId={userId} value={club} change={value => { setClub(value); setPage(0) }} revision={focus.revision} /><IconButton label="Refresh Event Inspection" onClick={focus.refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton></CompactToolbar>
    {!read && <p role="status">Loading administrator Event records…</p>}{read?.error && <p role="alert">{read.error}</p>}{read?.data?.length === 0 && <p>No Event records match these filters.</p>}<div className="management-record-list">{read?.data?.slice(0, eventPageSize).map(row => <ManagementRecord key={row.plan_id}
  title={row.title} to={`/clubs/admin/events/plans/${row.plan_id}`} linkLabel={`Event Details: ${row.title}`}
  meta={`${row.club_name} · ${row.origin === 'officer' ? 'Officer proposal' : 'Leader-created'} · ${row.proposer_name} · Created ${malaysiaDate(row.created_at)}`}
  status={<><StatusBadge state={row.plan_status}>Plan · {row.plan_status.replaceAll('_',' ')}</StatusBadge>
    <StatusBadge state={row.effective_status ?? row.event_status ?? 'unpublished'}>Event · {row.effective_status ?? row.event_status ?? 'Not published'}</StatusBadge></>}
  actions={row.event_id && <ContextMenu label={`Actions for ${row.title}`} actions={[{ label: 'Manage Freeze/Unfreeze', to: `/clubs/admin/events/${row.event_id}/lifecycle?plan=${row.plan_id}` }]} />}>
  <p className="event-inspection-scope">Club {row.club_status} · Audience {row.audience}</p>
  </ManagementRecord>)}</div>
<CompactPages label="Event page navigation" page={page} more={(read?.data?.length ?? 0) > eventPageSize} busy={!read} change={setPage} />
  </section>
}
function Inspection({ userId, raw, official, expectedEvent }: { userId: string; raw: string; official: boolean; expectedEvent?: string }) {
  const focus = useClubRefresh()
  const [revisionPage, setRevisionPage] = useState(0), [auditPage, setAuditPage] = useState(0)
  const [actionNotice,setActionNotice]=useState('')
  const [managementIdentity,setManagementIdentity]=useState<{event:ReturnType<typeof eventId>;plan:ReturnType<typeof planId>}|null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const id = planId(raw)
    const data = await (official ? getOfficialEvent(id, signal) : getModerationPlan(id, signal))
    const [revisions, audit] = await Promise.all([getModerationRevisions(id, eventPage(revisionPage), signal), getModerationEventAudit(id, eventPage(auditPage), signal)])
    if ((expectedEvent && data.event?.id!==expectedEvent) || data.plan.id !== id || (data.draft && data.draft.plan_id !== id) || (data.event && data.event.plan_id !== id) || revisions.some(row => row.revision.plan_id !== id)) throw { code: 'EVENT_CONTRACT' }
    return { ...data, revisions, audit }
  }, [raw, official, revisionPage, auditPage,expectedEvent])
  const read = useAdminEventRead(userId, load, focus.revision)
  const data = read?.data
  // Keep the operation controller mounted through focus revalidation, but hide private UI.
  // Account/plan keys remount; confirmed access/read failures immediately remove it.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(()=>{if(read?.error)setManagementIdentity(null);else if(data?.event)setManagementIdentity(previous=>previous?.event===data.event!.id?previous:{event:data.event!.id,plan:data.plan.id})},[read?.error,data])
  const management=data?.event?{event:data.event.id,plan:data.plan.id}:managementIdentity
  const revisionsPanel = data && (<details id="admin-event-revisions" className="event-management-disclosure"><summary>Event Revisions</summary><Link to="/clubs/admin/events/reviews?tab=pending-approvals">University review queue</Link>{!data.revisions.length && <p>No submitted revisions on this page.</p>}{data.revisions.slice(0, eventPageSize).map(row => <article key={row.revision.id} className="clubs-card"><h4>Revision {row.revision.revision_number}{row.is_effective ? ' — Currently effective' : ' — Historical / proposed'}</h4><ArrangementInspection data={row.revision} /><AdminRevisionPhotos userId={userId} revisionId={row.revision.id} /><p>Submitted {malaysiaDate(row.revision.submitted_at)}</p>{row.review ? <><p>{row.review.decision} · {row.review.reviewer_name_snapshot || 'Name unavailable'} · {malaysiaDate(row.review.reviewed_at)}</p><p>{row.review.reason}</p>{row.review.availability_reference && <p>External availability reference: {row.review.availability_reference}</p>}{row.review.alternative_starts_at && <p>Suggested start {malaysiaDate(row.review.alternative_starts_at)}</p>}{row.review.alternative_ends_at && <p>Suggested end {malaysiaDate(row.review.alternative_ends_at)}</p>}{row.review.alternative_venue_id && <p>Alternative venue reference recorded; see university review and venue tools.</p>}</> : <p>No university review recorded for this revision.</p>}{row.booking && <p>CampusLink booking {row.booking.state} · {malaysiaDate(row.booking.starts_at)} – {malaysiaDate(row.booking.ends_at)}{row.booking.closed_at ? ` · Closed ${malaysiaDate(row.booking.closed_at)}` : ''}</p>}</article>)}<CompactPages label="Event page navigation" page={revisionPage} more={data.revisions.length > eventPageSize} busy={!read} change={setRevisionPage} /></details>)
  const auditPanel = data && (<details id="admin-event-audit" className="event-management-disclosure"><summary>Event Audit History</summary>
    {data.event && governanceAccountsEnabled && <Link to={`/clubs/admin/audit?history_type=event_plan&history_id=${data.plan.id}`}>Full Event history</Link>}
    {!data.audit.length && <p>No audit records on this page.</p>}{data.audit.slice(0, eventPageSize).map((entry, index) => <ManagementRecord key={`${entry.recorded_at}:${index}`} heading="h4"
    title={entry.action} meta={`${entry.actor_is_system ? 'System action' : entry.actor_name || 'Name unavailable'} · ${malaysiaDate(entry.recorded_at)}`}>
    {entry.reason && <p>{entry.reason}</p>}
  </ManagementRecord>)}<CompactPages label="Event page navigation" page={auditPage} more={data.audit.length > eventPageSize} busy={!read} change={setAuditPage} /></details>)
  return <section className="event-student-page admin-event-detail event-management-workspace">
    <Link className="admin-event-back" to="/clubs/admin/events"><ArrowLeft size={16} aria-hidden="true" />Event Inspection</Link>
    <header className="admin-event-summary">
      <div><h2>{data?.plan.title ?? 'Event Management'}</h2>{data && <p>{data.club_name}</p>}</div>
      {!data?.event && <CompactToolbar aria-label="Event plan status and controls">
        {data && <><StatusBadge state={data.plan.status}>{data.plan.status.replaceAll('_', ' ')}</StatusBadge><small>Plan version {data.plan.version}</small></>}
        <IconButton label="Reload Event Inspection" onClick={focus.refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton>
      </CompactToolbar>}
    </header>
    {!read && <p role="status">Loading authorized Event records…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {data && <>
      {actionNotice && <p role="status">{actionNotice}</p>}
      <p className="admin-event-metadata">Club {data.club_status} · {data.plan.origin === 'officer' ? 'Officer proposal' : 'Leader-created plan'} · Proposer {data.plan.proposer_name_snapshot || 'Name unavailable'}<br />
        Created {malaysiaDate(data.plan.created_at)} · Updated {malaysiaDate(data.plan.updated_at)}
        {data.event && <> · Published {malaysiaDate(data.event.published_at)}</>}</p>

      {!official && <><section><h3>Original Concept / Plan</h3><ArrangementInspection data={data.plan} />{data.plan.concept_decision && <p>Concept {data.plan.concept_decision} by {data.plan.concept_leader_name_snapshot || 'Name unavailable'}{data.plan.concept_decided_at ? ` · ${malaysiaDate(data.plan.concept_decided_at)}` : ''}</p>}{data.plan.concept_rejection_reason && <p>Rejection reason: {data.plan.concept_rejection_reason}</p>}</section>
      <section><h3>Leader Arrangements Draft</h3>{data.draft ? <><ArrangementInspection data={data.draft} /><p>Saved {malaysiaDate(data.draft.updated_at)}. This mutable draft is separate from immutable submitted revisions.</p></> : <p>No arrangements draft.</p>}</section>
      </>}

      {!data.event && <>{revisionsPanel}{auditPanel}</>}

    </>}
    {management && !read?.error && <div hidden={!data}><Lifecycle key={`${userId}:${management.event}`} userId={userId} event={management.event} club={null} administrator plan={management.plan} embedded revalidating={!data} onStarting={()=>setActionNotice('')} onChanged={message=>{setActionNotice(message);focus.refresh()}} revisionsPanel={revisionsPanel} auditPanel={auditPanel}/></div>}
  </section>
}





export function AdminEventManagementRoute({userId}:{userId:string}){
 const {eventId:rawEvent=''}=useParams(),[query]=useSearchParams()
 const feature=useOfficialAdministration(userId)
 const rawPlan=query.get('plan')
 const resolvePlan=useCallback(async(signal:AbortSignal)=>{
  const event=eventId(rawEvent)
  if(rawPlan)return {event,plan:planId(rawPlan)}
  // Legacy Event-ID URLs resolve their plan through the existing authorized lifecycle RPC.
  const lifecycle=await getEventLifecycle(event,signal)
  if(lifecycle.event_id!==event || !lifecycle.arrangements)throw {code:'42501'}
  return {event,plan:planId(lifecycle.arrangements.plan_id)}
 },[rawEvent,rawPlan])
 const resolved=useAdminEventRead(userId,resolvePlan,0)
 if(!feature || !resolved)return <section><h2>Event Management</h2><p role="status">Checking Event management access…</p></section>
 if(feature.error || resolved.error)return <section><h2>Event Management</h2><p role="alert">{feature.error || resolved.error}</p><Link to="/clubs/admin/events">Event Inspection</Link></section>
 if(!resolved.data)return null
 const {event,plan}=resolved.data
 return <Inspection key={`${userId}:${event}:${plan}`} userId={userId} raw={plan} expectedEvent={event} official={feature.data===1}/>
}
