import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import AuthPage from './auth/AuthPage'
import { isStudentEmail, studentEmailHint } from './auth/studentEmail'
import ProfilePage from './profile/ProfilePage'
import WorkspaceLayout from './workspaces/WorkspaceLayout'
import { clearWorkspacePreference } from './workspaces/workspacePreference'
import { Toast } from './ui/Toast'
import { CampusMark } from './ui/CampusBrand'
import { ResultState } from './ui/InteractionControls'
import './App.css'

const Marketplace = lazy(() => import('./marketplace/Marketplace'))
const Clubs = lazy(() => import('./clubs/Clubs'))
const ActivityHub = lazy(() => import('./clubs/events/ActivityHub'))

const sections = [
  { id: 'marketplace', name: 'Marketplace', description: 'Buy, sell, and swap with fellow students.' },
  { id: 'events', name: 'Campus Activity', description: 'Find out what’s happening around campus.' },
  { id: 'academic-forums', name: 'Academic Forums', description: 'Ask questions and discuss coursework with your peers.' },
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
  const verifiedStudent = Boolean(
    session?.user.email_confirmed_at && isStudentEmail(session.user.email),
  )

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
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
    <WorkspaceLayout userId={verifiedStudent ? session!.user.id : ''} authRevision={authRevision} profileRevision={profileRevision} accountControls={accountControls}>
      <Routes>
        <Route path="/" element={session === null ? <main className="container student-page"><h1>Welcome to CampusLink</h1><p><Link to="/login">Log in to view your campus activity</Link></p></main> : <RequireStudent session={session}>{session && <Suspense fallback={<RouteLoading label="Loading Home…" />}><StudentHome key={session.user.id} userId={session.user.id} /></Suspense>}</RequireStudent>} />
        <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
        <Route path="/login" element={verifiedStudent ? <Navigate to="/" replace /> : <AuthPage key="login" mode="login" />} />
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
      </Routes>
      {signedOut && !session && <Toast message="Signed out." dismiss={() => setSignedOut(false)} />}
    </WorkspaceLayout>
  )
}
