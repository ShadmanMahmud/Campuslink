import { ArrowLeft, RefreshCw } from 'lucide-react'
import { IconButton } from '../../ui/CompactControls'
import { ResultState, StatusBadge } from '../../ui/InteractionControls'
import { EventPhotos } from './EventPhotos'
import { useCallback } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClubDateTime } from '../ClubComponents'
import RichPostText from '../RichPostText'
import { id } from './contracts'
import { eventId, type EventId } from './eventTypes'
import { eventActionAvailable } from './eventActions'
import { getEventDetails, getEventCapabilities } from './eventParticipationApi'
import { eventFee, audienceLabels } from './studentEventPresentation'
import { awaitingCommencement, EventFeedback, EventHoldNotice, EventStatus, paymentExplanation, PersonalAttendance } from './StudentEventComponents'
import { EventTiming } from './StudentEventCard'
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
  const status = current?.caps.effective_status
  const cancelled = status === 'cancelled'
  const hasPersonalRecord = !!(current?.caps.registration_status || current?.caps.attendance)
  return <section className="event-student-page student-event-details" aria-labelledby="event-details-title">
    <header className="student-event-detail-tools">
      <nav aria-label="Event navigation"><Link to={`/clubs/${club}/events`}><ArrowLeft size={16} aria-hidden="true" />Back to Club Events</Link></nav>
      <IconButton label="Reload current state" disabled={action.busy} onClick={() => void action.reload(load)}><RefreshCw size={16} aria-hidden="true" /></IconButton>
    </header>
    <EventFeedback action={action} />
    {!current && <h2 id="event-details-title">Event Details</h2>}
    {!result && <ResultState kind="loading">Loading Event details…</ResultState>}
    {result?.error && <ResultState kind="error" retry={() => void action.reload(load)}>{result.error}</ResultState>}
    {current && <>
      <article className="student-event-identity" data-media={!current.details.essential_only || undefined} data-lifecycle={status}>
        <div className="student-event-identity-copy">
          <EventStatus status={current.caps.effective_status} venueReclaimed={current.details.venue_reclaimed} waiting={current.caps.waiting_to_start} />
          <h2 id="event-details-title">{current.details.title}</h2>
          <p><Link to={`/clubs/${club}`}>{current.details.club_name}</Link></p>
          {status === 'frozen' && <EventHoldNotice status="frozen">Wait for an Event update before making plans to attend.</EventHoldNotice>}
          {cancelled && <EventHoldNotice status="cancelled">
            {!current.details.historical_details_unavailable && current.details.effective_cancelled_at && <p>Cancelled <ClubDateTime value={current.details.effective_cancelled_at} /> (Malaysia time).</p>}
            {hasPersonalRecord && <p>Your participation history is retained.</p>}
          </EventHoldNotice>}
          {current.details.historical_details_unavailable ? <p>Historical arrangements are unavailable for your current access.</p> : <>
            <div className="student-event-card-facts"><EventTiming starts={current.details.starts_at} ends={current.details.ends_at} /></div>
            <dl className="student-event-detail-facts"><div><dt>Venue</dt><dd>{current.details.location}</dd></div><div><dt>Admission</dt><dd>{eventFee(current.details.fee_myr)}</dd></div></dl>
            {current.details.club_status !== 'active' && <p>Club activity is {current.details.club_status}.</p>}
          </>}
        </div>
        {!cancelled && <section className="student-event-panel student-event-registration" aria-label="My Registration"><h3>{status === 'completed' ? 'My Participation' : 'My Registration'}</h3>
          <div className="student-event-badges">
            {current.caps.registration_status && <StatusBadge state={current.caps.registration_status} tone={current.caps.registration_status === 'confirmed' ? 'success' : 'neutral'}>Registration record: {current.caps.registration_status}</StatusBadge>}
            {current.caps.pending_invitation_id && <StatusBadge state="invited" tone="warning">Invited</StatusBadge>}
            {status !== 'frozen' && status !== 'completed' && !current.caps.registration_status && !current.caps.pending_invitation_id && current.caps.registration_open !== undefined &&
              <StatusBadge state={current.caps.registration_open ? 'open' : 'closed'} tone={current.caps.registration_open ? 'success' : 'neutral'}>Registration {current.caps.registration_open ? 'open' : 'closed'}</StatusBadge>}
          </div>
          {status === 'completed' && !hasPersonalRecord && <p>No participation record for this Event.</p>}
          {!current.details.historical_details_unavailable && current.details.registration_mode === 'invitation_only' && status !== 'completed' && !current.caps.registration_status && !current.caps.pending_invitation_id &&
            <p>Invitation-only registration</p>}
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
          {!current.details.historical_details_unavailable && current.details.fee_myr > 0 && <p className="student-event-footnote">{paymentExplanation}</p>}
        </section>}
        {cancelled && hasPersonalRecord && <details className="student-event-panel student-event-registration event-personal-record">
          <summary>My participation record</summary>
          {current.caps.registration_status && <StatusBadge state={current.caps.registration_status}>Registration record: {current.caps.registration_status}</StatusBadge>}
          <PersonalAttendance status={current.caps.attendance} />
          <Link to="/clubs/my-events">My Events history</Link>
        </details>}
        {!current.details.essential_only && <EventPhotos eventId={event} editorial />}
      </article>
        {current.details.essential_only || current.details.historical_details_unavailable ? <section className="student-event-panel"><h3>Event information</h3><p>Only essential attendance or historical information is available.</p></section> :
          <section className="student-event-panel"><h3>About this Event</h3>
            {current.details.description && <RichPostText text={current.details.description} />}
            <details className="club-details"><summary>Audience and capacity</summary>
              {current.details.audience && <p>Audience: {audienceLabels[current.details.audience]}</p>}
              {current.details.registration_mode && <p>{current.details.registration_mode === 'open' ? 'Free open registration' : 'Invitation-only registration'}</p>}
              <p>Capacity: {current.details.capacity} · Occupied: {current.details.occupied}. Availability is checked when you register.</p>
            </details>
          </section>}
      {(current.caps.is_current_organizer || current.caps.can_view_invitations || current.caps.can_view_participants || current.caps.is_current_leader) && <Link className="clubs-secondary student-event-manage" to={`/clubs/${club}/events/${event}/manage`}>Manage Event</Link>}
    </>}
  </section>
}
export default function EventDetailsPage({ userId }: { userId: string }) {
  const { eventId: selectedEvent = '', clubId = '' } = useParams()
  let event: EventId; let club: string
  try { event = eventId(selectedEvent); club = id('club')(clubId) } catch { return <p role="alert">This Event link is unavailable. <Link to="/clubs/events">Explore Club Events</Link></p> }
  return <Details key={`${userId}:${event}:${club}`} userId={userId} event={event} club={club} />
}
