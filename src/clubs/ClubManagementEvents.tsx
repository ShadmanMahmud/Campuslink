import { RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ResultState } from '../ui/InteractionControls'
import { ManagementRecord } from '../ui/ManagementRecord'
import useAsyncLoad from '../lib/useAsyncLoad'
import { hasEventManagementAccess } from './events/eventActions'
import { eventErrorCode } from './events/eventErrors'
import { discoverEvents, getEventCapabilities, type DiscoveryFilters } from './events/eventParticipationApi'
import type { DiscoveredEvent } from './events/eventTypes'
import { malaysiaDate, malaysiaRangeEnd } from './events/studentEventPresentation'
import { EventStatus } from './events/StudentEventComponents'
import { useStudentEventRefresh } from './events/useStudentEvents'

const pageSize = 8
const scanLimit = 4

async function loadManageableEvents(filters: DiscoveryFilters, start: number, signal: AbortSignal) {
  const items: DiscoveredEvent[] = []
  let offset = start
  // Discovery pages student-visible Events before organizer authorization is
  // checked. Scan a bounded window and retain the raw offset for the next page.
  for (let batch = 0; batch < scanLimit; batch++) {
    const rows = await discoverEvents(filters, { limit: pageSize, offset }, signal)
    const access = await Promise.all(rows.map(async event => {
      try {
        const caps = await getEventCapabilities(event.event_id, signal)
        return caps.effective_status === event.effective_status && hasEventManagementAccess(caps)
      } catch (error) {
        if (eventErrorCode(error) === '42501') return false
        throw error
      }
    }))
    for (const [index, event] of rows.entries()) {
      if (!access[index]) continue
      if (items.length === pageSize) return { items, next: offset + index }
      items.push(event)
    }
    offset += rows.length
    if (rows.length < pageSize) return { items, next: null }
  }
  return { items, next: offset }
}

export default function ClubManagementEvents({ userId, clubId, proposals }: { userId: string; clubId: string; proposals: boolean }) {
  const [search, setSearch] = useState('')
  const [period, setPeriod] = useState<NonNullable<DiscoveryFilters['period']>>('upcoming')
  const [offsets, setOffsets] = useState([0])
  const page = offsets.length - 1
  const offset = offsets[page]
  const refresh = useStudentEventRefresh(userId)
  const load = useCallback((signal: AbortSignal) => loadManageableEvents({ clubId, search, period }, offset, signal), [clubId, search, period, offset])
  const result = useAsyncLoad(load, 'Could not verify available Event tools.', refresh.revision, 250)
  const data = result?.data
  const hasMore = data?.next != null
  const root = '/clubs/' + clubId
  function reload() { setOffsets([0]); refresh.refresh() }
  return <section className="management-section">
    <h2>Events</h2>
    {proposals && <div className="management-quick"><Link to={root + '/event-proposals/new'}>Create Event Proposal</Link><Link to={root + '/event-proposals'}>Event proposals</Link></div>}
    <CompactToolbar aria-label="Management Event filters">
      <CompactSearch label="Search Event titles" value={search} change={value => { setSearch(value); setOffsets([0]) }} />
      <select aria-label="Event period" value={period} onChange={event => { setPeriod(event.target.value as typeof period); setOffsets([0]) }}>
        <option value="upcoming">Upcoming</option><option value="started">In progress</option><option value="completed">Completed</option>
      </select>
      <IconButton label="Refresh Event tools" onClick={reload}><RefreshCw size={17} aria-hidden="true" /></IconButton>
    </CompactToolbar>
    {!result && <ResultState kind="loading">Checking Event access…</ResultState>}
    {result?.error && <ResultState kind="error" retry={reload}>{result.error}</ResultState>}
    {data && <>
      {!data.items.length && <ResultState kind="empty">{hasMore ? 'No manageable Events found in this set. Continue to check more Events.' :
        page ? 'No more manageable Events match these filters.' : 'No manageable Events match these filters.'}</ResultState>}
      {data.items.length > 0 && <div className="management-record-list">
        {data.items.map(event => <ManagementRecord key={event.event_id}
          title={event.title} to={root + '/events/' + event.event_id + '/manage?tab=participation'}
          linkLabel={`Event tools for ${event.title}`}
          meta={`${malaysiaDate(event.starts_at)} – ${malaysiaRangeEnd(event.starts_at, event.ends_at)} · ${event.location}`}
          status={<EventStatus status={event.effective_status} waiting={period === 'started' && event.effective_status === 'active'} />} />)}
      </div>}
    </>}
    <CompactPages page={page} more={hasMore} busy={!result} label="Manageable Event pages" change={next => {
      if (next < page) setOffsets(offsets.slice(0, next + 1))
      else if (data?.next != null) setOffsets([...offsets, data.next])
    }} />
  </section>
}
