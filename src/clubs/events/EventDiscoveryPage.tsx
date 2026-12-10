import { EventPhotos } from './EventPhotos'
import { useCallback, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { CompactSearch, CompactPages, IconButton, CompactToolbar } from '../ActivityControls'
import { Link, useParams } from 'react-router-dom'
import { ActionButton, ResultState } from '../../ui/InteractionControls'
import { splitPage } from './eventRpc'
import { discoverEvents, type DiscoveryFilters } from './eventParticipationApi'
import { eventFee, audienceLabels, eventLink, eventPage, eventPageSize } from './studentEventPresentation'
import { EventSchedule, EventStatus } from './StudentEventComponents'
import useEventRead from './useEventRead'
import { useStudentEventRefresh } from './useStudentEvents'

function Discovery({ userId, clubId, embedded = false, hideHeading = false }: { userId: string; clubId?: string; embedded?: boolean; hideHeading?: boolean }) {
  const [search, setSearch] = useState('')
  const [period, setPeriod] = useState<NonNullable<DiscoveryFilters['period']>>('upcoming')
  const [sort, setSort] = useState<NonNullable<DiscoveryFilters['sort']>>('soonest')
  const [page, setPage] = useState(0)
  const refresh = useStudentEventRefresh(userId)
  const load = useCallback((signal: AbortSignal) => discoverEvents({ clubId, search, period, sort }, eventPage(page), signal), [clubId, search, period, sort, page])
  const result = useEventRead(userId, load, refresh.revision, 275)
  const data = result?.data ? splitPage(result.data, eventPageSize) : null
  return <section className={`event-student-page activity-browse${clubId ? ' student-club-events' : ''}`} aria-labelledby="club-events-title">
    {clubId && !embedded && <Link to={`/clubs/${encodeURIComponent(clubId)}`}>Back to club</Link>}
    <h2 id="club-events-title" className={hideHeading ? 'activity-sr-only' : undefined}>Club Events</h2>
    <CompactToolbar className="activity-toolbar" aria-label="Event filters">
      <label><span className="activity-sr-only">Browse</span><select aria-label="Browse" value={period} onChange={event => { setPeriod(event.target.value as typeof period); setPage(0) }}><option value="upcoming">Upcoming</option><option value="started">Started</option><option value="completed">Completed</option></select></label>
      <label><span className="activity-sr-only">Sort</span><select aria-label="Sort" value={sort} onChange={event => { setSort(event.target.value as typeof sort); setPage(0) }}><option value="soonest">Earliest first</option><option value="latest">Latest first</option></select></label>
      <div className="activity-toolbar-end"><CompactSearch label="Search Event titles" value={search} change={value => { setSearch(value); setPage(0) }} /><IconButton label="Refresh Events" disabled={!result} onClick={refresh.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>
      {(search || period !== 'upcoming' || sort !== 'soonest') && <ActionButton variant="ghost" onClick={() => { setSearch(''); setPeriod('upcoming'); setSort('soonest'); setPage(0) }}>Clear filters</ActionButton>}
    </CompactToolbar>
    {!result && <ResultState kind="loading">Loading Club Events…</ResultState>}
    {result?.error && <ResultState kind="error" retry={refresh.refresh}>{result.error}</ResultState>}
    {data && <>
      {!data.items.length && <ResultState kind="empty">{page ? 'No more accessible Events on this page.' : search.trim() ? 'No accessible Events match your search.' : `No ${period} events available.`}</ResultState>}
      <div className="clubs-list">{data.items.map(event => <article className="section-card clubs-card" key={event.event_id}>
        <div className="clubs-card-heading"><h3><Link to={eventLink(event)}>{event.title}</Link></h3>{event.effective_status === 'active' && Date.parse(event.starts_at) <= Date.parse(event.server_now)
          ? <span className="clubs-status">Awaiting commencement</span> : <EventStatus status={event.effective_status} />}</div>
        <p>{event.club_name} · {audienceLabels[event.audience]}</p>
        <EventSchedule startsAt={event.starts_at} endsAt={event.ends_at} />
        <p>Location: {event.location}</p>
        <p>{event.registration_mode === 'open' ? 'Open registration' : 'Invitation-only'} · {eventFee(event.fee_myr)}</p>
        <p>Capacity: {event.capacity} · Occupied: {event.occupied}{event.effective_status === 'active' && <> · Unreserved places: {event.available_places}</>}</p>
        {event.effective_status !== 'active' && <p>New registration is closed.</p>}
        <EventPhotos eventId={event.event_id} coverOnly /><Link to={eventLink(event)}>View Event</Link>
      </article>)}</div>
    </>}
    <CompactPages page={page} more={data?.hasMore ?? false} busy={!result} change={setPage} label="Event page navigation" />
  </section>
}
export default function EventDiscoveryPage({ userId, embedded = false, hideHeading = false }: { userId: string; embedded?: boolean; hideHeading?: boolean }) {
  const { clubId } = useParams()
  return <Discovery key={`${userId}:${clubId ?? 'global'}`} userId={userId} clubId={clubId} embedded={embedded} hideHeading={hideHeading} />
}
