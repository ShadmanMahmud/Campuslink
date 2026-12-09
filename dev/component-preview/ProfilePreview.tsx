import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { GraduationCap } from 'lucide-react'
import { StudentProfileView } from '../../src/profile/StudentProfileView'
import { CompactToolbar } from '../../src/ui/CompactControls'
import AccountMenu from '../../src/workspaces/AccountMenu'
import '../../src/workspaces/workspace.css'
import portrait from './profile-portrait.svg'

export function ProfilePreview() {
  const { pathname } = useLocation()
  const [scenario, setScenario] = useState(new URLSearchParams(location.search).get('fixture') || 'initials')
  const [sidebar, setSidebar] = useState('expanded')
  const [mode, setMode] = useState<'student' | 'administrator'>('student')
  const [profile, setProfile] = useState({
    full_name: 'Aisha Tan', course: 'Bachelor of Design (Honours)',
    university: 'Taylor’s University', student_id: 'DEMO-0248', email: 'aisha.tan@example.invalid',
  })
  const shown = ['initials', 'portrait'].includes(scenario) ? profile : null

  return <>
    <header className="workspace-header">
      <div className="wordmark"><span className="workspace-mark"><GraduationCap aria-hidden="true" /></span>CampusLink</div>
      <AccountMenu studentWorkspace={mode === 'student'} pathname={pathname} verifiedStudent profileName={profile.full_name}
        mode={mode} onWorkspaceChange={setMode}>
        <button type="button" className="nav-logout" disabled>Log out</button>
      </AccountMenu>
    </header>
    <div className="container">
      <CompactToolbar aria-label="Profile preview settings">
        <label>Fixture <select value={scenario} onChange={event => setScenario(event.target.value)}>
          <option value="initials">Initials</option>
          <option value="portrait">Illustrated portrait</option>
          <option value="loading">Loading</option>
          <option value="error">Load error</option>
        </select></label>
        <label>Desktop sidebar width <select value={sidebar} onChange={event => setSidebar(event.target.value)}>
          <option value="expanded">Expanded</option>
          <option value="collapsed">Collapsed</option>
        </select></label>
      </CompactToolbar>
    </div>
    <div className="home-preview-content" data-rail={sidebar}>
      <StudentProfileView key={scenario} profile={shown} photoSrc={scenario === 'portrait' ? portrait : undefined}
        loadError={scenario === 'error' ? 'Could not load your profile. Please try again.' : undefined}
        retry={() => setScenario('initials')} saveDetails={async details => {
          setProfile(current => ({ ...current, full_name: details.full_name ?? '', course: details.course ?? '' }))
        }} />
    </div>
  </>
}
