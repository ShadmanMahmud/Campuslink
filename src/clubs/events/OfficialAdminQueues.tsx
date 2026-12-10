import { TabNavigation } from '../../ui/InteractionControls'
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
  <CompactToolbar aria-label="Event inspection filters"><CompactSearch label="Search Event titles" value={search} change={value=>{setSearch(value);setPage(0)}}/><label>Show Events<select value={category} onChange={e=>{setCategory(e.target.value as InspectionCategory);setPage(0)}}>{([['all','All non-cancelled Events'],['upcoming','Upcoming Events'],['ongoing','Ongoing Events'],['completed','Completed Events'],['frozen','Frozen Events']] as const).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><IconButton label="Refresh Events" onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true"/></IconButton></CompactToolbar>
  <AdminClubFilter userId={userId} value={club} change={value=>{setClub(value);setPage(0)}} revision={focus.revision}/>
  <p className="event-inspection-scope">Published records include completed Events. <Link to="/clubs/admin/events/reviews?tab=review-history">Review &amp; Cancellation History</Link></p>
  {!read&&<p role="status">Loading published Events…</p>}{read?.error&&<p role="alert">{read.error}</p>}{read?.data?.length===0&&<p>No published Events match these filters.</p>}
  {read?.data?.slice(0,eventPageSize).map(row=><article className="clubs-card" key={row.event_id}><div className="clubs-card-heading"><h3><Link to={`/clubs/admin/events/plans/${row.plan_id}`} aria-label={`Event Details: ${row.title}`} className="admin-event-title-link">{row.title}<span>Manage Event →</span></Link></h3><span className="clubs-status" data-status={row.effective_status}>{timing[row.effective_status]}</span></div><p>{row.club_name}</p><p>{malaysiaDate(row.starts_at)} – {malaysiaDate(row.ends_at)} · {row.location||'Location unavailable'}</p></article>)}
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
 {read?.data?.slice(0,eventPageSize).map(row=><article className="clubs-card" key={`${row.kind}:${row.case_id}`}><h3>{row.title}</h3>{row.actionable&&row.is_response&&<strong className="event-action-required">New Response — Needs Review</strong>}<p>{row.club_name} · Club Leader: {row.leader_name}</p><p>{malaysiaDate(row.starts_at)} – {malaysiaDate(row.ends_at)} · {row.location||'Location unavailable'}</p><p className="review-case-status">{row.kind==='cancellation'?'Cancelled':row.actionable?'Awaiting University Review':row.decision==='changes_requested'?'Changes Requested':row.decision==='rejected'?'Rejected':row.decision==='approved'?'Approved':'Historical Submission'}</p>{row.detail?<details className="review-case-history"><summary>Review details</summary><ReviewComparison revision={row.detail.revision} review={row.detail.review} originalVenue={row.detail.original_venue_name} suggestedVenue={row.detail.alternative_venue_name} reviewer={row.detail.reviewer_name}/></details>:<>{row.reason&&<p className="event-review-reason">{row.reason}</p>}{row.reviewed_at&&<p>{row.administrator_name==='Name unavailable'?'University Administrator':row.administrator_name} · {malaysiaDate(row.reviewed_at)}</p>}{tab==='review_history'&&row.kind!=='cancellation'&&<small>Full review comparison requires the review-display database update.</small>}</>}
 <Link to={row.kind==='initial'?`/clubs/admin/events/reviews?revision=${row.revision_id}`:row.actionable?`/clubs/admin/events/requests/${row.case_id}`:`/clubs/admin/events/plans/${row.plan_id}`}>{row.actionable?'Review Request':'View Official Record'}</Link>
 </article>)}{read?.data && (read.data.length>0 || page>0) && <CompactPages label="Event page navigation" page={page} more={read.data.length>eventPageSize} busy={!read} change={setPage}/>}
 </section>
}
