import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import AuthPage from './auth/AuthPage'
import AdministrativeAudit from './admin/AdministrativeAudit'
import { ForgotPassword, ResetPassword } from './auth/AuthRecovery'
import { EmailLinkConfirmation } from './auth/EmailLinkConfirmation'
import { cleanEmailLinkHash, readEmailLink } from './auth/emailLinkCallback'
import { AdministratorBackup, AdministratorMfa, AdministratorSetup } from './auth/AdministratorAuth'
import { isStudentEmail, legacyStudentDomains, studentEmailHint } from './auth/studentEmail'
import { loadApprovedStudentDomains } from './auth/approvedStudentDomains'
import ProfilePage from './profile/ProfilePage'
import CompleteProfile from './profile/CompleteProfile'
import { loadStudentProfileCompletion } from './profile/studentProfile'
import useAsyncLoad from './lib/useAsyncLoad'
import WorkspaceLayout from './workspaces/WorkspaceLayout'
import { clearWorkspacePreference, isAdministratorPath, workspacePathname } from './workspaces/workspacePreference'
import { Toast } from './ui/Toast'
import { CampusMark } from './ui/CampusBrand'
import { ResultState } from './ui/InteractionControls'
import { discardIdentityPhotoDraft } from './photos/identityPhotoDraft'
import { governanceAccountsEnabled, readAccountContext } from './auth/accountContext'
import { studentSuspensionEvent } from './auth/studentSuspension'
import { restrictedAccountPath } from './governance/governanceApi'
import useClubRefresh from './clubs/useClubRefresh'
import './App.css'

const Marketplace = lazy(() => import('./marketplace/Marketplace'))
const Clubs = lazy(() => import('./clubs/Clubs'))
const ActivityHub = lazy(() => import('./clubs/events/ActivityHub'))
const AcademicForums = lazy(() => import('./forums/AcademicForums'))
const UniversityAnnouncements = lazy(() => import('./announcements/UniversityAnnouncements'))
const Messaging = lazy(() => import('./messaging/Messaging'))
const AdministratorAccounts = lazy(() => import('./admin/AdministratorAccounts'))
const RestrictedStudent = lazy(() => import('./governance/StudentGovernance').then(module => ({default: module.RestrictedStudent})))

const StudentHome = lazy(() => import('./profile/StudentHome'))

function RouteLoading({ label }: { label: string }) {
  return <main className="container workspace-loading" aria-busy="true">
    <CampusMark />
    <p className="workspace-visually-hidden" role="status">{label}</p>
    <div className="workspace-skeleton" aria-hidden="true"><span /><span /><span /></div>
  </main>
}

export function RequireStudent({
  session,
  backendVerified = false,
  studentDomains = legacyStudentDomains,
  children,
}: {
  session: Session | null | undefined
  backendVerified?: boolean
  studentDomains?: readonly string[]
  children: ReactNode
}) {
  if (session === null) return <Navigate to="/login" replace />
  if (session && backendVerified) return children

  let message = 'Checking your session…'
  if (session) {
    if (!isStudentEmail(session.user.email, studentDomains)) {
      message = studentEmailHint(studentDomains)
    } else if (!session.user.email_confirmed_at) {
      message = 'Verify your student email using the link in your inbox to access this feature.'
    } else {
      return children
    }
  }

  return <main className="container workspace-loading"><CampusMark /><ResultState kind={session ? 'error' : 'loading'}>{message}</ResultState></main>
}

