import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { ActionButton } from '../ui/InteractionControls'
import { AuthShell } from './StudentAuth'
import { isStudentEmail } from './studentEmail'
import type { EmailLink } from './emailLinkCallback'

export function EmailLinkConfirmation({ link, studentDomains, onVerified }: {
  link: EmailLink; studentDomains: readonly string[]; onVerified: () => void
}) {
  const title = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [spent, setSpent] = useState(false)
  const processing = useRef(false)
  const signup = link.type === 'signup'

  async function confirm() {
    if (!link.token || spent || processing.current) return
    processing.current = true
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.auth.verifyOtp({ type: link.type, token_hash: link.token })
      if (error) {
        if (error.code === 'otp_expired') setSpent(true)
        setError(error.code === 'otp_expired' ? 'This link is invalid or expired.' : 'Could not confirm this link. Try again.')
        return
      }
      setSpent(true)
      const user = data.user
      const metadata = user?.app_metadata
      const matchesIdentity = signup ? isStudentEmail(user?.email, studentDomains)
        : !!link.invitationId && (metadata?.campuslink_admin_invitation === link.invitationId ||
          metadata?.campuslink_super_setup === link.invitationId)
      if (!data.session || !user?.email_confirmed_at || data.session.user.id !== user.id || !matchesIdentity) {
        if (data.session) await supabase.auth.signOut({ scope: 'local' })
        setError('Could not verify the account for this link.')
        return
      }
      onVerified()
    } catch { setError('Could not connect. Try again.') }
    finally { processing.current = false; setBusy(false) }
  }

  return <AuthShell titleId={title}><div className="student-auth-body">
    <h1 id={title}>{signup ? 'Confirm your student email' : 'Confirm your administrator invitation'}</h1>
    {error && <p className="student-auth-notice" role="alert">{error}</p>}
    {link.token && !spent ? <ActionButton variant="primary" pending={busy} onClick={() => void confirm()}>
      {signup ? 'Confirm email' : 'Continue to setup'}
    </ActionButton> : <p>{signup ? 'Request a fresh confirmation from the signup screen.'
      : 'Ask the project owner for a fresh invitation.'}</p>}
    <Link to={signup ? '/signup' : '/login'}>{signup ? 'Return to signup' : 'Return to sign in'}</Link>
  </div></AuthShell>
}
