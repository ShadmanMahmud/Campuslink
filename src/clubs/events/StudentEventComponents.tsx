import { StatusBadge } from '../../ui/InteractionControls'
import { CompactPages } from '../../ui/CompactControls'
import { CircleX, PauseCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ClubDateTime } from '../ClubComponents'
import type { EventDetails, LifecycleState } from './eventTypes'
import { eventFee, eventLink, malaysiaRangeEnd, statusLabels } from './studentEventPresentation'

export const paymentExplanation = 'Payment arrangements are handled by the Event organizers outside CampusLink. Registration does not confirm that payment has been received.'
export const awaitingCommencement = 'Awaiting Event commencement. Registration will become available when the organizer starts the Event, if enabled.'
const attendanceLabels = { attended: 'Attended', corrected: 'Attendance record corrected', not_checked_in: 'Not checked in', not_tracked: 'Attendance not tracked' } as const
export function PersonalAttendance({ status }: { status?: keyof typeof attendanceLabels | null }) {
  if (!status) return null
  return <p>Attendance: {attendanceLabels[status]}{status === 'not_checked_in' && ' · Tracking may be incomplete.'}</p>
}

export function EventStatus({ status, venueReclaimed, waiting }: { status: LifecycleState; venueReclaimed?: boolean; waiting?: boolean }) {
  const tone = status === 'frozen' ? 'warning' : status === 'cancelled' ? 'error' : status === 'started' ? 'success' : 'info'
  return <StatusBadge state={status} tone={tone}>
    {waiting && status === 'active' ? 'Awaiting commencement' :
      venueReclaimed && status === 'frozen' ? 'Frozen · Venue Reassignment Required' : statusLabels[status]}
  </StatusBadge>
}

export function EventPages({ page, more, busy, change }: { page: number; more: boolean; busy?: boolean; change: (page: number) => void }) {
  return <CompactPages label="Event page navigation" {...{page,more,busy,change}} />
}

export function EventHoldNotice({ status, children }: { status: 'frozen' | 'cancelled'; children: ReactNode }) {
  const Icon = status === 'frozen' ? PauseCircle : CircleX
  return <aside className="event-hold-notice" data-state={status} aria-label={status === 'frozen' ? 'Event on hold' : 'Event cancelled'}>
    <Icon size={18} aria-hidden="true" />
    <div><strong>{status === 'frozen' ? 'This Event is temporarily on hold.' : 'This Event is cancelled.'}</strong><div>{children}</div></div>
  </aside>
}

export function EventFeedback({ action }: { action: { busy: boolean; notice: string; error: string; needsReload: boolean } }) {
  return <>
    {action.busy && <p role="status">Checking current Event information…</p>}
    {action.notice && <p className="profile-success" role="status">{action.notice}</p>}
    {action.error && <p className="auth-error" role="alert">{action.error}</p>}
    {action.needsReload && <p>No action will be retried automatically. Use Reload current state to check what happened.</p>}
  </>
}

export function EventSchedule({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  return <p><ClubDateTime value={startsAt} /> – <time dateTime={endsAt}>{malaysiaRangeEnd(startsAt, endsAt)}</time><small className="event-time-zone">Malaysia time</small></p>
}

export function EssentialEventSummary({ event, compact = false }: { event: EventDetails; compact?: boolean }) {
  return <>
    <div className="clubs-card-heading">{!compact && <h3><Link to={eventLink(event)}>{event.title}</Link></h3>}<EventStatus status={event.status} venueReclaimed={event.venue_reclaimed} /></div>
    {!compact && <p>{event.club_name}</p>}
    {event.historical_details_unavailable ? <p>Historical arrangements are unavailable for your current access.</p> : <>
      <EventSchedule startsAt={event.starts_at} endsAt={event.ends_at} />
      <p>Location: {event.location} · Admission: {eventFee(event.fee_myr)}</p>
      {event.club_status !== 'active' && <p>Club activity is {event.club_status}. Existing participation records are preserved.</p>}
    </>}
    {event.essential_only && <p>Only essential attendance or historical information is available. Restricted Event content is not shown.</p>}
  </>
}
