import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import EventDiscoveryPage from './EventDiscoveryPage'
import './events.css'
import '../clubs.css'

const Announcements = lazy(() => import('../ClubPosts').then(module => ({ default: module.PostsFeed })))

export default function ActivityHub({ userId }: { userId: string }) {
  return <main className="container clubs activity-hub">
    <h1>Campus Activity</h1>
    <nav className="clubs-nav" aria-label="Campus activity">
      <NavLink end to="/events">Club Events</NavLink>
      <NavLink to="/events/announcements">Announcements</NavLink>
    </nav>
    <Routes>
      <Route index element={<EventDiscoveryPage userId={userId} hideHeading />} />
      <Route path="announcements" element={<Suspense fallback={<p role="status">Loading announcements…</p>}><Announcements events embedded /></Suspense>} />
      <Route path="*" element={<p>This activity page is unavailable.</p>} />
    </Routes>
  </main>
}
