import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import AuthPage from './auth/AuthPage'
import { ForgotPassword, ResetPassword } from './auth/AuthRecovery'
import { isStudentEmail, studentEmailHint } from './auth/studentEmail'
import ProfilePage from './profile/ProfilePage'
import CompleteProfile from './profile/CompleteProfile'
import { loadStudentProfileCompletion } from './profile/studentProfile'
import useAsyncLoad from './lib/useAsyncLoad'
import WorkspaceLayout from './workspaces/WorkspaceLayout'
import { clearWorkspacePreference, isAdministratorPath, workspacePathname } from './workspaces/workspacePreference'
import { Toast } from './ui/Toast'
import { CampusMark } from './ui/CampusBrand'
import { ResultState } from './ui/InteractionControls'
import './App.css'

const Marketplace = lazy(() => import('./marketplace/Marketplace'))
const Clubs = lazy(() => import('./clubs/Clubs'))
const ActivityHub = lazy(() => import('./clubs/events/ActivityHub'))
const AcademicForums = lazy(() => import('./forums/AcademicForums'))

const sections = [
  { id: 'marketplace', name: 'Marketplace', description: 'Buy, sell, and swap with fellow students.' },
  { id: 'events', name: 'Campus Activity', description: 'Find out what’s happening around campus.' },
  { id: 'messages', name: 'Messages', description: 'Keep in touch with other students.' },
]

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
  children,
}: {
  session: Session | null | undefined
  children: ReactNode
}) {
  if (session === null) return <Navigate to="/login" replace />

  let message = 'Checking your session…'
  if (session) {
    if (!isStudentEmail(session.user.email)) {
      message = studentEmailHint
    } else if (!session.user.email_confirmed_at) {
      message = 'Verify your student email using the link in your inbox to access this feature.'
    } else {
      return children
    }
  }

  return <main className="container workspace-loading"><CampusMark /><ResultState kind={session ? 'error' : 'loading'}>{message}</ResultState></main>
}

