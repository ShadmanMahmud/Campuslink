import { ArrowRight, ArrowUpRight, CalendarClock, CalendarDays, Mail, Megaphone, ShoppingBag, UsersRound } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router-dom'
import { BentoGrid, EditorialHeader, VisualCard } from '../ui/EditorialLayout'
import { ResultState } from '../ui/InteractionControls'
import { EditorialMedia } from '../ui/VisualMedia'
import './student-home.css'

type HomeEntry = { id: string; title: string; to: string; detail?: string }
type CampusUpdate = HomeEntry & { kind: 'event' | 'announcement' }

const discovery = [
  { to: '/clubs/events', title: 'Club Events', description: 'Explore upcoming events', icon: CalendarDays, tone: 'blue', art: 'events' },
  { to: '/clubs', title: 'Clubs & Societies', description: 'Find your community', icon: UsersRound, tone: 'sage', art: 'clubs' },
  { to: '/marketplace', title: 'Marketplace', description: 'Buy and sell on campus', icon: ShoppingBag, tone: 'amber', art: 'market' },
] as const

function HomeLinks({ entries }: { entries: HomeEntry[] }) {
  return <ul className="student-home-links">
    {entries.map(entry => <li key={entry.id}><Link to={entry.to}>
      <span><strong>{entry.title}</strong>{entry.detail && <small>{entry.detail}</small>}</span>
      <ArrowRight size={16} aria-hidden="true" />
    </Link></li>)}
  </ul>
}

function DiscoveryGraphic({ kind }: { kind: typeof discovery[number]['art'] }) {
  return <svg className="student-discovery-art" viewBox="0 0 200 150" aria-hidden="true" focusable="false">
    {kind === 'events' && <g fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="134" cy="76" r="60" fill="currentColor" fillOpacity=".09" />
      <circle cx="134" cy="76" r="45" />
      <circle cx="134" cy="76" r="29" />
      <path d="M134 27v98m-49-49h98M123 76l11-11 11 11-11 11zM73 30v16m-8-8h16" />
      <circle cx="134" cy="31" r="4" fill="currentColor" />
      <circle cx="175" cy="94" r="5" fill="currentColor" />
    </g>}
    {kind === 'clubs' && <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <ellipse cx="136" cy="71" rx="34" ry="55" transform="rotate(42 136 71)" fill="currentColor" fillOpacity=".08" />
      <ellipse cx="136" cy="71" rx="34" ry="55" transform="rotate(-42 136 71)" />
      <circle cx="136" cy="71" r="13" /><circle cx="99" cy="39" r="4" fill="currentColor" />
    </g>}
    {kind === 'market' && <g stroke="currentColor" strokeWidth="1.6">
      <path d="m96 44 46-25 46 25v54l-46 27-46-27z" fill="currentColor" fillOpacity=".12" />
      <path d="m96 44 46 28 46-28m-46 28v53m-23-94 47 27v22" fill="none" />
      <path d="M86 24v20m-10-10h20" fill="none" />
    </g>}
  </svg>
}

function UpdateLinks({ entries }: { entries: CampusUpdate[] }) {
  return <ul className="student-home-links student-update-links">
    {entries.map(entry => {
      const event = entry.kind === 'event'
      const Icon = event ? CalendarClock : Megaphone
      return <li key={entry.id}><Link to={entry.to}>
        <span className="student-update-icon" data-kind={entry.kind}><Icon size={16} aria-hidden="true" /></span>
        <span className="student-update-copy">
          <small>{event ? 'Event notice' : 'Club announcement'}</small>
          <strong>{entry.title}</strong>
          {entry.detail && <small>{entry.detail}</small>}
        </span>
      </Link></li>
    })}
  </ul>
}

export function StudentHomeView({ greeting, date, invitations, events, updates, loading, failed, retry }: {
  greeting: string
  date: string
  invitations: HomeEntry[]
  events: HomeEntry[]
  updates: CampusUpdate[]
  loading?: boolean
  failed?: boolean
  retry?: () => void
}) {
  const exploreId = useId()
  const empty = !loading && !failed && !invitations.length && !events.length && !updates.length
  const highlights = [updates.find(update => update.kind === 'event'), updates.find(update => update.kind === 'announcement')]
    .filter(update => update !== undefined)
  const visibleUpdates = updates.length <= 2 || highlights.length < 2 ? updates.slice(0, 2) : highlights
  const moreUpdates = updates.filter(update => !visibleUpdates.includes(update))
  return <main className="container student-home">
    <BentoGrid>
      <EditorialHeader title={greeting} metadata={date} media={<EditorialMedia />} />
      {invitations.length > 0 && <VisualCard title="Needs your attention" tone="featured" wide icon={<Mail size={18} aria-hidden="true" />}>
        <HomeLinks entries={invitations} />
      </VisualCard>}
      {failed && <ResultState kind="error" className="student-home-state" retry={retry}>Some campus activity could not be loaded.</ResultState>}
      {loading && <ResultState kind="loading" className="student-home-state">Loading your campus activity…</ResultState>}
      <section className="student-home-explore" aria-labelledby={exploreId} data-wide>
        <h2 id={exploreId}>{empty ? 'Find your first campus activity' : 'Explore CampusLink'}</h2>
        <nav aria-label="Campus discovery" className="student-home-discovery">
          {discovery.map(({ to, title, description, icon: Icon, tone, art }) => <Link to={to} key={to} data-tone={tone}>
            <span className="student-discovery-icon"><Icon size={19} aria-hidden="true" /></span>
            <ArrowUpRight className="student-discovery-arrow" size={18} aria-hidden="true" />
            <DiscoveryGraphic kind={art} />
            <span className="student-discovery-copy"><strong>{title}</strong><small>{description}</small></span>
          </Link>)}
        </nav>
      </section>
      {events.length > 0 && <VisualCard title="Upcoming Events" wide={!updates.length} icon={<CalendarDays size={18} aria-hidden="true" />}>
        <HomeLinks entries={events} />
      </VisualCard>}
      {updates.length > 0 && <VisualCard title="Campus updates" wide={!events.length} icon={<Megaphone size={18} aria-hidden="true" />}>
        <UpdateLinks entries={visibleUpdates} />
        {moreUpdates.length > 0 && <details className="student-update-more">
          <summary>More campus updates</summary>
          <UpdateLinks entries={moreUpdates} />
        </details>}
      </VisualCard>}
    </BentoGrid>
  </main>
}
