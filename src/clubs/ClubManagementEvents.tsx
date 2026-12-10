import { RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ResultState, StatusBadge } from '../ui/InteractionControls'
import useAsyncLoad from '../lib/useAsyncLoad'
import { discoverEvents, getEventCapabilities, type DiscoveryFilters } from './events/eventParticipationApi'
import { malaysiaDate } from './events/studentEventPresentation'
import useClubRefresh from './useClubRefresh'

const pageSize = 8

export default function ClubManagementEvents({ clubId, proposals }: { clubId: string; proposals: boolean }) {
  const [search, setSearch] = useState('')
  const [period, setPeriod] = useState<NonNullable<DiscoveryFilters['period']>>('upcoming')
  const [page, setPage] = useState(0)
  const refresh = useClubRefresh()
  const load = useCallback(async (signal: AbortSignal) => {
    const rows = await discoverEvents({ clubId, search, period }, { limit: pageSize + 1, offset: page * pageSize }, signal)
    const visible = await Promise.all(rows.slice(0, pageSize).map(async event => {
      const caps = await getEventCapabilities(event.event_id, signal)
      return caps.is_current_organizer || caps.is_current_leader || caps.can_view_invitations || caps.can_view_participants
        ? event : null
    }))
    return { items: visible.filter(item => item !== null), more: rows.length > pageSize }
  }, [clubId, search, period, page])
  const result = useAsyncLoad(load, 'Could not verify available Event tools.', refresh.revision, 250)
  const root = '/clubs/' + clubId
  return <section className="management-section">
    <h2>Events</h2>
    <p className="management-event-note">Event tools appear when you have access to manage participation or attendance.</p>
    {proposals && <div className="management-quick"><Link to={root + '/event-proposals/new'}>Create Event Proposal</Link><Link to={root + '/event-proposals'}>Event proposals</Link></div>}
    <CompactToolbar aria-label="Management Event filters">
      <CompactSearch label="Search Event titles" value={search} change={value => { setSearch(value); setPage(0) }} />
      <select aria-label="Event period" value={period} onChange={event => { setPeriod(event.target.value as typeof period); setPage(0) }}>
        <option value="upcoming">Upcoming</option><option value="started">In progress</option><option value="completed">Completed</option>
      </select>
      <IconButton label="Refresh Event tools" onClick={refresh.refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton>
    </CompactToolbar>
    {!result && <ResultState kind="loading">Checking Event access…</ResultState>}
    {result?.error && <ResultState kind="error" retry={refresh.refresh}>{result.error}</ResultState>}
    {result?.data && <>
      {!result.data.items.length && <ResultState kind="empty">No manageable Events on this page.</ResultState>}
      <ul className="management-attention">
        {result.data.items.map(event => <li key={event.event_id}>
          <Link className="management-event-row" to={root + '/events/' + event.event_id + '/manage'}>
            <span><strong>{event.title}</strong><small>{malaysiaDate(event.starts_at)} · {event.location}</small></span>
            <StatusBadge state={event.effective_status}>{event.effective_status === 'active' ? 'Upcoming' : event.effective_status === 'started' ? 'In progress' : 'Completed'}</StatusBadge>
          </Link>
        </li>)}
      </ul>
      <CompactPages page={page} more={result.data.more} change={setPage} />
    </>}
    <Link to={root + '/events'}>View student Event listings</Link>
  </section>
}
