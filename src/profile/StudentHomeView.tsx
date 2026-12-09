import { ArrowRight, CalendarDays, Compass, Mail, Megaphone, ShoppingBag, UsersRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BentoGrid, EditorialHeader, VisualCard } from '../ui/EditorialLayout'
import { ResultState } from '../ui/InteractionControls'
import { EditorialMedia } from '../ui/VisualMedia'
import './student-home.css'

type HomeEntry = { id: string; title: string; to: string; detail?: string }

const discovery = [
  { to: '/clubs/events', label: 'Explore Club Events', icon: CalendarDays },
  { to: '/clubs', label: 'Explore Clubs & Societies', icon: UsersRound },
  { to: '/marketplace', label: 'Browse Marketplace', icon: ShoppingBag },
]

function HomeLinks({ entries }: { entries: HomeEntry[] }) {
  return <ul className="student-home-links">
    {entries.map(entry => <li key={entry.id}><Link to={entry.to}>
      <span><strong>{entry.title}</strong>{entry.detail && <small>{entry.detail}</small>}</span>
      <ArrowRight size={16} aria-hidden="true" />
    </Link></li>)}
  </ul>
}

export function StudentHomeView({ greeting, date, invitations, events, updates, loading, failed, retry }: {
  greeting: string
  date: string
  invitations: HomeEntry[]
  events: HomeEntry[]
  updates: HomeEntry[]
  loading?: boolean
  failed?: boolean
  retry?: () => void
}) {
  const empty = !loading && !failed && !invitations.length && !events.length && !updates.length
  return <main className="container student-home">
    <BentoGrid>
      <EditorialHeader title={greeting} metadata={date} media={<EditorialMedia />} />
      {invitations.length > 0 && <VisualCard title="Needs your attention" tone="featured" wide icon={<Mail size={18} aria-hidden="true" />}>
        <HomeLinks entries={invitations} />
      </VisualCard>}
      {failed && <ResultState kind="error" className="student-home-state" retry={retry}>Some campus activity could not be loaded.</ResultState>}
      {loading && <ResultState kind="loading" className="student-home-state">Loading your campus activity…</ResultState>}
      {events.length > 0 && <VisualCard title="Upcoming Events" wide={!updates.length} icon={<CalendarDays size={18} aria-hidden="true" />}>
        <HomeLinks entries={events} />
      </VisualCard>}
      {updates.length > 0 && <VisualCard title="Campus updates" wide={!events.length} icon={<Megaphone size={18} aria-hidden="true" />}>
        <HomeLinks entries={updates} />
      </VisualCard>}
      <VisualCard title={empty ? 'Find your first campus activity' : 'Explore CampusLink'} wide icon={<Compass size={18} aria-hidden="true" />}>
        <nav aria-label="Campus discovery" className="student-home-discovery">
          {discovery.map(({ to, label, icon: Icon }) => <Link to={to} key={to}>
            <Icon size={18} aria-hidden="true" /><span>{label}</span><ArrowRight size={16} aria-hidden="true" />
          </Link>)}
        </nav>
      </VisualCard>
    </BentoGrid>
  </main>
}
