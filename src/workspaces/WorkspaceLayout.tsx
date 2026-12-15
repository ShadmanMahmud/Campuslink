import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { CampusBrand } from '../ui/CampusBrand'
import { IdentityPhotoSlot } from '../photos/IdentityPhotoSlot'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import AccountMenu from './AccountMenu'
import HeaderMessages from './HeaderMessages'
import './workspace.css'
import { loadStudentProfileName } from '../profile/studentProfile'
import { getClubsAdminStatus } from '../clubs/clubsApi'
import useClubRefresh from '../clubs/useClubRefresh'
import useAsyncLoad from '../lib/useAsyncLoad'
import { clearWorkspacePreference, isAdministratorPath, readWorkspacePreference, saveWorkspacePreference, workspacePathname } from './workspacePreference'
import { WorkspaceAccessContext } from './workspaceAccess'
import { studentDestinations } from './workspaceNavigation'
import AdminNavigation from './AdminNavigation'
import { clubManagementRoute } from '../clubs/clubRoute'
import { temporaryAdminFailure } from '../clubs/events/eventErrors'
function activeDestination(path: string, to: string) {
  path = workspacePathname(path)
  if (to === '/') return path === ''
  return path === to || path.startsWith(`${to}/`)
}
type WorkspaceProps = { userId: string; authRevision: number; profileRevision: number; accountControls: ReactNode; children: ReactNode; administratorPreview?: boolean; limited?: boolean
  administrative?: { authority: 'administrator' | 'super_administrator'; name: string | null }
}

