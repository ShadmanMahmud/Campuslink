import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { ActionButton } from '../ui/InteractionControls'
import { AuthShell, PasswordField } from './StudentAuth'
import { TotpForm } from './AdministratorAuth'
import { isStudentEmail, legacyStudentDomains, studentEmailHint } from './studentEmail'

export const emailCodesEnabled = import.meta.env?.VITE_AUTH_EMAIL_CODES === 'true'
const configuredCooldown = Number(import.meta.env?.VITE_AUTH_EMAIL_RESEND_SECONDS)
const cooldown = Number.isInteger(configuredCooldown) && configuredCooldown > 0 ? configuredCooldown : 60

const maskEmail = (email: string) => `${email.slice(0, 1)}•••@${email.split('@')[1]}`

function authFeedback(code?: string) {
  if (code === 'otp_expired') return 'This code is invalid or expired. Request a new code and try again.'
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') return 'Too many requests. Wait before trying again.'
  if (code === 'weak_password' || code === 'same_password') return 'Choose a new password that meets the password requirements.'
  return 'CampusLink could not complete this request. Please try again.'
}

export function EmailCode({ email, recovery = false, changeEmail, onVerified }: {
  email: string; recovery?: boolean; changeEmail: () => void; onVerified: (id: string) => void
}) {
  const title = useId(), codeId = useId()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [deadline, setDeadline] = useState(() => Date.now() + cooldown * 1000)
  const [remaining, setRemaining] = useState(cooldown)
  const locked = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    const update = () => setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [deadline])
  async function run(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true); setError(''); setNotice('')
    try { await action() }
    catch { setError('CampusLink could not connect. Please try again.') }
    finally { locked.current = false; setBusy(false) }
  }
  return <AuthShell titleId={title}><div className="student-auth-body student-auth-confirmation">
    <h1 id={title} ref={heading} tabIndex={-1}>{recovery ? 'Verify your reset code' : 'Verify your email'}</h1>
    <p>Enter the six-digit code sent to {maskEmail(email)}.</p>
    <form className="student-auth-form" onSubmit={event => {
      event.preventDefault()
      const token = String(new FormData(event.currentTarget).get('code') ?? '').trim()
      if (!/^\d{6}$/.test(token)) { setError('Enter the six-digit code.'); return }
      void run(async () => {
        const { data, error } = await supabase.auth.verifyOtp({ email, token, type: recovery ? 'recovery' : 'email' })
        if (error || !data.session || !data.user?.email_confirmed_at || data.user.email?.toLowerCase() !== email) {
          if (data.session) await supabase.auth.signOut({ scope:'local' })
          setError(error ? authFeedback(error.code) : 'Could not confirm verification. Request a new code.')
          return
        }
        onVerified(data.user.id)
      })
    }}>
      <div className="student-auth-field"><label htmlFor={codeId}>Verification code</label>
        <input id={codeId} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required disabled={busy} />
      </div>
      {error && <p className="student-auth-notice" role="alert">{error}</p>}
      <ActionButton type="submit" variant="primary" pending={busy}>Verify</ActionButton>
    </form>
    {notice && <p role="status">{notice}</p>}
    <div className="cl-toolbar">
      <ActionButton variant="ghost" disabled={busy || remaining > 0} onClick={() => void run(async () => {
        const response = recovery
          ? await supabase.auth.resetPasswordForEmail(email, { redirectTo: new URL('/reset-password', window.location.origin).href })
          : await supabase.auth.resend({ type: 'signup', email })
        if (response.error) { setError(authFeedback(response.error.code)); return }
        setDeadline(Date.now() + cooldown * 1000); setRemaining(cooldown)
        setNotice('If the address is eligible, a new code will arrive shortly.')
      })}>{remaining > 0 ? `Resend in ${remaining}s` : 'Resend code'}</ActionButton>
      <ActionButton variant="ghost" disabled={busy} onClick={changeEmail}>Change email</ActionButton>
    </div>
  </div></AuthShell>
}

export function ForgotPassword({ onVerified, sharedLogin = false, studentDomains = legacyStudentDomains }: {
  onVerified: (id: string) => void; sharedLogin?: boolean; studentDomains?: readonly string[]
}) {
  const title = useId(), field = useId()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(false)
  const navigate = useNavigate()
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const address = String(new FormData(event.currentTarget).get('email') ?? '').trim().toLowerCase()
    if (!sharedLogin && !isStudentEmail(address, studentDomains)) { setError(studentEmailHint(studentDomains)); return }
    if (sharedLogin && !/^[^\s@]+@[^\s@]+$/.test(address)) { setError('Enter your email address.'); return }
    request.current = true
    setError(''); setBusy(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: new URL('/reset-password', window.location.origin).href })
      if (error) setError(authFeedback(error.code))
      else { setEmail(address); setSent(true) }
    } catch { setError('CampusLink could not connect. Please try again.') }
    finally { request.current = false; setBusy(false) }
  }
  if (sent && emailCodesEnabled) return <EmailCode email={email} recovery changeEmail={() => setSent(false)} onVerified={id => { onVerified(id); navigate('/reset-password', { replace: true }) }} />
  return <AuthShell titleId={title}><div className="student-auth-body">
    <h1 id={title}>{sent ? 'Check your email' : 'Reset your password'}</h1>
    {sent ? <p role="status">If the address is eligible, a reset link will arrive at {maskEmail(email)}.</p> :
      <form className="student-auth-form" onSubmit={send} noValidate>
        <div className="student-auth-field"><label htmlFor={field}>{sharedLogin ? 'Email address' : 'Taylor’s student email'}</label><input id={field} name="email" defaultValue={email} autoComplete="email" type="email" required disabled={busy} /></div>
        {error && <p className="student-auth-notice" role="alert">{error}</p>}
        <ActionButton type="submit" variant="primary" pending={busy}>{emailCodesEnabled ? 'Send reset code' : 'Send reset link'}</ActionButton>
      </form>}
    <Link to="/login">Return to sign in</Link>
  </div></AuthShell>
}

