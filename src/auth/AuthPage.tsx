import { supabase } from '../lib/supabase'
import { StudentAuth, type AuthMode } from './StudentAuth'
import { EmailCode, emailCodesEnabled } from './AuthRecovery'
import { useNavigate } from 'react-router-dom'
import { governanceAccountsEnabled } from './accountContext'

export default function AuthPage({ mode, studentDomains }: { mode: AuthMode; studentDomains?: readonly string[] }) {
  const navigate = useNavigate()
  return <StudentAuth mode={mode} auth={supabase.auth} studentDomains={studentDomains} sharedLogin={governanceAccountsEnabled} verifyEmail={emailCodesEnabled ? (email, changeEmail) =>
    <EmailCode email={email} changeEmail={changeEmail} onVerified={() => navigate('/', { replace: true })} /> : undefined} />
}