export default function WorkspaceLayout(props: WorkspaceProps) {
  // Clear all workspace-local authorization, pending requests and restoration
  // state when the authenticated account changes (including logout).
  return <Workspace key={props.userId || 'guest'} {...props} />
}
function Workspace({ userId, authRevision, profileRevision, accountControls, children, administratorPreview = false, limited = false, administrative }: WorkspaceProps) {
  const { pathname, search } = useLocation(), navigate = useNavigate()
  const adminPath = isAdministratorPath(pathname)
  const management = userId && !administrative ? clubManagementRoute(pathname) : null
  const managementPath = Boolean(management)
  const focus = useClubRefresh()
  const [revocation, setRevocation] = useState<number | null>(null)
  const blocked = revocation === authRevision
  const restore = useRef({ path: pathname, done: false, preference: readWorkspacePreference(userId) })
  const scope = useMemo(() => ({ userId, authRevision, pathname }), [userId, authRevision, pathname])
  const load = useCallback((signal: AbortSignal) => scope.userId ? getClubsAdminStatus(signal) : Promise.resolve(false), [scope])
  // A routine focus/timer recheck must not unmount an already verified
  // workspace (e.g. when a native confirmation closes during a save). Identity,
  // authRevision and route changes still change `load` and discard old access.
  // Explicit false/error responses and revocation still close it immediately.
  const access = useAsyncLoad(load, 'Could not verify administrator access. Please retry.', focus.revision, 0, undefined, true, temporaryAdminFailure)
  const authorized = access?.data === true && !blocked
  const recheck = focus.refresh
  const retry = () => { setRevocation(null); recheck() }
  const deny = useCallback(() => { setRevocation(authRevision); clearWorkspacePreference(userId); recheck() }, [userId, authRevision, recheck])
  useEffect(() => {
    const revoked = (event: Event) => {
      if (userId && (event as CustomEvent<string>).detail === userId) {
        // Latch an authoritative permission failure until an explicit retry.
        // Otherwise a readable status RPC + inaccessible record could loop.
        deny()
      }
    }
    window.addEventListener('campuslink:admin-event-access-lost', revoked)
    return () => window.removeEventListener('campuslink:admin-event-access-lost', revoked)
  }, [userId, deny])
  useEffect(() => {
    if (!userId || !access || administrative) return
    if (!authorized) {
      clearWorkspacePreference(userId)
      restore.current.done = true
      return
    }
    if (!restore.current.done) {
      restore.current.done = true
      // Only restore on the landing page. Explicit student/admin deep links
      // and browser history always win over a remembered local preference.
      if (restore.current.path === '/' && pathname === '/' && restore.current.preference === 'administrator') {
        navigate('/clubs/admin', { replace: true }); return
      }
    }
    saveWorkspacePreference(userId, adminPath ? 'administrator' : 'student')
  }, [userId, access, authorized, adminPath, pathname, navigate, administrative])
  const loadName = useCallback((signal: AbortSignal) => userId && !administrative ? loadStudentProfileName(userId, signal) : Promise.resolve(null), [userId, administrative])
  const profileName = useAsyncLoad(loadName, 'Profile name unavailable.', profileRevision, 0, undefined, true)?.data
  const adminWorkspace = adminPath && authorized
  const [collapsed, setCollapsed] = useState(false)
  const [adminCompact, setAdminCompact] = useState(() => window.matchMedia?.('(min-width: 701px) and (max-width: 1010px)')?.matches ?? false)
  const authPath = ['/login', '/signup'].includes(workspacePathname(pathname))
  const showNavigation = !administrative && !authPath && !managementPath && !adminPath && !limited
  const studentThread = showNavigation && workspacePathname(pathname) === '/messages' && Boolean(new URLSearchParams(search).get('thread'))
  const sidebar = adminWorkspace ? (adminCompact ? 'compact' : 'expanded') : showNavigation ? (collapsed ? 'compact' : 'expanded') : 'hidden'
  const messagesPath = adminWorkspace ? '/clubs/admin/messages' : management ? `/clubs/${management.clubId}/manage/messages` : '/messages'
  return <WorkspaceAccessContext.Provider value={{ recheck, deny, superAdministrator: administrative?.authority === 'super_administrator' }}>
    <div className="workspace-shell" data-workspace={adminPath ? 'administrator' : managementPath ? 'club-management' : 'student'} data-sidebar={sidebar} data-student-thread={studentThread || undefined} data-admin-authorized={adminWorkspace || undefined}>
      <a className="workspace-skip" href="#workspace-content">Skip to content</a>
      <header className="site-header workspace-header">
        <div className="workspace-brand">
          <Link className="wordmark" to={adminWorkspace ? '/clubs/admin' : '/'}><CampusBrand /></Link>
          {userId && !limited && (!adminPath || adminWorkspace) && <span className={adminWorkspace ? 'workspace-management-label workspace-admin-identity' : 'workspace-management-label'}>{adminWorkspace ? 'University Administration' : managementPath ? 'Club Management' : 'Student'}</span>}
          {showNavigation && <button className="workspace-icon workspace-sidebar-toggle" type="button" aria-expanded={!collapsed} aria-controls="workspace-navigation"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(value => !value)}>
            {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>}
        </div>
        <div className="workspace-controls">
          {userId && !limited && (!adminPath || adminWorkspace) && <HeaderMessages key={messagesPath} to={messagesPath} scope={adminWorkspace ? 'administrator' : management ? 'club' : 'student'} clubId={management?.clubId} />}
          <IdentityPhotoSlot kind="student_avatar" subject={userId} actorId={userId && !limited && !administrative ? userId : undefined}
            label="Account photo" refreshKey={`${authRevision}:${pathname}`}>
            {photoSrc => <AccountMenu pathname={pathname} verifiedStudent={!!userId && !limited && !administrative}
              profileName={administrative?.name ?? profileName} photoSrc={photoSrc} administrative={administrative?.authority}
              mode={authorized && !administrative ? (adminPath ? 'administrator' : 'student') : undefined}
              onWorkspaceChange={mode => navigate(mode === 'administrator' ? '/clubs/admin' : '/')}>
              {accountControls}
            </AccountMenu>}
          </IdentityPhotoSlot>
        </div>
      </header>
      {adminWorkspace && <AdminNavigation compact={adminCompact} toggle={() => setAdminCompact(value => !value)}
        preview={administratorPreview} superAdministrator={administrative?.authority === 'super_administrator'} />}
      {showNavigation && <nav id="workspace-navigation" className="workspace-navigation" aria-label="Campus sections">
        {studentDestinations.map(({ to, label, mobileLabel, icon: Icon }) => <Link key={to} to={to} aria-label={label} title={label} data-short={mobileLabel} aria-current={activeDestination(pathname, to) ? 'page' : undefined}>
          <Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span>
        </Link>)}
      </nav>}
      <div className="workspace-content" id="workspace-content" tabIndex={-1}>
    {adminWorkspace && access?.error && <div className="container" role="alert">Could not refresh administrator verification. Actions still require a fresh check. <ActionButton onClick={retry}>Retry access check</ActionButton></div>}
    {userId && adminPath && !authorized ? <main className="container workspace-access" aria-live="polite">
      {!access ? <ResultState kind="loading">Checking administrator access…</ResultState> : <>
        <h1>{access.error ? 'Administrator access unavailable' : blocked ? 'Recheck administrator access' : 'Administrator access required'}</h1>
        <ResultState kind="error" retry={retry} retryLabel={access.error ? 'Retry access check' : 'Recheck access'}>
          {access.error ? 'Could not verify administrator access. Try again.' : blocked ? 'Verify your access to reopen this workspace.' : 'This workspace is available only to CampusLink administrators.'}
        </ResultState>
      </>}
      {!administrative && <Link className="cl-button" data-variant="ghost" to="/">Return to Student Mode</Link>}
    </main> : children}
    {userId && !adminPath && (access?.error || blocked) && <p className="container workspace-access-note" role="status">Administrator workspace access could not be confirmed. <button onClick={retry}>Recheck workspace access</button></p>}
      </div>
    </div>
  </WorkspaceAccessContext.Provider>
}
