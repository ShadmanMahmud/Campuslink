import { useCallback, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Plus, RefreshCw } from 'lucide-react'
import { CompactPages, CompactToolbar, IconButton } from '../../ui/CompactControls'
import { StatusBadge } from '../../ui/InteractionControls'
import { ManagementRecord } from '../../ui/ManagementRecord'
import useClubRefresh from '../useClubRefresh'
import { saveVenue } from './eventArrangementsApi'
import { useAdminEventRead, useAdminEventWrite } from './useAdminEvent'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { EventPages } from './StudentEventComponents'
import { getHoursConflicts, getVenueBooking, getVenueDetail, getVenueDirectory } from './venueCalendarApi'
import { getVenueBuffers } from './venueBuffersApi'
import { venueSaveError } from './venueErrors'
import VenueEditor from './VenueEditorForm'
import VenueBufferSettings from './VenueBufferSettings'
import VenueCalendar from './VenueCalendar'
import UnassignedVenueRequests from './UnassignedVenueRequests'
const base='/clubs/admin/event-venues'
export default function AdminEventVenues({userId}:{userId:string}) {
 const {pathname}=useLocation(),{venueId,bookingId}=useParams()
 const view=pathname.endsWith('/unassigned')?'unassigned':pathname.endsWith('/new')?'new':pathname.endsWith('/all')?'all':bookingId?'booking':pathname.endsWith('/scheduling')?'scheduling':pathname.endsWith('/edit')?'edit':pathname.endsWith('/history')?'history':pathname.endsWith('/bookings')?'bookings':venueId?'overview':'home'
 return <VenuePage key={`${userId}:${pathname}`} userId={userId} view={view} venue={venueId} booking={bookingId}/>
}
function VenuePage({userId,view,venue,booking}:{userId:string;view:string;venue?:string;booking?:string}) {
 const focus=useClubRefresh(),navigate=useNavigate(),location=useLocation()
 const [revision,setRevision]=useState(0)
 const refresh=()=>setRevision(n=>n+1)
 const load=useCallback((signal:AbortSignal)=>venue?getVenueDetail(venue,signal):Promise.resolve(null),[venue])
 const detail=useAdminEventRead(userId,load,focus.revision+revision,0,true)
 const write=useAdminEventWrite(refresh,venueSaveError)
 const data=!write.revoked?detail?.data:undefined
 const feedback=location.state?.venueSaved===userId
 if(!detail)return <p role="status">Checking administrator venue access…</p>
 if(detail.error||write.revoked)return <section><p role="alert">{detail.error||write.error||'Administrator access is unavailable.'}</p><button onClick={refresh}>Retry venue access</button></section>
 if(view==='home'||view==='all')return <section className="event-student-page admin-venue-directory">
   <header className="admin-page-heading"><h2>{view==='all'?'All University Venues':'University Venues'}</h2></header><Directory userId={userId}/>
 </section>
 return <section className="event-student-page"><nav className="club-breadcrumb" aria-label="Venue breadcrumbs"><Link to={base}>University Venues</Link>{data&&<> / <Link to={`${base}/${data.venue.venue_id}`}>{data.venue.name}</Link></>}</nav>
 <header className="admin-page-heading"><h2>{view==='new'?'Create Venue':view==='unassigned'?'Unassigned Venue Requests':data?`${data.venue.name}${view==='overview'?'':view==='edit'?' · Edit':view==='scheduling'?' · Scheduling & Turnaround':view==='history'?' · Booking History':view==='booking'?' · Booking Details':' · Bookings'}`:'University Venue'}</h2></header>
 {feedback&&data&&<p role="status">Venue saved.</p>}{write.notice&&<p role="status">{write.notice}</p>}{write.error&&<p role="alert">{write.error} No automatic retry was made.</p>}
 {view==='unassigned'?<UnassignedVenueRequests userId={userId}/>:view==='new'?<VenueEditor venue={null} busy={write.busy||write.blocked} cancel={()=>navigate(base)} save={input=>void write.run(()=>saveVenue(null,null,input),id=>navigate(`${base}/${id}`,{state:{venueSaved:userId}}))}/>:<>
 {!detail&&<p role="status">Loading venue…</p>}{detail?.error&&<p role="alert">{detail.error}</p>}
 {data&&<>
 {view==='overview'?<><dl className="admin-review-detail-grid venue-overview"><div><dt>Maximum capacity</dt><dd>{data.venue.capacity??'Not specified'}</dd></div><div><dt>Booking requests</dt><dd>{data.venue.enabled?'Enabled':'Disabled'}</dd></div><div><dt>Operating hours · Malaysia</dt><dd>08:00–midnight</dd><small>{data.policy?.enforced?'Enforced for new occupancy windows':'Backend policy update required; existing approvals are not changed'}</small></div></dl><BufferSummary userId={userId} venue={data.venue.venue_id} revision={revision+focus.revision}/><div className="venue-landing-actions"><Link to={`${base}/${venue}/edit`}>Edit Venue</Link><Link to={`${base}/${venue}/scheduling`}>Scheduling &amp; Turnaround</Link><Link to={`${base}/${venue}/bookings`}>View Bookings</Link></div><LegacyConflicts userId={userId} venue={data.venue.venue_id}/></>:view==='edit'?<VenueEditor key={data.venue.version} venue={data.venue} busy={write.busy||write.blocked} cancel={()=>navigate(`${base}/${venue}`)} save={input=>void write.run(()=>saveVenue(data.venue.venue_id,data.venue.version,input),()=>navigate(`${base}/${venue}`,{state:{venueSaved:userId}}))}/>:view==='scheduling'?<VenueBufferSettings userId={userId} venue={data.venue} revision={focus.revision+revision} starting={()=>write.setNotice('')} saved={()=>{write.setNotice('Scheduling & turnaround settings saved.');refresh()}} close={()=>navigate(`${base}/${venue}`)}/>:view==='booking'&&booking?<Booking userId={userId} booking={booking} venue={data.venue.venue_id}/>:<><div className="clubs-actions"><Link to={`${base}/${venue}/bookings`}>Current Calendar</Link><Link to={`${base}/${venue}/bookings/history`}>Booking History</Link></div><VenueCalendar userId={userId} venue={data.venue.venue_id} history={view==='history'}/></>}
 </>}
 </>}
 {write.blocked&&<button onClick={()=>{write.acknowledge();refresh()}}>Refresh and recheck venue</button>}
 </section>
}
function Directory({userId}:{userId:string}) {
 const [search,setSearch]=useState(''),[page,setPage]=useState(0),focus=useClubRefresh()
 const load=useCallback((signal:AbortSignal)=>getVenueDirectory(search,eventPage(page),signal),[search,page])
 const read=useAdminEventRead(userId,load,focus.revision,275)
 return <><CompactToolbar className="management-toolbar" aria-label="Venue directory controls">
 <input aria-label="Search venue names" placeholder="Search venues" type="search" maxLength={160} value={search} onChange={event=>{setSearch(event.target.value);setPage(0)}}/>
 <IconButton label="Refresh Venues" onClick={focus.refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton>
 <Link className="cl-button" data-variant="ghost" to={`${base}/unassigned`}>Unassigned Venue Requests</Link>
 <Link className="cl-icon-button activity-icon-button venue-create-action" to={`${base}/new`} aria-label="Create Venue" title="Create Venue"><Plus size={17} aria-hidden="true" /></Link></CompactToolbar>
 {!read&&<p role="status">Loading venues…</p>}{read?.error&&<p role="alert">{read.error}</p>}{read?.data&&!read.data.searchSupported&&<p>Server-side search requires the new venue read update. The existing directory remains available without search.</p>}
 {read?.data?.rows.length===0&&<p>{search?'No results available for this search.':'No university venues yet. Create a venue to get started.'}</p>}
 <div className="management-record-list">{read?.data?.rows.slice(0,eventPageSize).map(v=><ManagementRecord key={v.venue_id} title={v.name} to={`${base}/${v.venue_id}`}
   meta={`Capacity ${v.capacity??'not specified'}`}
   status={<StatusBadge state={v.enabled?'enabled':'disabled'} tone={v.enabled?'success':'neutral'}>{v.enabled?'Requests enabled':'Requests disabled'}</StatusBadge>} />)}</div>
 {read?.data&&<CompactPages label="Venue directory pages" page={page} more={read.data.rows.length>eventPageSize} busy={!read} change={setPage}/>}</>
}
function BufferSummary({userId,venue,revision}:{userId:string;venue:string;revision:number}){const load=useCallback((s:AbortSignal)=>getVenueBuffers(venue,s),[venue]);const read=useAdminEventRead(userId,load,revision);return <section><h3>Scheduling buffers</h3>{!read?<p>Loading settings…</p>:read.error?<p role="alert">{read.error}</p>:read.data?<p>Preparation {read.data.preparation_minutes} minutes · Cleanup {read.data.cleanup_minutes} minutes</p>:<p>Scheduling settings are unavailable.</p>}</section>}
function LegacyConflicts({userId,venue}:{userId:string;venue:string}){const[page,setPage]=useState(0);const load=useCallback((s:AbortSignal)=>getHoursConflicts(venue,eventPage(page),s),[venue,page]);const read=useAdminEventRead(userId,load,0);return <section><h3>Operating-hours review</h3>{read?.error&&<p role="alert">{read.error}</p>}{read?.data===null&&<p>Legacy booking review requires the operating-hours update.</p>}{read?.data?.length===0&&<p>No active legacy bookings outside the policy on this page.</p>}{read?.data?.slice(0,eventPageSize).map(b=><p key={b.booking_id}><Link to={`${base}/${venue}/bookings/${b.booking_id}`}>{b.title}</Link> — existing approval retained; review required.</p>)}{read?.data&&(page>0||read.data.length>eventPageSize)&&<EventPages page={page} more={read.data.length>eventPageSize} busy={!read} change={setPage}/>}</section>}
function Booking({userId,booking,venue}:{userId:string;booking:string;venue:string}){const load=useCallback((s:AbortSignal)=>getVenueBooking(booking,s),[booking]);const read=useAdminEventRead(userId,load,0);const b=read?.data;return <>{!read&&<p>Loading booking…</p>}{read?.error&&<p role="alert">{read.error}</p>}{b===null&&<p>Booking inspection requires the calendar read update.</p>}{b&&b.venue_id===venue&&<article className="clubs-card"><h3>{b.title}</h3><p>{b.club_name} · Booking {b.state}</p><p>{malaysiaDate(b.starts_at)} – {malaysiaDate(b.ends_at)}</p><p>Attendance {b.expected_attendance} · Capacity {b.capacity}</p><p>Preparation {b.preparation_minutes} min · Cleanup {b.cleanup_minutes} min</p>{!b.within_hours&&<p role="status">Legacy occupancy is outside the operating-hours policy. Its history has not been changed.</p>}<Link to={`/clubs/admin/events/plans/${b.plan_id}`}>Manage Event</Link></article>}</>}
