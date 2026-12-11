import { supabase } from '../lib/supabase'
import { StudentAuth, type AuthMode } from './StudentAuth'
import { EmailCode, emailCodesEnabled } from './AuthRecovery'
import { useNavigate } from 'react-router-dom'

export default function AuthPage({ mode }: { mode: AuthMode }) {
  const navigate = useNavigate()
  return <StudentAuth mode={mode} auth={supabase.auth} verifyEmail={emailCodesEnabled ? (email, changeEmail) =>
    <EmailCode email={email} changeEmail={changeEmail} onVerified={() => navigate('/', { replace: true })} /> : undefined} />
}
