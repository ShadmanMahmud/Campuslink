import { GraduationCap } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import Clubs from '../../src/clubs/Clubs'
import ActivityHub from '../../src/clubs/events/ActivityHub'
import AccountMenu from '../../src/workspaces/AccountMenu'
import { studentDestinations } from '../../src/workspaces/workspaceNavigation'
import { previewStudent } from './clubFixture'

export function ClubsPreview() {
  const { pathname } = useLocation()
  return <div className="workspace-shell" data-workspace="student" data-sidebar="expanded">
    <header className="workspace-header">
      <Link className="wordmark" to="/clubs"><span className="workspace-mark"><GraduationCap aria-hidden="true" /></span>CampusLink</Link>
      <AccountMenu studentWorkspace pathname={pathname} verifiedStudent profileName="Aisha Tan" onWorkspaceChange={() => {}}>{null}</AccountMenu>
    </header>
    <nav className="workspace-navigation" aria-label="Campus sections">
      {studentDestinations.map(({ to, label, mobileLabel, icon: Icon }) => <NavLink key={to} end={to === '/'} to={to}
        data-short={mobileLabel} aria-label={label}><Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span></NavLink>)}
    </nav>
    <div className="workspace-content">
      <Routes>
        <Route path="/clubs/*" element={<Clubs userId={previewStudent} />} />
        <Route path="/events/*" element={<ActivityHub userId={previewStudent} />} />
      </Routes>
    </div>
  </div>
}
