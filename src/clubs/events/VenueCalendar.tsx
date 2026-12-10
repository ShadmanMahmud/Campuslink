import {ChevronLeft,ChevronRight,RefreshCw} from 'lucide-react'
import {ActionButton} from '../../ui/InteractionControls'
import {CompactToolbar,IconButton} from '../../ui/CompactControls'
import {useCallback,useState} from 'react'
import {Link} from 'react-router-dom'
import useClubRefresh from '../useClubRefresh'
import {useAdminEventRead} from './useAdminEvent'
import {getVenueCalendar,type VenueCalendarEntry} from './venueCalendarApi'
import {calendarRange,malaysiaToday,moveCalendar,type CalendarView} from './venueCalendarDates'
import {malaysiaDate} from './studentEventPresentation'
const entryLabel=(e:VenueCalendarEntry)=>e.kind==='booking'&&e.state!=='active'?'Historical booking':labels[e.kind]
const labels={booking:'Confirmed booking',request:'Pending request',preparation:'Preparation',cleanup:'Cleanup'}
const localDay=(value:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value))
const localMinute=(value:string)=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)).split(':').map(Number);return p[0]*60+p[1]}
function destination(venue:string,e:VenueCalendarEntry){return e.booking_id?`/clubs/admin/event-venues/${venue}/bookings/${e.booking_id}`:e.event_id?`/clubs/admin/events/requests/${e.entry_id}`:`/clubs/admin/events/reviews?revision=${e.revision_id}`}
export default function VenueCalendar({userId,venue,history=false,inspection}:{userId:string;venue:string;history?:boolean;inspection?:{date:string;revision:number}}){
 const [selection,setSelection]=useState<{inspection:typeof inspection;date:string;page:number}>(()=>({inspection,date:inspection?.date??malaysiaToday(),page:0}))
 const [view,setView]=useState<CalendarView>('week'),focus=useClubRefresh()
 // A new inspection changes venue/date without remounting and losing the view.
 const date=selection.inspection===inspection?selection.date:inspection?.date??selection.date
 const page=selection.inspection===inspection?selection.page:0
 const setPage=(update:number|((previous:number)=>number))=>setSelection({inspection,date,page:typeof update==='function'?update(page):update})
 const range=calendarRange(date,view)
 const load=useCallback((signal:AbortSignal)=>getVenueCalendar(venue,range.start,range.end,history,{limit:50,offset:page*50},signal),[venue,range.start,range.end,history,page])
 const read=useAdminEventRead(userId,load,focus.revision+(inspection?.revision??0))
 const entries=read?.data
 const setDate=(value:string)=>setSelection({inspection,date:value,page:0})
 const changeDate=(value:string)=>{if(/^\d{4}-\d{2}-\d{2}$/.test(value))setDate(value)}
 return <section className="venue-calendar-page">
 <CompactToolbar className="venue-calendar-toolbar" aria-label="Venue calendar controls">
   <div className="venue-period-controls">
     <IconButton label="Previous calendar period" onClick={()=>changeDate(moveCalendar(date,view,-1))}><ChevronLeft size={17} aria-hidden="true"/></IconButton>
     <ActionButton variant="ghost" onClick={()=>changeDate(malaysiaToday())}>Today</ActionButton>
     <IconButton label="Next calendar period" onClick={()=>changeDate(moveCalendar(date,view,1))}><ChevronRight size={17} aria-hidden="true"/></IconButton>
   </div>
   <div className="venue-date-controls">
     <input aria-label="Selected date" type="date" value={date} onChange={e=>changeDate(e.target.value)}/>
     <select aria-label="Calendar view" value={view} onChange={e=>{setView(e.target.value as CalendarView);setPage(0)}}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select>
     <IconButton label="Refresh calendar" onClick={focus.refresh}><RefreshCw size={17} aria-hidden="true"/></IconButton>
   </div>
 </CompactToolbar>
 <p className="venue-calendar-zone">Asia/Kuala_Lumpur · CampusLink records only. Unbooked space is not verified university availability.</p>
 {!read&&<p role="status">Loading calendar…</p>}{read?.error&&<p role="alert">{read.error}</p>}{entries===null&&<p role="status">The venue calendar requires the new calendar read update. No booking or availability data has been invented.</p>}
 {entries&&<><div className="venue-calendar-legend">{Object.entries(labels).map(([key,label])=><span key={key} data-kind={key}>{label}</span>)}{page===0&&entries.length<50&&<span className="venue-unbooked">Unbooked CampusLink time*</span>}</div>
 {(page>0||entries.length===50)&&<p role="status">This calendar has additional pages. Empty spaces on a partial page must not be interpreted as availability.</p>}
 {entries.length===0&&<p>No CampusLink {history?'historical bookings':'bookings or registered-venue requests'} in this period.</p>}
 {history?<div className="clubs-list">{entries.map(e=><article className="clubs-card" key={e.entry_id}><Link to={destination(venue,e)}>{e.title}</Link><p>{malaysiaDate(e.starts_at)} – {malaysiaDate(e.ends_at)} · {e.state}</p></article>)}</div>:view==='month'?<div className="venue-month-scroll" tabIndex={0} aria-label="Scrollable monthly venue schedule"><div className="venue-calendar-month" role="grid" aria-label="Monthly venue schedule">{range.days.map(day=><section role="gridcell" key={day}><button onClick={()=>{setDate(day);setView('day')}} aria-label={`Open ${day}`}>{day.slice(8)}</button>{entries.filter(e=>localDay(e.starts_at)<=day&&localDay(e.ends_at)>=day).map(e=><Link key={`${e.kind}:${e.entry_id}`} data-kind={e.kind} to={destination(venue,e)} title={`${entryLabel(e)}: ${e.title}`}>{entryLabel(e)} · {e.title}</Link>)}</section>)}</div></div>:<div className="venue-calendar-scroll" tabIndex={0} aria-label="Scrollable venue timetable"><div className="venue-timetable" style={{gridTemplateColumns:`3.5rem repeat(${range.days.length},minmax(9rem,1fr))`}}><div className="venue-hour-column"><strong>MYT</strong>{Array.from({length:16},(_,n)=><span key={n}>{String(n+8).padStart(2,'0')}:00</span>)}</div>{range.days.map(day=>{
 const daily=entries.filter(e=>localDay(e.starts_at)<=day&&localDay(e.ends_at)>=day)
 const spans=daily.map(e=>({e,start:localDay(e.starts_at)<day?0:localMinute(e.starts_at),end:localDay(e.ends_at)>day?1440:localMinute(e.ends_at)})).filter(x=>x.end>x.start)
 const lanes:number[]=[];const positioned=spans.filter(x=>x.end>480).sort((a,b)=>a.start-b.start).map(x=>{let lane=lanes.findIndex(end=>end<=x.start);if(lane<0)lane=lanes.length;lanes[lane]=x.end;return{...x,lane}})
 return <section className="venue-day-column" key={day}><button className="venue-day-header" onClick={()=>{setDate(day);setView('day')}}>{new Intl.DateTimeFormat('en-MY',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00Z'))}</button>{spans.some(x=>x.start<480)&&<p className="venue-legacy-warning">Includes occupancy outside the proposed hours. Inspect booking details.</p>}<div className="venue-day-track">{positioned.map(({e,start,end,lane})=><Link key={`${e.kind}:${e.entry_id}`} data-kind={e.kind} className="venue-time-entry" to={destination(venue,e)} style={{top:Math.max(0,start-480),height:Math.max(28,Math.min(end,1440)-Math.max(start,480)),left:`${lane/lanes.length*100}%`,width:`${100/lanes.length}%`}} title={`${entryLabel(e)}: ${e.title} · ${malaysiaDate(e.starts_at)} – ${malaysiaDate(e.ends_at)}`}><strong>{entryLabel(e)}</strong><span>{e.title}</span><small>{e.club_name}</small></Link>)}</div></section>
 })}</div></div>}
 {(page>0||entries.length===50)&&<nav className="clubs-actions" aria-label="Calendar record pages"><button disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous records</button><span>Page {page+1}</span><button disabled={entries.length<50} onClick={()=>setPage(p=>p+1)}>More records</button></nav>}
 </>}
 </section>
}
