import EventUpdateCard from './EventUpdateCard'
import { RefreshCw } from 'lucide-react'
import { IconButton, CompactPages } from '../../ui/CompactControls'
import { ResultState, StatusBadge } from '../../ui/InteractionControls'
import { StudentEventCard } from './StudentEventCard'
import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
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
function PersonalList({ userId, kind, refreshTarget }: { userId: string; kind: Kind; refreshTarget?: HTMLElement | null }) {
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
  const reload = <IconButton label={kind === 'invitations' ? 'Refresh Event invitations' : 'Reload current state'} disabled={action.busy}
    onClick={() => void action.reload(load)}><RefreshCw size={18} aria-hidden="true" /></IconButton>
  return <section className="event-student-page club-personal-events" id={kind === 'invitations' ? 'event-invitations' : undefined} aria-label={title}>
    {kind === 'registrations' ? <header className="club-list-heading"><h2>{title}</h2>{reload}</header> :
      refreshTarget ? createPortal(reload, refreshTarget) : refreshTarget === undefined && <div className="club-inbox-tools">{reload}</div>}
    <EventFeedback action={action} />
    {!result && <ResultState kind="loading">Loading {title.toLowerCase()}…</ResultState>}
    {result?.error && <ClubLoadError message={result.error} retry={() => void action.reload(load)} />}
    {data && <>
      {!data.items.length && <ResultState kind="empty">{page ? 'No more records on this page.' : kind === 'registrations' ? 'You have no Event registrations yet.' : 'No Event invitations yet.'}</ResultState>}
      <div className={kind === 'registrations' ? 'student-event-grid student-event-grid-aligned' : 'clubs-list student-event-invitations'}>{data.items.map(row => {
        if ('registration_id' in row) return <StudentEventCard key={row.registration_id} event={row.event}
          status={row.event.status} venueReclaimed={row.event.venue_reclaimed} photo={!row.event.essential_only}
          secondary={<StatusBadge state={row.registration_status} tone={row.registration_status === 'confirmed' ? 'success' : 'neutral'}>
            Registration: {row.registration_status}
          </StatusBadge>}>
          {row.event.status !== 'cancelled' && <PersonalAttendance status={row.attendance} />}
          <details className="club-details"><summary>{row.event.status === 'cancelled' ? 'Participation record' : 'Registration details'}</summary>
            {row.event.status === 'cancelled' && <PersonalAttendance status={row.attendance} />}
            <p>Recorded <ClubDateTime value={row.confirmed_at} /></p>
            {row.ended_at && <p>Ended <ClubDateTime value={row.ended_at} /></p>}
            {row.event.historical_details_unavailable && <p>Historical arrangements are unavailable for your current access.</p>}
          </details>
          {row.can_withdraw && <button type="button" className="clubs-secondary" disabled={action.busy || action.needsReload} onClick={() => void action.run(row.event.event_id, { kind: 'withdraw', registration: row.registration_id })}>Withdraw registration</button>}
        </StudentEventCard>
        return <article className="section-card clubs-card student-event-invitation" key={row.invitation_id}>
          <div className="clubs-card-heading"><h3><Link to={eventLink(row.event)}>{row.event.title}</Link></h3>
            <StatusBadge state={row.status} tone={row.status === 'pending' ? 'warning' : row.status === 'accepted' ? 'success' : 'neutral'}>{row.status}</StatusBadge></div>
          <p className="student-club-meta">{row.event.club_name} · Expires <ClubDateTime value={row.expires_at} /></p>
          <details className="club-details"><summary>Invitation details</summary>
            <EssentialEventSummary event={row.event} compact />
            <p>Sent by {row.issuer_name} · Issued <ClubDateTime value={row.issued_at} /> (Malaysia time)</p>
            <p>Offered admission fee: {eventFee(row.offered_fee_myr)}.{Number(row.offered_fee_myr) > 0 && ' Payments are arranged outside CampusLink and are not verified here.'}</p>
          </details>
          {row.can_respond ? <div className="clubs-actions student-event-invitation-actions">
            <button type="button" className="auth-button" aria-label="Accept Event Invitation" disabled={action.busy || action.needsReload || row.can_accept === false} onClick={() => void action.run(row.event.event_id, { kind: 'accept', invitation: row.invitation_id })}>Accept</button>
            <button type="button" className="clubs-secondary" aria-label="Decline Event Invitation" disabled={action.busy || action.needsReload} onClick={() => void action.run(row.event.event_id, { kind: 'decline', invitation: row.invitation_id })}>Decline</button>
          </div> : null}
        </article>
      })}</div>
    </>}
    <CompactPages label="Event page navigation" page={page} more={data?.hasMore ?? false} busy={!result || action.busy} change={setPage} />
  </section>
}
export default function EventInvitations({ userId, refreshTarget }: { userId: string; refreshTarget?: HTMLElement | null }) {
  return <PersonalList key={userId} userId={userId} kind="invitations" refreshTarget={refreshTarget} />
}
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
    {!result && <ResultState kind="loading">Loading Event updates…</ResultState>}
    {result?.error && <ClubLoadError message={result.error} retry={reload} />}
    {updates && <div className="clubs-list">
      {!updates.length && <ResultState kind="empty">{page ? 'No more records on this page.' : 'No Event updates yet.'}</ResultState>}
      {updates.map(notification => <EventUpdateCard key={notification.notification_id} notification={notification} />)}
    </div>}
    <CompactPages label="Event page navigation" page={page} more={(result?.data?.length ?? 0) > start + eventPageSize}
      busy={!result} change={setPage} />
  </section>
}
export function EventUpdatesPage({ userId }: { userId: string }) { return <LatestUpdates key={userId} userId={userId} /> }
