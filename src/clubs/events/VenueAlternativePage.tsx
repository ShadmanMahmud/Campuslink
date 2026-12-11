import { ArrowLeft } from 'lucide-react'
import { CompactToolbar } from '../../ui/CompactControls'
import './event-reviews.css'
import {useCallback,useState} from 'react'
import {Link,useNavigate,useParams} from 'react-router-dom'
import {getSubmission} from './eventArrangementsApi'
import {revisionId} from './eventTypes'
import {useAdminEventRead} from './useAdminEvent'
import {getVenueOptions} from './venueCalendarApi'
import {malaysiaInput,malaysiaTimestamp} from './arrangementPresentation'
import {withinVenueHours} from './venueCalendarDates'
import {eventPage,eventPageSize,malaysiaDate} from './studentEventPresentation'
import {EventPages} from './StudentEventComponents'
import VenueCalendar from './VenueCalendar'
export default function VenueAlternativePage({userId}:{userId:string}){
 const {revisionId:raw=''}=useParams()
 const load=useCallback((s:AbortSignal)=>getSubmission(revisionId(raw),s),[raw])
 const read=useAdminEventRead(userId,load,0)
 return <section className="event-student-page event-review-workspace"><Link className="event-back-link" to={`/clubs/admin/events/reviews?revision=${raw}`}><ArrowLeft size={16} aria-hidden="true" /> Event Review</Link><h2>Suggest Alternative</h2>{!read&&<p>Loading submitted arrangements…</p>}{read?.error&&<p role="alert">{read.error}</p>}{read?.data&&(read.data.is_current_submission&&!read.data.review?<Alternative key={`${userId}:${raw}:${read.data.plan_version}`} userId={userId} submission={read.data}/>:<p>This submission has been reviewed or superseded. Return to the queue.</p>)}</section>
}
function Alternative({userId,submission}:{userId:string;submission:Awaited<ReturnType<typeof getSubmission>>}){
 const r=submission.revision,navigate=useNavigate()
 const[start,setStart]=useState(malaysiaInput(r.starts_at)),[end,setEnd]=useState(malaysiaInput(r.ends_at)),[page,setPage]=useState(0)
 const [calendar,setCalendar]=useState(()=>r.venue_id?{venue:r.venue_id,date:malaysiaInput(r.starts_at).slice(0,10),revision:0}:null)
 const a=start===malaysiaInput(r.starts_at)?r.starts_at:malaysiaTimestamp(start),b=end===malaysiaInput(r.ends_at)?r.ends_at:malaysiaTimestamp(end)
 const load=useCallback((s:AbortSignal)=>a&&b&&Date.parse(b)>Date.parse(a)?getVenueOptions(r.id,a,b,null,eventPage(page),s):Promise.resolve(null),[r.id,a,b,page])
 const read=useAdminEventRead(userId,load,0,275)
 return <><article className="clubs-card"><h3>{r.title}</h3><p>Original request: {r.requested_venue||'Registered university venue'} · {malaysiaDate(r.starts_at)} – {malaysiaDate(r.ends_at)}</p><p>Required capacity: {r.capacity} · Expected attendance: {r.expected_attendance}</p></article>
 <CompactToolbar className="event-filters" aria-label="Alternative schedule"><label>Alternative start · Malaysia<input type="datetime-local" step="1" value={start} onChange={e=>{setStart(e.target.value);setPage(0)}}/></label><label>Alternative end · Malaysia<input type="datetime-local" step="1" value={end} onChange={e=>{setEnd(e.target.value);setPage(0)}}/></label></CompactToolbar>
 {(!a||!b||Date.parse(b)<=Date.parse(a))&&<p role="alert">Choose an ordered date and time range.</p>}{!read&&<p>Comparing university venues…</p>}{read?.error&&<p role="alert">{read.error}</p>}{read?.data===null&&<p>The calendar suggestion workflow requires the new venue reads and operating-hours policy update. No availability is assumed.</p>}
 {read?.data?.length===0&&<p>No enabled venues meet this Event's capacity requirements.</p>}
 <div className="venue-directory">{read?.data?.slice(0,eventPageSize).map(v=><article key={v.venue_id}><h3>{v.name}</h3><p>Capacity {v.capacity??'not specified'} · Preparation {v.preparation_minutes} min · Cleanup {v.cleanup_minutes} min</p><p>{!v.policy_enforced?'Operating-hours enforcement update required':v.available?'No confirmed CampusLink conflict':'Not eligible for this occupancy window'}</p><div className="clubs-actions"><button disabled={!a} onClick={()=>{if(a)setCalendar(previous=>({venue:v.venue_id,date:malaysiaInput(a).slice(0,10),revision:(previous?.revision??0)+1}))}}>Inspect Calendar</button><button disabled={!v.available||!v.policy_enforced||!a||!b||!withinVenueHours(a,b,v.preparation_minutes,v.cleanup_minutes)} onClick={()=>{if(!a||!b)return;navigate(`/clubs/admin/events/reviews?revision=${r.id}`,{state:{venueSuggestion:{actor:userId,revision:r.id,planVersion:submission.plan_version,venue:v.venue_id,start:a,end:b}}})}}>Use alternative</button></div></article>)}</div>
 {read?.data&&<EventPages page={page} more={read.data.length>eventPageSize} busy={!read} change={setPage}/>}
 <p>A suggestion does not reserve a room or approve an Event. Return to the review and explain the requested changes. External university availability must still be verified for approval.</p>
 {calendar&&<VenueCalendar userId={userId} venue={calendar.venue} inspection={calendar}/>}
 </>
}