export function ResetPassword({ recoveryUser, signedInUser, onVerified, clearRecovery, sharedAccountActive = false, studentDomains = legacyStudentDomains }: {
  recoveryUser: string | null; signedInUser: string | null | undefined; onVerified: (id: string) => void; clearRecovery: () => void; sharedAccountActive?: boolean
  studentDomains?: readonly string[]
}) {
  const title = useId(), errorId = useId()
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const [linkToken, setLinkToken] = useState(() => {
    const tokens = new URLSearchParams(hash.slice(1)).getAll('recovery_token')
    return tokens.length === 1 && /^[A-Za-z0-9_-]{20,256}$/.test(tokens[0]) ? tokens[0] : null
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [requiresAuthenticator, setRequiresAuthenticator] = useState(false)
  const request = useRef(false)
  const valid = !!recoveryUser && signedInUser === recoveryUser
  useEffect(() => {
    const fragment = new URLSearchParams(hash.slice(1))
    if (!fragment.has('recovery_token')) return
    fragment.delete('recovery_token')
    navigate({ pathname, search, hash: fragment.toString() }, { replace: true })
  }, [hash, navigate, pathname, search])

  async function verifyLink() {
    if (!linkToken || request.current) return
    request.current = true
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: linkToken, type: 'recovery' })
      if (error) {
        if (error.code === 'otp_expired') setLinkToken(null)
        setError(error.code === 'otp_expired' ? 'This reset link is invalid or expired. Request a new reset.' : authFeedback(error.code))
        return
      }
      setLinkToken(null)
      if (!data.session || !data.user?.email_confirmed_at || data.session.user.id !== data.user.id) {
        if (data.session) await supabase.auth.signOut({ scope: 'local' })
        setError('Could not verify the recovery session. Request a new reset.')
        return
      }
      onVerified(data.user.id)
    } catch { setError('CampusLink could not connect. Please try again.') }
    finally { request.current = false; setBusy(false) }
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || request.current) return
    const fields = new FormData(event.currentTarget)
    const password = String(fields.get('password') ?? '')
    if (!password || password !== fields.get('confirmPassword')) { setError('Enter matching passwords.'); return }
    request.current = true
    setError(''); setBusy(true)
    try {
      const { data, error } = await supabase.auth.getUser()
      if (error || data.user?.id !== recoveryUser || !data.user.email_confirmed_at ||
        (!sharedAccountActive && !isStudentEmail(data.user.email, studentDomains))) {
        setError('This recovery session has expired. Request another reset.'); return
      }
      const result = await supabase.auth.updateUser({ password })
      if (result.error?.code === 'insufficient_aal') { setRequiresAuthenticator(true); return }
      if (result.error) { setError(authFeedback(result.error.code)); return }
      setSaved(true)
    } catch { setError('CampusLink could not connect. Please try again.') }
    finally { request.current = false; setBusy(false) }
  }
  async function finish() {
    setBusy(true); setError('')
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      clearRecovery()
    } catch { setError('Your password was saved. Try signing out again before returning to sign in.') }
    finally { setBusy(false) }
  }
  if (saved && signedInUser === null) return <Navigate to="/login" replace state={{ passwordReset: true }} />
  return <AuthShell titleId={title}><div className="student-auth-body">
    <h1 id={title}>{saved ? 'Password updated' : linkToken ? 'Confirm your password reset' : requiresAuthenticator && valid ? 'Verify your authenticator' : 'Choose a new password'}</h1>
    {error && <p id={errorId} role="alert" className="student-auth-notice">{error}</p>}
    {saved ? <ActionButton variant="primary" pending={busy} onClick={() => void finish()}>Return to sign in</ActionButton>
      : linkToken ? <ActionButton variant="primary" pending={busy} onClick={() => void verifyLink()}>Continue to reset password</ActionButton>
      : valid && requiresAuthenticator ? <>
        <p>Verify an enrolled authenticator before changing your password.</p>
        <TotpForm mode="signin" verified={async () => setRequiresAuthenticator(false)} />
      </> : valid ? <form className="student-auth-form" onSubmit={update}>
        <PasswordField name="password" label="New password" autoComplete="new-password" invalid={false} errorId={errorId} disabled={busy} />
        <PasswordField name="confirmPassword" label="Confirm new password" autoComplete="new-password" invalid={false} errorId={errorId} disabled={busy} />
        <ActionButton type="submit" variant="primary" pending={busy}>Save new password</ActionButton>
      </form> : signedInUser === undefined ? <p role="status">Checking recovery access…</p> :
        <p>This recovery session is unavailable. <Link to="/forgot-password">Request a new reset</Link>.</p>}
  </div></AuthShell>
}
