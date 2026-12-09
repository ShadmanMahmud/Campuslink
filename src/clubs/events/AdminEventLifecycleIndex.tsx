import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { getModerationEvents } from './moderationApi'
import { useAdminEventRead } from './useAdminEvent'
import useClubRefresh from '../useClubRefresh'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { EventPages } from './StudentEventComponents'

export default function AdminEventLifecycleIndex({ userId }: { userId: string }) {
  return <PublishedEvents key={userId} userId={userId} />
}
function PublishedEvents({ userId }: { userId: string }) {
  const focus = useClubRefresh()
  const [page, setPage] = useState(0), [search, setSearch] = useState('')
  const load = useCallback((signal: AbortSignal) => getModerationEvents({ status: 'published', search }, eventPage(page), signal), [page, search])
  const read = useAdminEventRead(userId, load, focus.revision)
  return <section className="event-student-page"><h2>Event Inspection</h2><p>Published Event lifecycle controls. Administrator authority does not grant Club membership or Leader permissions. Proposal and announcement moderation screens are separate.</p><label>Search published Events<input type="search" value={search} maxLength={160} onChange={e => { setSearch(e.target.value); setPage(0) }} /></label><button onClick={focus.refresh}>Refresh Administrator Events</button>{!read && <p role="status">Loading published Events…</p>}{read?.error && <p role="alert">{read.error}</p>}{read?.data?.length === 0 && <p>No published Events match this view.</p>}{read?.data?.slice(0, eventPageSize).map(row => <article className="clubs-card" key={row.plan_id}><h3><Link to={`/clubs/admin/events/plans/${row.plan_id}`} aria-label={`Event Details: ${row.title}`} className="admin-event-title-link">{row.title}<span>Event Details →</span></Link></h3><p>{row.club_name} · Club {row.club_status} · {row.effective_status ?? row.event_status} · Created {malaysiaDate(row.created_at)}</p>{row.event_id && <Link to={`/clubs/admin/events/${row.event_id}/lifecycle?plan=${row.plan_id}`}>Manage Freeze/Unfreeze</Link>}</article>)}<EventPages page={page} more={(read?.data?.length ?? 0) > eventPageSize} busy={!read} change={setPage} /></section>
}
