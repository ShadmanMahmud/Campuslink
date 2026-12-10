import { ManagementRecord } from '../../ui/ManagementRecord'
import { StatusBadge, TabNavigation } from '../../ui/InteractionControls'
import {RefreshCw} from 'lucide-react'
import {IconButton,CompactSearch,CompactPages,CompactToolbar} from '../../ui/CompactControls'
import './event-reviews.css'
import './event-management.css'
import {getReviewDisplay} from './eventReviewDisplayApi'
import {ReviewComparison} from './eventReviewDisplay'
import { useCallback,useState } from 'react'
import { Link,useSearchParams } from 'react-router-dom'
import useClubRefresh from '../useClubRefresh'
import { getOfficialEvents,getReviewQueue,type InspectionCategory } from './officialAdminApi'
import { useAdminEventRead } from './useAdminEvent'
import { AdminClubFilter } from './AdminInspectionComponents'
import { eventPage,eventPageSize,malaysiaDate } from './studentEventPresentation'
const timing={active:'Upcoming',started:'Ongoing',completed:'Completed',frozen:'Frozen'}
export function OfficialInspectionQueue({userId}:{userId:string}) {
 const focus=useClubRefresh()
 const [params]=useSearchParams()
 const [page,setPage]=useState(0),[search,setSearch]=useState(''),[club,setClub]=useState(''),[category,setCategory]=useState<InspectionCategory>(params.get('period')==='upcoming'?'upcoming':'all')
 const load=useCallback((signal:AbortSignal)=>getOfficialEvents(category,club||null,search,eventPage(page),signal),[category,club,search,page])
 const read=useAdminEventRead(userId,load,focus.revision,275)
 return <section className="event-student-page event-management-workspace"><h2>Event Inspection</h2>
  <CompactToolbar className="management-toolbar" aria-label="Event inspection filters"><CompactSearch label="Search Event titles" value={search} change={value=>{setSearch(value);setPage(0)}}/><label>Show Events<select value={category} onChange={e=>{setCategory(e.target.value as InspectionCategory);setPage(0)}}>{([['all','All non-cancelled Events'],['upcoming','Upcoming Events'],['ongoing','Ongoing Events'],['completed','Completed Events'],['frozen','Frozen Events']] as const).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><IconButton label="Refresh Events" onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true"/></IconButton><AdminClubFilter userId={userId} value={club} change={value=>{setClub(value);setPage(0)}} revision={focus.revision}/></CompactToolbar>
  <p className="event-inspection-scope">Published records include completed Events. <Link to="/clubs/admin/events/reviews?tab=review-history">Review &amp; Cancellation History</Link></p>
  {!read&&<p role="status">Loading published Events…</p>}{read?.error&&<p role="alert">{read.error}</p>}{read?.data?.length===0&&<p>No published Events match these filters.</p>}
  <div className="management-record-list">{read?.data?.slice(0,eventPageSize).map(row=><ManagementRecord key={row.event_id}
    title={row.title} to={`/clubs/admin/events/plans/${row.plan_id}`} linkLabel={`Event Details: ${row.title}`}
    meta={`${row.club_name} · ${malaysiaDate(row.starts_at)} – ${malaysiaDate(row.ends_at)} · ${row.location||'Location unavailable'}`}
    status={<StatusBadge state={row.effective_status} tone={row.effective_status==='frozen'?'warning':'info'}>{timing[row.effective_status]}</StatusBadge>} />)}</div>
  <CompactPages label="Event page navigation" page={page} more={(read?.data?.length??0)>eventPageSize} busy={!read} change={setPage}/>
 </section>
}
export function OfficialReviewQueues({userId}:{userId:string}) {
 const [params]=useSearchParams(),focus=useClubRefresh()
 const tab=['review-history','review-responses'].includes(params.get('tab')??'')?'review_history':'pending_approvals'
 return <ReviewCases key={`${userId}:${tab}`} userId={userId} tab={tab} revision={focus.revision} refresh={focus.refresh}/>
}
function ReviewCases({userId,tab,revision,refresh}:{userId:string;tab:'pending_approvals'|'review_history';revision:number;refresh:()=>void}) {
 const [page,setPage]=useState(0),[search,setSearch]=useState('')
 const load=useCallback(async(signal:AbortSignal)=>{const rows=await getReviewQueue(tab,eventPage(page),signal,{search});if(rows===null)return null;const details=tab==='review_history'?await getReviewDisplay(rows.filter(r=>r.kind!=='cancellation').map(r=>r.revision_id),signal):[];return rows.map(row=>({...row,detail:details?.find(d=>d.revision.id===row.revision_id)}))},[tab,page,search])
 const read=useAdminEventRead(userId,load,revision,275)
 return <section className="event-student-page event-review-workspace"><h2>Event Approvals</h2><TabNavigation className="clubs-nav admin-review-tabs" aria-label="Event review categories"><Link to="?tab=pending-approvals" aria-current={tab==='pending_approvals'?'page':undefined}>Pending Approvals</Link><Link to="?tab=review-history" aria-current={tab==='review_history'?'page':undefined}>Review History</Link></TabNavigation><CompactToolbar aria-label="Review filters"><CompactSearch label="Search review Event titles" value={search} change={value=>{setSearch(value);setPage(0)}}/><IconButton label="Refresh Reviews" onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></CompactToolbar>
 {!read&&<p role="status">Loading review cases…</p>}{read?.error&&<p role="alert">{read.error}</p>}{read?.data===null&&<p role="status">The updated review queue is not available yet. A database update is required before these categories can load. Please contact the project owner.</p>}{read?.data?.length===0&&<p>{tab==='pending_approvals'?'No Events are currently awaiting review.':'No review history yet.'}</p>}
 <div className="management-record-list">{read?.data?.slice(0,eventPageSize).map(row=>{
   const decision=row.kind==='cancellation'?'Cancelled':row.actionable?'Awaiting University Review':row.decision==='changes_requested'?'Changes Requested':row.decision==='rejected'?'Rejected':row.decision==='approved'?'Approved':'Historical Submission'
   const to=row.kind==='initial'?`/clubs/admin/events/reviews?revision=${row.revision_id}`:row.actionable?`/clubs/admin/events/requests/${row.case_id}`:`/clubs/admin/events/plans/${row.plan_id}`
   const revisionLabel=row.kind==='cancellation'?'Cancellation':row.detail?`Revision ${row.detail.revision.revision_number}`:row.kind==='initial'?'Initial submission':'Revision request'
   return <ManagementRecord key={`${row.kind}:${row.case_id}`} title={row.title} to={to}
     linkLabel={`${row.actionable?'Review Request':'View Official Record'}: ${row.title}`}
     status={<StatusBadge state={row.decision??'pending'} tone={row.actionable?'warning':row.decision==='approved'?'success':'neutral'}>{decision}</StatusBadge>}
     meta={`${row.club_name} · ${revisionLabel} · ${row.reviewed_at?'Reviewed':'Recorded'} ${malaysiaDate(row.reviewed_at??row.recorded_at)}`}>
     {row.actionable&&row.is_response&&<strong className="event-action-required">New Response — Needs Review</strong>}
     {tab==='review_history'&&<details className="review-case-history"><summary>Review details</summary>
       <p>Club Leader: {row.leader_name} · {malaysiaDate(row.starts_at)} – {malaysiaDate(row.ends_at)} · {row.location||'Location unavailable'}</p>
       {row.detail?<ReviewComparison revision={row.detail.revision} review={row.detail.review} originalVenue={row.detail.original_venue_name} suggestedVenue={row.detail.alternative_venue_name} reviewer={row.detail.reviewer_name}/>:<>
         {row.reason&&<p className="event-review-reason">{row.reason}</p>}
         {row.reviewed_at&&<p>{row.administrator_name==='Name unavailable'?'University Administrator':row.administrator_name} · {malaysiaDate(row.reviewed_at)}</p>}
         {row.kind!=='cancellation'&&<small>Full review comparison requires the review-display database update.</small>}
       </>}
     </details>}
   </ManagementRecord>
 })}</div>
{read?.data && (read.data.length>0 || page>0) && <CompactPages label="Event page navigation" page={page} more={read.data.length>eventPageSize} busy={!read} change={setPage}/>}
 </section>
}
