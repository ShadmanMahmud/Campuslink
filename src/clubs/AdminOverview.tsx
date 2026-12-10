import { Building2, CalendarCheck, CalendarDays, ClipboardList } from 'lucide-react'
import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { ResultState } from '../ui/InteractionControls'
import useAsyncLoad from '../lib/useAsyncLoad'
import { clubsPageSize, getActiveClubs, getPendingApplications } from './clubsApi'
import { getOfficialEvents, getReviewQueue } from './events/officialAdminApi'
import useClubRefresh from './useClubRefresh'

const reviewPath = '/clubs/admin/events/reviews'
const applicationsPath = '/clubs/admin/clubs?tab=pending-applications'
const metrics = [
  { label: 'Active clubs', to: '/clubs/admin/clubs?tab=manage-clubs', icon: Building2 },
  { label: 'Pending club applications', to: applicationsPath, icon: ClipboardList },
  { label: 'Upcoming Events', to: '/clubs/admin/events?period=upcoming', icon: CalendarDays },
  { label: 'Pending Event approvals', to: reviewPath, icon: CalendarCheck },
]

export default function AdminOverview() {
  const focus = useClubRefresh()
  const load = useCallback(async (signal: AbortSignal) => {
    const page = { limit: clubsPageSize + 1, offset: 0 }
    const reads = [
      () => getActiveClubs(0, signal),
      () => getPendingApplications(0, signal),
      () => getOfficialEvents('upcoming', null, '', page, signal),
      () => getReviewQueue('pending_approvals', page, signal),
    ]
    const results = await Promise.allSettled(reads.map(read => Promise.resolve().then<unknown[] | null>(read)))
    return results.map(result => result.status === 'fulfilled' && Array.isArray(result.value) ? result.value.length : undefined)
  }, [])
  const state = useAsyncLoad(load, 'Could not load overview data.', focus.revision)
  const counts = state?.data
  const queue = [
    { title: 'Club applications', to: applicationsPath, available: counts?.[1] },
    { title: 'Event submissions and revisions', to: reviewPath, available: counts?.[3] },
  ].filter(item => (item.available ?? 0) > 0)
  return <section className="admin-overview" aria-label="Administration overview">
    {!state && <ResultState kind="loading">Checking administrative queues…</ResultState>}
    {counts?.every(count => count === undefined) && <ResultState kind="error" retry={focus.refresh}>Overview data is temporarily unavailable.</ResultState>}
    {counts?.some(count => count !== undefined && count <= clubsPageSize) && <div className="admin-metrics" aria-label="Administration statistics">
      {metrics.map(({ label, to, icon: Icon }, index) => {
        const count = counts[index]
        return count !== undefined && count <= clubsPageSize ? <Link className="admin-metric" to={to} key={label}><Icon size={18} aria-hidden="true" /><strong>{count}</strong><span>{label}</span></Link> : null
      })}
    </div>}
    <section><h2>Requires attention</h2>
      {queue.length ? <ul className="admin-review-list">{queue.map(item => <li key={item.to}><Link to={item.to}>{item.title}</Link><span>Review queue</span></li>)}</ul> :
        counts && <p>{counts[1] === 0 && counts[3] === 0 ? 'No pending items in the available review queues.' : 'Open a review queue to check for pending work.'}</p>}
    </section>
    <section><h2>Quick actions</h2><div className="admin-quick">
      <Link className="clubs-secondary" to={applicationsPath}>Review Applications</Link>
      <Link className="clubs-secondary" to={reviewPath}>Review Events</Link>
      <Link className="clubs-secondary" to="/clubs/admin/event-venues">Manage Venues</Link>
    </div></section>
  </section>
}
