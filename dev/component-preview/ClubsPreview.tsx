import { GraduationCap } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import Clubs from '../../src/clubs/Clubs'
import ActivityHub from '../../src/clubs/events/ActivityHub'
import AccountMenu from '../../src/workspaces/AccountMenu'
import { studentDestinations } from '../../src/workspaces/workspaceNavigation'
import { previewStudent } from './clubFixture'
import WorkspaceLayout from '../../src/workspaces/WorkspaceLayout'
import { ManagementMessagesPreview, ManagementPostApprovalPreview, ManagementSettingsPreview } from './ManagementPreviews'

export function ClubsPreview({ management = false }: { management?: boolean }) {
  const { pathname } = useLocation()
  if (management) return <WorkspaceLayout userId={previewStudent} authRevision={0} profileRevision={0}
    accountControls={<p>Design preview · fictional data</p>}>
    <Routes>
      <Route path="/clubs/*" element={<Clubs userId={previewStudent} managementPreviews={{
        messages: <ManagementMessagesPreview />, settings: <ManagementSettingsPreview />, postApprovals: <ManagementPostApprovalPreview />,
      }} />} />
      <Route path="*" element={<main className="container"><h1>Student Mode</h1><Link to="/clubs/mine">My Clubs</Link></main>} />
    </Routes>
  </WorkspaceLayout>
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
