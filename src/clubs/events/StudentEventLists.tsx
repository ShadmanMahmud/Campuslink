import EventUpdateCard from './EventUpdateCard'
import { RefreshCw, Info } from 'lucide-react'
import { IconButton, CompactPages } from '../../ui/CompactControls'
import { EventPhotos } from './EventPhotos'
import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClubDateTime, ClubLoadError } from '../ClubComponents'
import { getMyEvents, getMyEventInvitations } from './eventParticipationApi'
import { getEventNotifications } from './eventLifecycleApi'
import { splitPage } from './eventRpc'
import { eventFee, eventLink, eventPage, eventPageSize } from './studentEventPresentation'
import { EssentialEventSummary, EventFeedback, PersonalAttendance } from './StudentEventComponents'
import useEventRead from './useEventRead'
import { useStudentEventAction, useStudentEventRefresh } from './useStudentEvents'
import type { EventInvitation, EventRegistration } from './eventTypes'

type Kind = 'registrations' | 'invitations' | 'updates'
type Entry = EventInvitation | EventRegistration | Awaited<ReturnType<typeof getEventNotifications>>[number]
function PersonalList({ userId, kind }: { userId: string; kind: Kind }) {
  const [page, setPage] = useState(0)
  const refresh = useStudentEventRefresh(userId)
  const action = useStudentEventAction(userId)
  const load = useCallback(async (signal: AbortSignal): Promise<Entry[]> => {
    if (kind === 'registrations') return getMyEvents(eventPage(page), signal)
    if (kind === 'invitations') return getMyEventInvitations(eventPage(page), signal)
    return getEventNotifications(eventPage(page), signal)
  }, [kind, page])
  const result = useEventRead(userId, load, refresh.revision)
  const data = result?.data ? splitPage(result.data, eventPageSize) : null
  const title = kind === 'registrations' ? 'My Events' : kind === 'invitations' ? 'Event Invitations' : 'Event Updates'
  return <section className="event-student-page club-personal-events" id={kind === 'invitations' ? 'event-invitations' : undefined} aria-label={title}>
    <header className="club-list-heading">{kind === 'invitations' ? <h3>{title}</h3> : <h2>{title}</h2>}<IconButton label="Reload current state" disabled={action.busy} onClick={() => void action.reload(load)}><RefreshCw size={18} aria-hidden="true" /></IconButton></header>
    <details className="club-list-help"><summary className="activity-icon-button" aria-label={'About ' + title} title={'About ' + title}><Info size={16} aria-hidden="true" /></summary>
    {kind === 'invitations' && <p>Event invitations register attendance, not club membership or leadership. They are account-bound. Each invitation shows its expiry.</p>}
    {kind === 'registrations' && <p>Your confirmed and historical registration records. A confirmed record does not mean a cancelled Event is taking place.</p>}
    {kind === 'updates' && <p>Recorded in-app notices for affected participants and invitees. Being an organizer or viewing an Event does not subscribe you. This page does not indicate email or push delivery.</p>}
    </details>
    <EventFeedback action={action} />
    {!result && <p role="status">Loading {title.toLowerCase()}…</p>}
    {result?.error && <ClubLoadError message={result.error} retry={() => void action.reload(load)} />}
    {data && <>
      {!data.items.length && <p>{page ? 'No more records on this page.' : kind === 'registrations' ? 'You have no Event registrations yet.' : kind === 'invitations' ? 'No Event invitations yet.' : 'No Event updates yet.'}</p>}
      <div className="clubs-list">{data.items.map(row => {
        const key = 'invitation_id' in row ? row.invitation_id : 'registration_id' in row ? row.registration_id : row.notification_id
        if('notification_id' in row)return <EventUpdateCard key={key} notification={row}/>
        return <article className="section-card clubs-card" key={key}>
          <EssentialEventSummary event={row.event} />
          {kind === 'registrations' && !row.event.essential_only && <EventPhotos eventId={row.event.event_id} coverOnly />}
          {'invitation_id' in row && <>
            <p><span className="clubs-status" data-status={row.status}>{row.status}</span> · Sent by {row.issuer_name}</p>
            <p>Issued <ClubDateTime value={row.issued_at} /> · Expires <ClubDateTime value={row.expires_at} /> (Malaysia time)</p>
            <p>Offered admission fee: {eventFee(row.offered_fee_myr)}. Any payment arrangements happen outside CampusLink and are not verified here.</p>
            {row.can_respond ? <div className="clubs-actions">
              <button type="button" className="auth-button" disabled={action.busy || action.needsReload || row.can_accept === false} onClick={() => void action.run(row.event.event_id, { kind: 'accept', invitation: row.invitation_id })}>Accept Event Invitation</button>
              <button type="button" className="clubs-secondary" disabled={action.busy || action.needsReload} onClick={() => void action.run(row.event.event_id, { kind: 'decline', invitation: row.invitation_id })}>Decline Event Invitation</button>
            </div> : <p>This invitation is not currently available for a response. Its recorded status is shown above.</p>}
          </>}
          {'registration_id' in row && <>
            <p>Registration: <span className="clubs-status" data-status={row.registration_status}>{row.registration_status}</span> · Recorded <ClubDateTime value={row.confirmed_at} /></p>
            <PersonalAttendance status={row.attendance} />
            {row.ended_at && <p>Ended <ClubDateTime value={row.ended_at} /></p>}
            {row.can_withdraw && <button type="button" className="clubs-secondary" disabled={action.busy || action.needsReload} onClick={() => void action.run(row.event.event_id, { kind: 'withdraw', registration: row.registration_id })}>Withdraw registration</button>}
          </>}
          <Link to={eventLink(row.event)}>View Event</Link>
        </article>
      })}</div>
    </>}
    <CompactPages label="Event page navigation" page={page} more={data?.hasMore ?? false} busy={!result || action.busy} change={setPage} />
  </section>
}
export default function EventInvitations({ userId }: { userId: string }) { return <PersonalList key={userId} userId={userId} kind="invitations" /> }
export function MyEventsPage({ userId }: { userId: string }) { return <PersonalList key={userId} userId={userId} kind="registrations" /> }
export function EventUpdatesPage({ userId }: { userId: string }) { return <PersonalList key={userId} userId={userId} kind="updates" /> }
