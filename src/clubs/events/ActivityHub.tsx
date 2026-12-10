import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import EventDiscoveryPage from './EventDiscoveryPage'
import { CalendarDays, Megaphone } from 'lucide-react'
import EventArtwork from './EventArtwork'
import { ResultState } from '../../ui/InteractionControls'
import './events.css'
import '../clubs.css'

const Announcements = lazy(() => import('../ClubPosts').then(module => ({ default: module.PostsFeed })))

export default function ActivityHub({ userId }: { userId: string }) {
  return <main className="container clubs activity-hub student-activity">
    <header className="student-activity-header">
      <h1>Campus Activity</h1>
      <EventArtwork />
    </header>
    <nav className="clubs-nav student-activity-nav" aria-label="Campus activity">
      <NavLink end to="/events"><CalendarDays size={16} aria-hidden="true" />Club Events</NavLink>
      <NavLink to="/events/announcements"><Megaphone size={16} aria-hidden="true" />Announcements</NavLink>
    </nav>
    <Routes>
      <Route index element={<EventDiscoveryPage userId={userId} hideHeading />} />
      <Route path="announcements" element={<Suspense fallback={<ResultState kind="loading">Loading announcements…</ResultState>}><Announcements events embedded editorial /></Suspense>} />
      <Route path="*" element={<p>This activity page is unavailable.</p>} />
    </Routes>
  </main>
}
