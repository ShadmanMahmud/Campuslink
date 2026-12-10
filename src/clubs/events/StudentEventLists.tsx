import EventUpdateCard from './EventUpdateCard'
import { RefreshCw } from 'lucide-react'
import { IconButton, CompactPages } from '../../ui/CompactControls'
import { EventPhotos } from './EventPhotos'
import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClubDateTime, ClubLoadError } from '../ClubComponents'
import { getMyEvents, getMyEventInvitations } from './eventParticipationApi'
import { getLatestEventNotifications } from './eventLifecycleApi'
import { splitPage } from './eventRpc'
import { eventFee, eventLink, eventPage, eventPageSize } from './studentEventPresentation'
import { EssentialEventSummary, EventFeedback, PersonalAttendance } from './StudentEventComponents'
import useEventRead from './useEventRead'
import { useStudentEventAction, useStudentEventRefresh } from './useStudentEvents'
import type { EventInvitation, EventRegistration } from './eventTypes'

type Kind = 'registrations' | 'invitations'
type Entry = EventInvitation | EventRegistration
function PersonalList({ userId, kind }: { userId: string; kind: Kind }) {
  const [page, setPage] = useState(0)
  const refresh = useStudentEventRefresh(userId)
  const action = useStudentEventAction(userId)
  const load = useCallback(async (signal: AbortSignal): Promise<Entry[]> => {
    if (kind === 'registrations') return getMyEvents(eventPage(page), signal)
    return getMyEventInvitations(eventPage(page), signal)
  }, [kind, page])
  const result = useEventRead(userId, load, refresh.revision)
  const data = result?.data ? splitPage(result.data, eventPageSize) : null
  const title = kind === 'registrations' ? 'My Events' : 'Event Invitations'
  return <section className="event-student-page club-personal-events" id={kind === 'invitations' ? 'event-invitations' : undefined} aria-label={title}>
    <header className={kind === 'registrations' ? 'club-list-heading' : 'club-inbox-tools'}>{kind === 'registrations' && <h2>{title}</h2>}<IconButton label="Reload current state" disabled={action.busy} onClick={() => void action.reload(load)}><RefreshCw size={18} aria-hidden="true" /></IconButton></header>
    <EventFeedback action={action} />
    {!result && <p role="status">Loading {title.toLowerCase()}…</p>}
    {result?.error && <ClubLoadError message={result.error} retry={() => void action.reload(load)} />}
    {data && <>
      {!data.items.length && <p>{page ? 'No more records on this page.' : kind === 'registrations' ? 'You have no Event registrations yet.' : 'No Event invitations yet.'}</p>}
      <div className="clubs-list">{data.items.map(row => {
        const key = 'invitation_id' in row ? row.invitation_id : row.registration_id
        return <article className="section-card clubs-card" key={key}>
          {'registration_id' in row && <EssentialEventSummary event={row.event} />}
          {'registration_id' in row && !row.event.essential_only && <EventPhotos eventId={row.event.event_id} coverOnly />}
          {'invitation_id' in row && <>
            <div className="clubs-card-heading"><h3><Link to={eventLink(row.event)}>{row.event.title}</Link></h3><span className="clubs-status" data-status={row.status}>{row.status}</span></div>
            <p className="student-club-meta">{row.event.club_name} · Expires <ClubDateTime value={row.expires_at} /></p>
            <details className="club-details"><summary>Invitation details</summary>
              <EssentialEventSummary event={row.event} compact />
              <p>Sent by {row.issuer_name} · Issued <ClubDateTime value={row.issued_at} /> (Malaysia time)</p>
              <p>Offered admission fee: {eventFee(row.offered_fee_myr)}.{Number(row.offered_fee_myr) > 0 && ' Payments are arranged outside CampusLink and are not verified here.'}</p>
            </details>
            {row.can_respond ? <div className="clubs-actions">
              <button type="button" className="auth-button" disabled={action.busy || action.needsReload || row.can_accept === false} onClick={() => void action.run(row.event.event_id, { kind: 'accept', invitation: row.invitation_id })}>Accept Event Invitation</button>
              <button type="button" className="clubs-secondary" disabled={action.busy || action.needsReload} onClick={() => void action.run(row.event.event_id, { kind: 'decline', invitation: row.invitation_id })}>Decline Event Invitation</button>
            </div> : null}
          </>}
          {'registration_id' in row && <>
            <p>Registration: <span className="clubs-status" data-status={row.registration_status}>{row.registration_status}</span> · Recorded <ClubDateTime value={row.confirmed_at} /></p>
            <PersonalAttendance status={row.attendance} />
            {row.ended_at && <p>Ended <ClubDateTime value={row.ended_at} /></p>}
            {row.can_withdraw && <button type="button" className="clubs-secondary" disabled={action.busy || action.needsReload} onClick={() => void action.run(row.event.event_id, { kind: 'withdraw', registration: row.registration_id })}>Withdraw registration</button>}
          </>}
        </article>
      })}</div>
    </>}
    <CompactPages label="Event page navigation" page={page} more={data?.hasMore ?? false} busy={!result || action.busy} change={setPage} />
  </section>
}
export default function EventInvitations({ userId }: { userId: string }) { return <PersonalList key={userId} userId={userId} kind="invitations" /> }
export function MyEventsPage({ userId }: { userId: string }) { return <PersonalList key={userId} userId={userId} kind="registrations" /> }
function LatestUpdates({ userId }: { userId: string }) {
  const [page, setPage] = useState(0)
  const { revision, refresh } = useStudentEventRefresh(userId)
  const result = useEventRead(userId, getLatestEventNotifications, revision)
  const start = page * eventPageSize
  const updates = result?.data?.slice(start, start + eventPageSize)
  const reload = () => { setPage(0); refresh() }
  return <section className="event-student-page club-personal-events" aria-label="Event Updates">
    <header className="club-list-heading"><h2>Event Updates</h2><IconButton label="Refresh Event updates" onClick={reload}><RefreshCw size={18} aria-hidden="true" /></IconButton></header>
    {!result && <p role="status">Loading Event updates…</p>}
    {result?.error && <ClubLoadError message={result.error} retry={reload} />}
    {updates && <div className="clubs-list">
      {!updates.length && <p>{page ? 'No more records on this page.' : 'No Event updates yet.'}</p>}
      {updates.map(notification => <EventUpdateCard key={notification.notification_id} notification={notification} />)}
    </div>}
    <CompactPages label="Event page navigation" page={page} more={(result?.data?.length ?? 0) > start + eventPageSize}
      busy={!result} change={setPage} />
  </section>
}
export function EventUpdatesPage({ userId }: { userId: string }) { return <LatestUpdates key={userId} userId={userId} /> }
