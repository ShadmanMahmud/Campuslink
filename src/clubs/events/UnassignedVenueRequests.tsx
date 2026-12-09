import {useCallback,useState} from 'react'
import {Link} from 'react-router-dom'
import useClubRefresh from '../useClubRefresh'
import {useAdminEventRead} from './useAdminEvent'
import {getUnassignedVenueRequests} from './venueCalendarApi'
import {malaysiaToday,shiftDate} from './venueCalendarDates'
import {malaysiaTimestamp} from './arrangementPresentation'
import {eventPage,eventPageSize,malaysiaDate} from './studentEventPresentation'
import {EventPages} from './StudentEventComponents'

export default function UnassignedVenueRequests({userId}:{userId:string}){
 const [search,setSearch]=useState(''),[from,setFrom]=useState(malaysiaToday),[through,setThrough]=useState(()=>shiftDate(malaysiaToday(),6)),[page,setPage]=useState(0)
 const focus=useClubRefresh()
 const start=malaysiaTimestamp(`${from}T00:00`)
 const end=/^\d{4}-\d{2}-\d{2}$/.test(through)&&Number.isFinite(Date.parse(through))?malaysiaTimestamp(`${shiftDate(through,1)}T00:00`):null
 const valid=!!start&&!!end&&Date.parse(end)>Date.parse(start)&&Date.parse(end)-Date.parse(start)<=42*86400000
 const load=useCallback((signal:AbortSignal)=>valid&&start&&end?getUnassignedVenueRequests(start,end,search,eventPage(page),signal):Promise.resolve(null),[valid,start,end,search,page])
 const read=useAdminEventRead(userId,load,focus.revision,275)
 return <section aria-label="Unassigned Venue Requests">
  <p>Typed venue requests awaiting administrator resolution. These requests have no assigned venue and do not reserve capacity.</p>
  <div className="event-filters">
   <label>Search requested venue<input type="search" maxLength={300} value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
   <label>From date · Malaysia<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(0)}}/></label>
   <label>Through date · Malaysia<input type="date" value={through} onChange={e=>{setThrough(e.target.value);setPage(0)}}/></label>
   <button type="button" onClick={focus.refresh}>Refresh Requests</button>
  </div>
  {!valid?<p role="alert">Choose an ordered date range of up to 42 days, inclusive.</p>:<>
   {!read&&<p role="status">Loading unassigned requests…</p>}
   {read?.error&&<p role="alert">{read.error}</p>}
   {read?.data===null&&<p role="status">Unassigned Venue Requests is unavailable until the venue calendar database update is installed. No request data is assumed.</p>}
   {read?.data?.length===0&&<p>{page>0?'No further unassigned requests on this page.':'No pending unassigned venue requests match these dates and search.'}</p>}
   <div className="clubs-list">{read?.data?.slice(0,eventPageSize).map(r=><article className="clubs-card" key={r.revision_id}>
    <div className="clubs-actions"><h3>{r.title}</h3><span className="clubs-status">Unassigned</span></div>
    <p>{r.club_name}</p><p>Requested venue: <strong>{r.requested_venue}</strong></p>
    <p>{malaysiaDate(r.starts_at)} – {malaysiaDate(r.ends_at)} · Malaysia time</p>
    <p>Capacity {r.capacity} · Expected attendance {r.expected_attendance}</p>
    <Link className="clubs-secondary" to={`/clubs/admin/events/reviews?revision=${r.revision_id}`}>Review Request</Link>
   </article>)}</div>
   {read?.data&&(page>0||read.data.length>0)&&<EventPages page={page} more={read.data.length>eventPageSize} busy={!read} change={setPage}/>}
  </>}
 </section>
}
