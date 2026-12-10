import { Link, Route, Routes, useLocation } from 'react-router-dom'
import Clubs from '../../src/clubs/Clubs'
import WorkspaceLayout from '../../src/workspaces/WorkspaceLayout'
import { isAdministratorPath } from '../../src/workspaces/workspacePreference'
import { ResultState, TabNavigation } from '../../src/ui/InteractionControls'
import { adminFixture, previewStudent } from './clubFixture'
import { ForumsPreview } from './ForumsPreview'
import { MessagingPreview } from './messaging/MessagingPreview'
import { AnnouncementEditorPreview, AuditPreview, MarketplaceAdminPreview, StudentDirectoryPreview } from './AdminDesignPreviews'
import './admin-preview.css'

const root = '/clubs/admin'
export function AdministratorPreview({ fixture }: { fixture: string | null }) {
  const { pathname } = useLocation()
  const studentId = fixture === 'guest' || fixture === 'unverified' ? '' : previewStudent
  const adminPath = isAdministratorPath(pathname)
  const messages = pathname === root + '/messages' || pathname.startsWith(root + '/messages/')
  const moderation = pathname.startsWith(root + '/announcements') || pathname.startsWith(root + '/messages/reports') || pathname.startsWith(root + '/messages/moderation')
  const forums = pathname === root + '/academic-forums' || pathname.startsWith(root + '/academic-forums/')
  const preview = messages || forums || ['/students','/marketplace','/audit','/university-announcements'].some(path => pathname === root + path || pathname.startsWith(root + path + '/'))
  const revoke = () => {
    adminFixture?.revoke()
    window.dispatchEvent(new CustomEvent('campuslink:admin-event-access-lost', { detail: previewStudent }))
  }
  return <WorkspaceLayout administratorPreview userId={studentId} authRevision={0} profileRevision={0} accountControls={<>
    <p>Design preview · fictional data</p>
    {fixture === 'revoked' && <button className="clubs-secondary" type="button" onClick={revoke}>Revoke sample administrator access</button>}
  </>}>
    {adminPath && !studentId ? <main className="container"><h1>{fixture === 'guest' ? 'Sign in required' : 'Verified student access required'}</h1>
      <ResultState kind="error">University Administration is unavailable for this account.</ResultState></main> :
     !adminPath && pathname === '/' ? <main className="container"><h1>Student Mode</h1><p>Switch workspaces from the account menu.</p><Link to="/clubs">Clubs &amp; Societies</Link></main> :
      preview ? <main className="clubs admin-workspace-content admin-design-preview">
        <p className="admin-sample-label">Administrator design preview · fictional data</p>
        {moderation && <ModerationTabs />}
        {messages ? <MessagingPreview fixture={null} adminBase={root + '/messages'} embedded /> : forums ?
          <ForumsPreview fixture={null} adminBase={root + '/academic-forums'} embedded /> :
          <Routes>
            <Route path={root + '/students/:id?'} element={<StudentDirectoryPreview />} />
            <Route path={root + '/marketplace/:id?'} element={<MarketplaceAdminPreview />} />
            <Route path={root + '/audit'} element={<AuditPreview />} />
            <Route path={root + '/university-announcements'} element={<AnnouncementEditorPreview />} />
          </Routes>}
      </main> : <><p className="admin-sample-label admin-operational-label">Administrator design preview · fictional data</p>
        {moderation && <div className="admin-workspace-content admin-preview-moderation"><ModerationTabs /></div>}
        <Routes><Route path="/clubs/*" element={<Clubs userId={studentId} />} /></Routes></>}
  </WorkspaceLayout>
}

function ModerationTabs() {
  const { pathname } = useLocation()
  return <TabNavigation className="admin-section-tabs admin-moderation-tabs" aria-label="Moderation areas">
    <Link to={root + '/announcements'} aria-current={pathname.startsWith(root + '/announcements') ? 'page' : undefined}>Club posts</Link>
    <Link to={root + '/marketplace'}>Marketplace</Link>
    <Link to={root + '/academic-forums'}>Academic Forums</Link>
    <Link to={root + '/messages/reports'} aria-current={pathname.startsWith(root + '/messages/reports') ? 'page' : undefined}>Message reports</Link>
    <Link to={root + '/messages/moderation'} aria-current={pathname.startsWith(root + '/messages/moderation') ? 'page' : undefined}>Club groups</Link>
  </TabNavigation>
}
