import { CalendarDays, Clock3, MapPin } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EventPhotos } from './EventPhotos'
import { EventStatus } from './StudentEventComponents'
import { eventFee, eventLink } from './studentEventPresentation'
import type { EventDetails, LifecycleState } from './eventTypes'
import './student-events.css'

const locale = { timeZone: 'Asia/Kuala_Lumpur' } as const
const day = new Intl.DateTimeFormat('en-MY', { ...locale, day: 'numeric' })
const month = new Intl.DateTimeFormat('en-MY', { ...locale, month: 'short' })
const date = new Intl.DateTimeFormat('en-MY', { ...locale, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-MY', { ...locale, hour: 'numeric', minute: '2-digit' })
const calendarDay = new Intl.DateTimeFormat('en-CA', { ...locale, dateStyle: 'short' })

export function EventTiming({ starts, ends }: { starts: string; ends: string }) {
  const from = new Date(starts), to = new Date(ends)
  const sameDay = calendarDay.format(from) === calendarDay.format(to)
  return <>
    <p><CalendarDays size={15} aria-hidden="true" /><time dateTime={starts}>{date.format(from)}</time></p>
    <p><Clock3 size={15} aria-hidden="true" /><span>
      <time dateTime={starts}>{time.format(from)}</time>–<time dateTime={ends}>{sameDay ? time.format(to) : `${date.format(to)}, ${time.format(to)}`}</time> <abbr title="Malaysia time">MYT</abbr>
    </span></p>
  </>
}

type CardEvent = Pick<EventDetails, 'event_id' | 'club_id' | 'title' | 'club_name'> & {
  starts_at?: string; ends_at?: string; location?: string; fee_myr?: number
}

export function StudentEventCard({ event, status, waiting, venueReclaimed, photo = true, hideUpcoming = false, secondary, children }: {
  event: CardEvent; status: LifecycleState; waiting?: boolean; venueReclaimed?: boolean
  photo?: boolean; hideUpcoming?: boolean; secondary?: ReactNode; children?: ReactNode
}) {
  return <article className="student-event-card">
    <div className="student-event-card-cover">
      <EventPhotos eventId={event.event_id} coverOnly editorial allowPhoto={photo} />
      {event.starts_at && <div className="student-event-date" aria-hidden="true">
        <strong>{day.format(new Date(event.starts_at))}</strong><span>{month.format(new Date(event.starts_at))}</span>
      </div>}
    </div>
    <div className="student-event-card-body">
      <div className="student-event-card-heading">
        <h3><Link to={eventLink(event)}>{event.title}</Link></h3>
        <p>{event.club_name}</p>
      </div>
      <div className="student-event-badges">
        {(!hideUpcoming || status !== 'active' || waiting) && <EventStatus status={status} waiting={waiting} venueReclaimed={venueReclaimed} />}
        {secondary}
      </div>
      <div className="student-event-card-facts">
        {event.starts_at && event.ends_at && <EventTiming starts={event.starts_at} ends={event.ends_at} />}
        {event.location && <p className="student-event-venue"><MapPin size={15} aria-hidden="true" /><span>{event.location}</span></p>}
        {event.fee_myr !== undefined && <p className="student-event-admission"><span>Admission</span><strong>{eventFee(event.fee_myr)}</strong></p>}
      </div>
      {children && <div className="student-event-card-extra">{children}</div>}
    </div>
  </article>
}
