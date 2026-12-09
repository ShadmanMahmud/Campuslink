import { awaitingCommencement, paymentExplanation, PersonalAttendance } from './StudentEventComponents'
import {RefreshCw} from 'lucide-react'
import {IconButton} from '../../ui/CompactControls'
import './event-management.css'
import { EventPhotos } from './EventPhotos'
import { useCallback } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClubLoadError, ClubDateTime } from '../ClubComponents'
import RichPostText from '../RichPostText'
import { id } from './contracts'
import { eventId, type EventId } from './eventTypes'
import { eventActionAvailable } from './eventActions'
import { getEventDetails, getEventCapabilities } from './eventParticipationApi'
import { eventFee, audienceLabels } from './studentEventPresentation'
import { EventFeedback, EventSchedule, EventStatus } from './StudentEventComponents'
import useEventRead from './useEventRead'
import { useStudentEventAction, useStudentEventRefresh } from './useStudentEvents'

function Details({ userId, event, club }: { userId: string; event: EventId; club: string }) {
  const refresh = useStudentEventRefresh(userId)
  const action = useStudentEventAction(userId)
  const load = useCallback(async (signal: AbortSignal) => {
    const [details, caps] = await Promise.all([getEventDetails(event, signal), getEventCapabilities(event, signal)])
    if (details.club_id !== club) throw { code: '42501' }
    if (details.status !== caps.effective_status) throw { code: 'PT409' }
    return { details, caps }
  }, [event, club])
  const result = useEventRead(userId, load, refresh.revision)
  const current = result?.data
  const allowed = (name: Parameters<typeof eventActionAvailable>[1]) => eventActionAvailable(current?.caps, name, event)
  const disabled = action.busy || action.needsReload
  return <section className="event-student-page event-management-workspace" aria-labelledby="event-details-title">
    <nav className="clubs-actions" aria-label="Event navigation"><Link to={`/clubs/${club}/events`}>Back to Club Events</Link></nav>
    <h2 id="event-details-title">Event Details</h2>
    <EventFeedback action={action} />
    <IconButton label="Reload current state" disabled={action.busy} onClick={() => void action.reload(load)}><RefreshCw size={18} aria-hidden="true" /></IconButton>
    {!result && <p role="status">Loading Event details…</p>}
    {result?.error && <ClubLoadError message={result.error} retry={() => void action.reload(load)} />}
    {current && <article className="section-card clubs-card">
      <div className="clubs-card-heading"><h3>{current.details.title}</h3>{current.caps.waiting_to_start ? <span className="clubs-status">Awaiting commencement</span> : <EventStatus status={current.caps.effective_status} venueReclaimed={current.details.venue_reclaimed} />}</div>
      <p>{current.details.club_name}</p>
      {current.details.historical_details_unavailable ? <p>Historical arrangements are unavailable for your current access.</p> : <>
        <EventSchedule startsAt={current.details.starts_at} endsAt={current.details.ends_at} />
        <dl className="event-facts"><div><dt>Venue</dt><dd>{current.details.location}</dd></div><div><dt>Admission</dt><dd>{eventFee(current.details.fee_myr)}</dd></div></dl>
        {current.details.club_status !== 'active' && <p>Club activity is {current.details.club_status}. Existing attendance records are preserved.</p>}
        {!current.details.essential_only && <>
          <EventPhotos eventId={event} />
          {current.details.description && <RichPostText text={current.details.description} />}
          {current.details.audience && <p>Audience: {audienceLabels[current.details.audience]}</p>}
          {current.details.registration_mode && <p>{current.details.registration_mode === 'open' ? 'Free open registration' : 'Invitation-only registration'}</p>}
          <p>Capacity: {current.details.capacity} · Occupied: {current.details.occupied}. Availability is checked by CampusLink when you register.</p>
        </>}
      </>}
      {current.details.essential_only && <p>Only essential attendance or historical information is available. Restricted descriptions, audience and capacity information are not shown.</p>}
      {!current.details.historical_details_unavailable && current.details.fee_myr > 0 && <p>{paymentExplanation}</p>}
      <section className="event-registration-panel" aria-label="My Registration"><h4>My Registration</h4>{current.caps.registration_open !== undefined && <p>Registration {current.caps.registration_open ? 'open' : 'closed'}</p>}{current.caps.effective_status==='cancelled' && <p role="status">This Event is cancelled. Registration history is retained; new participation is unavailable.</p>}<p>Availability: {allowed('can_respond') ? 'You have a valid reserved invitation.' : allowed('can_register') ? 'Open registration is currently available to you.' : 'New open registration is not currently available to you.'}</p>
      {current.caps.registration_status && <p>Registration record: <strong>{current.caps.registration_status}</strong>. Event status: {current.caps.effective_status}.</p>}
      {current.caps.waiting_to_start && <p role="status">{awaitingCommencement}</p>}
      <PersonalAttendance status={current.caps.attendance} />
      {current.caps.pending_invitation_expires_at && <p>Account-bound invitation · Expires <ClubDateTime value={current.caps.pending_invitation_expires_at} /> (Malaysia time).</p>}
      <div className="clubs-actions">
        {allowed('can_register') && <button type="button" className="auth-button" disabled={disabled} onClick={() => void action.run(event, { kind: 'register' })}>Register for Event</button>}
        {allowed('can_respond') && current.caps.pending_invitation_id && <>
          <button type="button" className="auth-button" disabled={disabled || current.caps.can_accept_invitation === false} onClick={() => void action.run(event, { kind: 'accept', invitation: current.caps.pending_invitation_id! })}>Accept Event Invitation</button>
          <button type="button" className="clubs-secondary" disabled={disabled} onClick={() => void action.run(event, { kind: 'decline', invitation: current.caps.pending_invitation_id! })}>Decline Event Invitation</button>
        </>}
        {allowed('can_withdraw') && current.caps.confirmed_registration_id && <button type="button" className="clubs-secondary" disabled={disabled} onClick={() => void action.run(event, { kind: 'withdraw', registration: current.caps.confirmed_registration_id! })}>Withdraw registration</button>}
      </div>
      </section>
      {(current.caps.is_current_organizer || current.caps.can_view_invitations || current.caps.can_view_participants || current.caps.is_current_leader) && <Link className="clubs-secondary" to={`/clubs/${club}/events/${event}/manage`}>Manage Event</Link>}


    </article>}
  </section>
}
export default function EventDetailsPage({ userId }: { userId: string }) {
  const { eventId: selectedEvent = '', clubId = '' } = useParams()
  let event: EventId; let club: string
  try { event = eventId(selectedEvent); club = id('club')(clubId) } catch { return <p role="alert">This Event link is unavailable. <Link to="/clubs/events">Explore Club Events</Link></p> }
  return <Details key={`${userId}:${event}:${club}`} userId={userId} event={event} club={club} />
}
