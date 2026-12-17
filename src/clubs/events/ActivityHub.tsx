import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import EventDiscoveryPage from './EventDiscoveryPage'
import { Bell, CalendarDays, ClipboardList, Megaphone, Scale } from 'lucide-react'
import EventArtwork from './EventArtwork'
import { ResultState } from '../../ui/InteractionControls'
import { governanceAccountsEnabled } from '../../auth/accountContext'
import { GovernanceNotices, MyGovernanceAppeals, MyGovernanceReports } from '../../governance/StudentGovernance'
import './events.css'
import '../clubs.css'

const Announcements = lazy(() => import('../ClubPosts').then(module => ({ default: module.PostsFeed })))

export default function ActivityHub({ userId }: { userId: string }) {
  const navigate = useNavigate()
  return <main className="container clubs activity-hub student-activity">
    <header className="student-activity-header">
      <h1>Campus Activity</h1>
      <EventArtwork />
    </header>
    <nav className={`clubs-nav student-activity-nav${governanceAccountsEnabled ? ' sg-activity-nav' : ''}`} aria-label="Campus activity">
      <div className="student-activity-links" role="group" aria-label="Campus updates">
        <NavLink end to="/events"><CalendarDays size={16} aria-hidden="true" />Club Events</NavLink>
        <NavLink to="/events/announcements"><Megaphone size={16} aria-hidden="true" />Announcements</NavLink>
      </div>
      {governanceAccountsEnabled && <div className="student-activity-links" role="group" aria-label="Your activity records">
        <NavLink to="/events/notices"><Bell size={16} aria-hidden="true" />Notices</NavLink>
        <NavLink to="/events/my-reports"><ClipboardList size={16} aria-hidden="true" />My Reports</NavLink>
        <NavLink to="/events/appeals"><Scale size={16} aria-hidden="true" />My Appeals</NavLink>
      </div>}
    </nav>
    <Routes>
      <Route index element={<EventDiscoveryPage userId={userId} hideHeading />} />
      <Route path="announcements" element={<Suspense fallback={<ResultState kind="loading">Loading announcements…</ResultState>}><Announcements events embedded editorial /></Suspense>} />
      {governanceAccountsEnabled && <>
        <Route path="notices" element={<GovernanceNotices onAppeals={() => navigate('/events/appeals')} />} />
        <Route path="my-reports" element={<MyGovernanceReports />} />
        <Route path="appeals" element={<MyGovernanceAppeals />} />
      </>}
      <Route path="*" element={<p>This activity page is unavailable.</p>} />
    </Routes>
  </main>
}
