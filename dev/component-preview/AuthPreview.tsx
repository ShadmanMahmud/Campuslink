import { useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { GraduationCap } from 'lucide-react'
import { StudentAuth, type StudentAuthTransport } from '../../src/auth/StudentAuth'
import AccountMenu from '../../src/workspaces/AccountMenu'
import '../../src/workspaces/workspace.css'

export function AuthPreview({ fixture }: { fixture: string | null }) {
  const { pathname } = useLocation()
  const [signedIn, setSignedIn] = useState(false)
  const auth: StudentAuthTransport = {
    async signUp() {
      if (fixture === 'pending') return new Promise(() => {})
      return { data: { session: null }, error: null }
    },
    async signInWithPassword() {
      if (fixture === 'pending') return new Promise(() => {})
      if (fixture === 'invalid') return { error: { code: 'invalid_credentials' } }
      if (fixture === 'unconfirmed') return { error: { code: 'email_not_confirmed' } }
      if (fixture === 'network') throw Error('Local preview connection failure')
      setSignedIn(true)
      return { error: null }
    },
    async signOut() { setSignedIn(false) },
  }
  return <>
    <header className="workspace-header">
      <Link className="wordmark" to="/login"><span className="workspace-mark"><GraduationCap aria-hidden="true" /></span>CampusLink</Link>
      <AccountMenu studentWorkspace={false} verifiedStudent={false} pathname={pathname} onWorkspaceChange={() => {}}>
        <div className="workspace-account-links"><Link to="/login">Log in</Link><Link to="/signup">Sign up</Link></div>
      </AccountMenu>
    </header>
    <Routes>
      <Route path="/login" element={signedIn
        ? <main className="container"><h1>Local sign-in fixture completed</h1><button type="button" onClick={() => setSignedIn(false)}>Reset preview</button></main>
        : <StudentAuth key="login" mode="login" auth={auth} />} />
      <Route path="/signup" element={<StudentAuth key="signup" mode="signup" auth={auth} />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  </>
}
