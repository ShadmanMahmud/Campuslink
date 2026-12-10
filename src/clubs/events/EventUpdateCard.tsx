import {CalendarClock, CircleCheck, CircleX, PauseCircle, PlayCircle, Bell} from 'lucide-react'
import {Link} from 'react-router-dom'
import type {getEventNotifications} from './eventLifecycleApi'
import {eventLink} from './studentEventPresentation'
import {EventStatus} from './StudentEventComponents'
import './event-updates.css'

type Notification=Awaited<ReturnType<typeof getEventNotifications>>[number]
const kinds={active:['Event active',Bell],frozen:['Event frozen',PauseCircle],resumed:['Event resumed',PlayCircle],cancelled:['Event cancelled',CircleX],completed:['Event completed',CircleCheck],arrangements_changed:['Event arrangements changed',CalendarClock],club_paused:['Club activity paused',PauseCircle],club_resumed:['Club activity resumed',PlayCircle],venue_reclaimed:['Venue reclaimed',PauseCircle]} as const
export default function EventUpdateCard({notification}:{notification:Notification}){
 const [label,Icon]=kinds[notification.status]
 const date=new Intl.DateTimeFormat('en-MY',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kuala_Lumpur'}).format(new Date(notification.effective_at))
 return <article className="clubs-card event-update-card" data-kind={notification.status} aria-label={label}>
  <div className="event-update-type"><span className="event-update-icon"><Icon size={18} aria-hidden="true"/></span><strong>{label}</strong><time dateTime={notification.effective_at} title="Malaysia time (Asia/Kuala_Lumpur)">{date} MYT</time></div>
  <h3>{notification.event.current_status_unavailable ? notification.event.title : <Link to={eventLink(notification.event)} aria-label={`Event Details: ${notification.event.title}`}>{notification.event.title}</Link>}</h3>
  <p className="event-update-club">{notification.event.club_name}</p>
  <p className="event-update-notice">{notification.notice}</p>
  {!notification.event.current_status_unavailable && <div className="event-update-current"><span>Current Event status</span><EventStatus status={notification.event.status} venueReclaimed={notification.event.venue_reclaimed}/></div>}
 </article>
}