export default function App() {
  const [session, setSession] = useState<Session | null>()
  const [authRevision, setAuthRevision] = useState(0)
  const [accessRevision, setAccessRevision] = useState(0)
  const [profileRevision, setProfileRevision] = useState(0)
  const [logoutError, setLogoutError] = useState('')
  const [signedOut, setSignedOut] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [recoveryUser, setRecoveryUser] = useState<string | null>(null)
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const path = workspacePathname(pathname)
  const [emailLink, setEmailLink] = useState(() => readEmailLink(path, search, hash))
  const userId = session?.user.id ?? ''
  const administratorSetup = governanceAccountsEnabled && path === '/admin/accept'
  const confirmingEmailLink = emailLink && (emailLink.type === 'signup' ? path === '/login' : administratorSetup)
  const recoveryActive = !!recoveryUser && recoveryUser === session?.user.id
  const focus = useClubRefresh()
  const studentDomains = useAsyncLoad(loadApprovedStudentDomains, 'Could not load approved student email domains.',
    focus.revision, 0, undefined, true)?.data ?? legacyStudentDomains
  // Provider events during password setup and MFA must not discard the
  // in-progress form. Verification still runs, and ordinary workspaces always
  // discard prior authority on Auth events or entry from a credential flow.
  const scopedAuthRevision = administratorSetup || recoveryActive ? null : authRevision
  const accountScope = useMemo(() => ({userId, scopedAuthRevision, accessRevision}), [userId, scopedAuthRevision, accessRevision])
  const accountLoad = useCallback((signal: AbortSignal) =>
    governanceAccountsEnabled && accountScope.userId ? readAccountContext(signal) : Promise.resolve(null), [accountScope])
  const accountResult = useAsyncLoad(accountLoad, 'Could not verify your CampusLink account.', authRevision + focus.revision, 0, undefined, true, false)
  const account = accountResult?.data
  const checkingAccount = governanceAccountsEnabled && (session === undefined || (!!userId && !accountResult))
  const accountError = governanceAccountsEnabled && userId ? accountResult?.error : undefined
  const administrative = account?.category === 'administrative' && account.state === 'active' ? account : undefined
  const inactiveAccount = account?.category === 'administrative' && account.state !== 'active' ? account.state : undefined
  const suspendedStudent = account?.category === 'student' && account.state === 'suspended'
  const adminPath = isAdministratorPath(pathname)
  const verifiedStudent = Boolean(
    governanceAccountsEnabled ? account?.category === 'student' && account.state === 'active' : session?.user.email_confirmed_at && isStudentEmail(session.user.email, studentDomains),
  )
  const studentId = verifiedStudent ? session!.user.id : ''
  const backendVerified = governanceAccountsEnabled && verifiedStudent
  const authRoute = administratorSetup || ['/login','/signup','/forgot-password','/reset-password'].includes(path)
  const onboardingRoute = path === '/complete-profile'
  const normalStudentRoute = !authRoute && !adminPath && !onboardingRoute
  const profileLoad = useCallback((signal: AbortSignal) => studentId && !recoveryActive
    ? loadStudentProfileCompletion(studentId, signal)
    : Promise.resolve(false), [studentId, recoveryActive])
  const profileAccess = useAsyncLoad(profileLoad, 'Could not check your profile. Try again.', profileRevision)

  useEffect(() => {
    if (hash && readEmailLink(path, search, hash)) {
      navigate({ pathname, search, hash: cleanEmailLinkHash(hash) }, { replace: true })
    }
  }, [hash, navigate, path, pathname, search])

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'SIGNED_OUT') discardIdentityPhotoDraft()
      setRecoveryUser(prior => event === 'PASSWORD_RECOVERY' ? nextSession?.user.id ?? null : prior === nextSession?.user.id ? prior : null)
      setSession(nextSession)
      if (nextSession) setSignedOut(false)
      setAuthRevision(value => value + 1)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!governanceAccountsEnabled || !userId) return
    const recheck = () => setAccessRevision(value => value + 1)
    window.addEventListener(studentSuspensionEvent, recheck)
    return () => window.removeEventListener(studentSuspensionEvent, recheck)
  }, [userId])

  async function logOut() {
    setLoggingOut(true)
    setLogoutError('')
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) setLogoutError('Could not log out. Please try again.')
      else {
        if (session) clearWorkspacePreference(session.user.id)
        discardIdentityPhotoDraft()
        setSignedOut(true)
      }
    } catch {
      setLogoutError('Could not log out. Please try again.')
    } finally {
      setLoggingOut(false)
    }
  }

  const accountControls = <>
    {session ? <button className="nav-logout" type="button" onClick={logOut} disabled={loggingOut}>Log out</button>
      : <div className="workspace-account-links"><Link to="/login">Log in</Link><Link to="/signup">Sign up</Link></div>}
    {logoutError && <p className="auth-error" role="alert">{logoutError}</p>}
  </>
  return (
    <WorkspaceLayout userId={administrative ? userId : studentId} administrative={administrative}
      authRevision={authRevision} profileRevision={profileRevision} accountControls={accountControls}
      limited={authRoute || onboardingRoute || recoveryActive || Boolean(administrative && !adminPath) ||
        checkingAccount || suspendedStudent || Boolean(accountError || inactiveAccount || account?.category === 'unavailable') ||
        (normalStudentRoute && !!studentId && profileAccess?.data !== true)}>
      {confirmingEmailLink ? <EmailLinkConfirmation link={emailLink} studentDomains={studentDomains}
        onVerified={() => setEmailLink(null)} />
        : checkingAccount ? <RouteLoading label="Checking your account…" />
        : accountError ? <main className="container workspace-access"><ResultState kind="error"
          retry={focus.refresh}>{accountError}</ResultState></main>
        : suspendedStudent && !recoveryActive ? path !== restrictedAccountPath ? <Navigate to={restrictedAccountPath} replace /> :
          <Suspense fallback={<RouteLoading label="Loading account restrictions…" />}><RestrictedStudent key={userId}
            refresh={focus.refresh} logout={() => void logOut()} loggingOut={loggingOut} logoutError={logoutError} /></Suspense>
        : administratorSetup ? <AdministratorSetup userId={userId} active={Boolean(administrative)} refresh={() => {
          setRecoveryUser(null)
          focus.refresh()
        }} />
        : inactiveAccount === 'mfa_required' && !recoveryActive && path !== '/reset-password' ? <AdministratorMfa refresh={focus.refresh} />
        : inactiveAccount && inactiveAccount !== 'mfa_required' ? <main className="container workspace-access">
          <h1>{inactiveAccount === 'pending' ? 'Administrator setup pending' : 'Administrator account suspended'}</h1>
          <ResultState kind="error">{inactiveAccount === 'pending'
            ? 'This account cannot access University Administration until setup is complete.'
            : 'Contact the CampusLink administrator responsible for your account.'}</ResultState>
        </main>
        : account?.category === 'unavailable' && !authRoute && !recoveryActive ?
          <main className="container workspace-access">
            <ResultState kind="error">Verify your email or contact CampusLink for account access.</ResultState>
          </main>
        : recoveryActive && path !== '/reset-password' ? <Navigate to="/reset-password" replace />
        : administrative && !adminPath && path !== '/reset-password' ?
          <Navigate to="/clubs/admin" replace />
        : normalStudentRoute && studentId && !profileAccess ? <RouteLoading label="Checking your profile…" />
        : normalStudentRoute && studentId && profileAccess?.error ? <main className="container"><ResultState kind="error"
          retry={() => setProfileRevision(value => value + 1)}>{profileAccess.error}</ResultState></main>
        : normalStudentRoute && studentId && profileAccess?.data === false ? <Navigate to="/complete-profile" replace />
        : <Routes>
        <Route path={restrictedAccountPath} element={<Navigate to={session ? '/' : '/login'} replace />} />
        <Route path="/" element={session === null ? <main className="container student-page"><h1>Welcome to CampusLink</h1><p><Link to="/login">Log in to view your campus activity</Link></p></main> : <RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}>{session && <Suspense fallback={<RouteLoading label="Loading Home…" />}><StudentHome key={session.user.id} userId={session.user.id} /></Suspense>}</RequireStudent>} />
        <Route path="/signup" element={<AuthPage key="signup" mode="signup" studentDomains={studentDomains} />} />
        <Route path="/login" element={verifiedStudent ? <Navigate to="/" replace /> : <AuthPage key="login" mode="login" studentDomains={studentDomains} />} />
        <Route path="/forgot-password" element={<ForgotPassword onVerified={setRecoveryUser} sharedLogin={governanceAccountsEnabled} studentDomains={studentDomains} />} />
        <Route path="/reset-password" element={<ResetPassword recoveryUser={recoveryUser} signedInUser={session === undefined ? undefined : session?.user.id ?? null}
          onVerified={setRecoveryUser}
          clearRecovery={() => {
            setRecoveryUser(null)
            navigate('/login', { replace: true, state: { passwordReset: true } })
          }} studentDomains={studentDomains} sharedAccountActive={Boolean(administrative || inactiveAccount === 'mfa_required')} />} />
        <Route path="/clubs/admin/administrators" element={administrative?.authority === 'super_administrator' ?
          <Suspense fallback={<RouteLoading label="Loading administrators…" />}><AdministratorAccounts /></Suspense> :
          <main className="container workspace-access"><ResultState kind="error">This page requires Super Administrator access.</ResultState></main>} />
        {governanceAccountsEnabled && !new URLSearchParams(search).has('announcement') && !new URLSearchParams(search).has('legacy') &&
          <Route path="/clubs/admin/audit" element={administrative?.authority === 'super_administrator' ? <AdministrativeAudit key={userId} /> :
            administrative && new URLSearchParams(search).has('history_type') && new URLSearchParams(search).has('history_id') ? <AdministrativeAudit key={userId} entityOnly /> :
            <main className="container workspace-access"><ResultState kind="error">This page requires Super Administrator access.</ResultState></main>} />}
        <Route path="/clubs/admin/security" element={administrative ? <main className="container administrator-accounts"><AdministratorBackup /></main> :
          <main className="container workspace-access"><ResultState kind="error">This page requires administrator access.</ResultState></main>} />
        <Route path="/complete-profile" element={<RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}>
          {studentId && (profileAccess?.data === true ? <Navigate to="/" replace /> :
            <CompleteProfile key={studentId} userId={studentId} onSaved={() => setProfileRevision(value => value + 1)} />)}
        </RequireStudent>} />
        <Route path="/profile" element={
          <RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}>
            {session && <ProfilePage key={`${session.user.id}:${session.user.email}`} userId={session.user.id} onSaved={() => setProfileRevision(value => value + 1)} />}
          </RequireStudent>
        } />
        <Route path="/marketplace/*" element={
          <RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}>
            <Suspense fallback={<RouteLoading label="Loading Marketplace…" />}>
              {session && <Marketplace key={session.user.id} userId={session.user.id} />}
            </Suspense>
          </RequireStudent>
        } />
        <Route path="/clubs/*" element={
          administrative && adminPath ? <Suspense fallback={<RouteLoading label="Loading University Administration…" />}>
            <Clubs key={userId} userId={userId} />
          </Suspense> : <RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}>
            <Suspense fallback={<RouteLoading label="Loading Clubs &amp; Societies…" />}>
              {session && <Clubs key={session.user.id} userId={session.user.id} />}
            </Suspense>
          </RequireStudent>
        } />
        <Route path="/events/*" element={<RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}><Suspense fallback={<RouteLoading label="Loading campus activity…" />}><ActivityHub key={session?.user.id} userId={session?.user.id ?? ''} /></Suspense></RequireStudent>} />
        <Route path="/academic-forums/*" element={<RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}><Suspense fallback={<RouteLoading label="Loading Academic Forums…" />}>
          <AcademicForums key={studentId} userId={studentId} />
        </Suspense></RequireStudent>} />
        <Route path="/announcements/*" element={<RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}><Suspense fallback={<RouteLoading label="Loading announcements…" />}><UniversityAnnouncements /></Suspense></RequireStudent>} />
        <Route path="/messages" element={<RequireStudent session={session} backendVerified={backendVerified} studentDomains={studentDomains}><Suspense fallback={<RouteLoading label="Loading messages…" />}>
          <Messaging scope="student" userId={studentId} />
        </Suspense></RequireStudent>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>}
      {signedOut && !session && <Toast message="Signed out." dismiss={() => setSignedOut(false)} />}
    </WorkspaceLayout>
  )
}
