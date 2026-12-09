import { supabase } from '../lib/supabase'
import { StudentAuth, type AuthMode } from './StudentAuth'

export default function AuthPage({ mode }: { mode: AuthMode }) {
  return <StudentAuth mode={mode} auth={supabase.auth} />
}
