import { GraduationCap } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import Clubs from '../../src/clubs/Clubs'
import ActivityHub from '../../src/clubs/events/ActivityHub'
import AccountMenu from '../../src/workspaces/AccountMenu'
import { studentDestinations } from '../../src/workspaces/workspaceNavigation'
import { managedReview, previewStudent, restrictedClub } from './clubFixture'
import WorkspaceLayout from '../../src/workspaces/WorkspaceLayout'
import { ManagementMessagesPreview, ManagementPostApprovalPreview, ManagementSettingsPreview } from './ManagementPreviews'

export function ClubsPreview({ management = false }: { management?: boolean }) {
  const { pathname } = useLocation()
  if (management) return <ManagementPreviewShell />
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

function ManagementPreviewShell() {
  const [secondAccount, setSecondAccount] = useState(false)
  const { pathname } = useLocation()
  const userId = secondAccount ? '11700000-0000-4000-8000-000000000099' : previewStudent
  const controls = managedReview && new URLSearchParams(location.search).has('transitions')
  const club = pathname.match(/^\/clubs\/([\da-f-]{36})/)?.[1] ?? restrictedClub
  const refresh = () => window.dispatchEvent(new Event('focus'))
  return <WorkspaceLayout userId={userId} authRevision={Number(secondAccount)} profileRevision={0}
    accountControls={<><p>Design preview · fictional data</p>{controls && <fieldset>
      <legend>Simulate authorization changes</legend>
      <button type="button" onClick={() => { managedReview!.set(club, { events: [] }); refresh() }}>Revoke Event permissions</button>
      <button type="button" onClick={() => { managedReview!.set(club, { events: ['attendance'] }); refresh() }}>Grant attendance</button>
      <button type="button" onClick={() => { managedReview!.set(club, { role: 'member', appointment: 'dismissed' }); refresh() }}>Dismiss appointment</button>
      <button type="button" onClick={() => { managedReview!.set(club, { membership: 'expired' }); refresh() }}>Expire membership</button>
      <button type="button" onClick={() => { managedReview!.set(club, { membership: 'removed' }); refresh() }}>Remove membership</button>
      <button type="button" onClick={() => { managedReview!.set(club, { membership: 'suspended' }); refresh() }}>Suspend club</button>
      <button type="button" onClick={() => { managedReview!.set(club, { role: 'member' }); refresh() }}>Change leadership</button>
      <button type="button" onClick={() => { managedReview!.switchAccount(); setSecondAccount(value => !value) }}>Switch synthetic account</button>
    </fieldset>}</>}>
    <Routes>
      <Route path="/clubs/*" element={<Clubs userId={userId} managementPreviews={{
        messages: <ManagementMessagesPreview />, settings: <ManagementSettingsPreview />, postApprovals: <ManagementPostApprovalPreview />,
      }} />} />
      <Route path="*" element={<main className="container"><h1>Student Mode</h1><Link to="/clubs/mine">My Clubs</Link></main>} />
    </Routes>
  </WorkspaceLayout>
}