function FeaturePage({ name, description }: { name: string; description: string }) {
  return (
    <main className="container">
      <section className="section-card">
        <h1>{name}</h1>
        <p>{description}</p>
        <ResultState kind="empty">Coming soon</ResultState>
      </section>
    </main>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>()
  const [authRevision, setAuthRevision] = useState(0)
  const [profileRevision, setProfileRevision] = useState(0)
  const [logoutError, setLogoutError] = useState('')
  const [signedOut, setSignedOut] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [recoveryUser, setRecoveryUser] = useState<string | null>(null)
  const { pathname } = useLocation()
  const path = workspacePathname(pathname)
  const verifiedStudent = Boolean(
    session?.user.email_confirmed_at && isStudentEmail(session.user.email),
  )
  const studentId = verifiedStudent ? session!.user.id : ''
  const authRoute = ['/login','/signup','/forgot-password','/reset-password'].includes(path)
  const onboardingRoute = path === '/complete-profile'
  const normalStudentRoute = !authRoute && !isAdministratorPath(path) && !onboardingRoute
  const recoveryActive = !!recoveryUser && recoveryUser === session?.user.id
  const profileLoad = useCallback((signal: AbortSignal) => studentId && !recoveryActive
    ? loadStudentProfileCompletion(studentId, signal)
    : Promise.resolve(false), [studentId, recoveryActive])
  const profileAccess = useAsyncLoad(profileLoad, 'Could not check your profile. Try again.', profileRevision)

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setRecoveryUser(prior => event === 'PASSWORD_RECOVERY' ? nextSession?.user.id ?? null : prior === nextSession?.user.id ? prior : null)
      setSession(nextSession)
      if (nextSession) setSignedOut(false)
      setAuthRevision(value => value + 1)
    })
    return () => subscription.unsubscribe()
  }, [])

  async function logOut() {
    setLoggingOut(true)
    setLogoutError('')
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) setLogoutError('Could not log out. Please try again.')
      else {
        if (session) clearWorkspacePreference(session.user.id)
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
    <WorkspaceLayout userId={studentId} authRevision={authRevision} profileRevision={profileRevision} accountControls={accountControls}
      limited={authRoute || onboardingRoute || recoveryActive || (normalStudentRoute && !!studentId && profileAccess?.data !== true)}>
      {recoveryActive && path !== '/reset-password' ? <Navigate to="/reset-password" replace />
        : normalStudentRoute && studentId && !profileAccess ? <RouteLoading label="Checking your profile…" />
        : normalStudentRoute && studentId && profileAccess?.error ? <main className="container"><ResultState kind="error"
          retry={() => setProfileRevision(value => value + 1)}>{profileAccess.error}</ResultState></main>
        : normalStudentRoute && studentId && profileAccess?.data === false ? <Navigate to="/complete-profile" replace />
        : <Routes>
        <Route path="/" element={session === null ? <main className="container student-page"><h1>Welcome to CampusLink</h1><p><Link to="/login">Log in to view your campus activity</Link></p></main> : <RequireStudent session={session}>{session && <Suspense fallback={<RouteLoading label="Loading Home…" />}><StudentHome key={session.user.id} userId={session.user.id} /></Suspense>}</RequireStudent>} />
        <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
        <Route path="/login" element={verifiedStudent ? <Navigate to="/" replace /> : <AuthPage key="login" mode="login" />} />
        <Route path="/forgot-password" element={<ForgotPassword onVerified={setRecoveryUser} />} />
        <Route path="/reset-password" element={<ResetPassword recoveryUser={recoveryUser} signedInUser={session === undefined ? undefined : session?.user.id ?? null}
          clearRecovery={() => setRecoveryUser(null)} />} />
        <Route path="/complete-profile" element={<RequireStudent session={session}>
          {studentId && (profileAccess?.data === true ? <Navigate to="/" replace /> :
            <CompleteProfile key={studentId} userId={studentId} onSaved={() => setProfileRevision(value => value + 1)} />)}
        </RequireStudent>} />
        <Route path="/profile" element={
          <RequireStudent session={session}>
            {session && <ProfilePage key={`${session.user.id}:${session.user.email}`} userId={session.user.id} onSaved={() => setProfileRevision(value => value + 1)} />}
          </RequireStudent>
        } />
        <Route path="/marketplace/*" element={
          <RequireStudent session={session}>
            <Suspense fallback={<RouteLoading label="Loading Marketplace…" />}>
              {session && <Marketplace key={session.user.id} userId={session.user.id} />}
            </Suspense>
          </RequireStudent>
        } />
        <Route path="/clubs/*" element={
          <RequireStudent session={session}>
            <Suspense fallback={<RouteLoading label="Loading Clubs &amp; Societies…" />}>
              {session && <Clubs key={session.user.id} userId={session.user.id} />}
            </Suspense>
          </RequireStudent>
        } />
        <Route path="/events/*" element={<RequireStudent session={session}><Suspense fallback={<RouteLoading label="Loading campus activity…" />}><ActivityHub key={session?.user.id} userId={session?.user.id ?? ''} /></Suspense></RequireStudent>} />
        <Route path="/academic-forums/*" element={<RequireStudent session={session}><Suspense fallback={<RouteLoading label="Loading Academic Forums…" />}>
          <AcademicForums key={studentId} userId={studentId} />
        </Suspense></RequireStudent>} />
        {sections.filter(({ id }) => id !== 'marketplace' && id !== 'events').map(({ id, name, description }) => (
          <Route
            key={id}
            path={`/${id}`}
            element={
              <RequireStudent session={session}>
                <FeaturePage name={name} description={description} />
              </RequireStudent>
            }
          />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>}
      {signedOut && !session && <Toast message="Signed out." dismiss={() => setSignedOut(false)} />}
    </WorkspaceLayout>
  )
}
