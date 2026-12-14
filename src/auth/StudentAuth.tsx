import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, BadgeCheck, CircleAlert, Eye, EyeOff, MailCheck } from 'lucide-react'
import type { AuthError, SignInWithPasswordCredentials, SignUpWithPasswordCredentials } from '@supabase/supabase-js'
import { ActionButton } from '../ui/InteractionControls'
import { CampusBrand } from '../ui/CampusBrand'
import { AuthCampusIllustration } from './AuthCampusIllustration'
import { isStudentEmail, legacyStudentDomains, studentEmailHint } from './studentEmail'
import './auth.css'
import './student-auth.css'

export type AuthMode = 'signup' | 'login'
type AuthIssue = Pick<AuthError, 'code'>
type FieldName = 'email' | 'password' | 'confirmPassword'
type Message = { text: string; field?: FieldName }

export type StudentAuthTransport = {
  signUp(credentials: SignUpWithPasswordCredentials): Promise<{ data: { session: unknown }; error: AuthIssue | null }>
  signInWithPassword(credentials: SignInWithPasswordCredentials): Promise<{ error: AuthIssue | null }>
  signOut(options: { scope: 'local' }): Promise<unknown>
}

function authErrorMessage(error: AuthIssue, signingUp: boolean, sharedLogin = false): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'The email or password is incorrect. Please try again.'
    case 'email_not_confirmed':
      return sharedLogin ? 'Verify your email using the link in your inbox, then try again.'
        : 'Verify your student email using the link in your inbox, then try again.'
    case 'weak_password':
      return 'Your password does not meet the project’s password requirements. Try a stronger password.'
    case 'email_address_not_authorized':
      return 'CampusLink could not send a verification email to this address. Contact the project administrator for help.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a little and try again.'
    default:
      return signingUp
        ? 'CampusLink could not complete sign-up. Please try again.'
        : 'CampusLink could not log you in. Please try again.'
  }
}

export function PasswordField({ name, label, autoComplete, invalid, errorId, disabled }: {
  name: 'password' | 'confirmPassword'
  label: string
  autoComplete: 'new-password' | 'current-password'
  invalid: boolean
  errorId: string
  disabled: boolean
}) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const fieldLabel = name === 'password' ? 'password' : 'password confirmation'
  return <div className="student-auth-field">
    <label htmlFor={id}>{label}</label>
    <div className="student-auth-password">
      <input id={id} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete}
        required disabled={disabled} spellCheck={false} autoCapitalize="none"
        aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined} />
      <button type="button" disabled={disabled} aria-controls={id} aria-label={`${visible ? 'Hide' : 'Show'} ${fieldLabel}`} title={`${visible ? 'Hide' : 'Show'} ${fieldLabel}`}
        onClick={() => setVisible(shown => !shown)}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  </div>
}

export function AuthShell({ children, titleId, showMobileBrand = true }: { children: ReactNode; titleId: string; showMobileBrand?: boolean }) {
  return <main className="student-auth container">
    <div className="student-auth-layout">
      <div className="student-auth-editorial">
        <div className="student-auth-story">
          <CampusBrand onNavy />
          <p className="student-auth-headline">Your campus.<br />Connected.</p>
          <p className="student-auth-summary">Explore events, find your people, and learn together.</p>
        </div>
        <AuthCampusIllustration />
      </div>
      <section className="student-auth-content" aria-labelledby={titleId}>
        {showMobileBrand && <div className="student-auth-mobile-brand"><CampusBrand /></div>}
        {children}
      </section>
    </div>
  </main>
}

export function StudentAuth({ mode, auth, verifyEmail, sharedLogin = false, studentDomains = legacyStudentDomains }: {
  mode: AuthMode; auth: StudentAuthTransport; sharedLogin?: boolean
  studentDomains?: readonly string[]
  verifyEmail?: (email: string, changeEmail: () => void) => ReactNode
}) {
  const signingUp = mode === 'signup'
  const title = signingUp ? 'Create your account' : 'Welcome back'
  const { hash, search } = useLocation()
  const linkFailed = [hash.slice(1), search].some(params => new URLSearchParams(params).has('error'))
  const [error, setError] = useState<Message | null>(null)
  const [confirmationSent, setConfirmationSent] = useState(false)
  const [verificationEmail, setVerificationEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const confirmationHeading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const emailId = useId()
  const emailHintId = useId()
  const errorId = useId()

  useEffect(() => {
    if (confirmationSent) confirmationHeading.current?.focus()
  }, [confirmationSent])

  useEffect(() => {
    if (!error?.field) return
    const input = formRef.current?.elements.namedItem(error.field)
    if (input instanceof HTMLInputElement) input.focus()
  }, [error])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email') ?? '').trim().toLowerCase()
    const password = String(fields.get('password') ?? '')
    setError(null)

    if ((signingUp || !sharedLogin) && !isStudentEmail(email, studentDomains)) {
      setError({ text: studentEmailHint(studentDomains), field: 'email' })
      return
    }
    if (!signingUp && sharedLogin && !/^[^\s@]+@[^\s@]+$/.test(email)) {
      setError({ text: 'Enter your email address.', field: 'email' })
      return
    }
    if (!password) {
      setError({ text: 'Enter your password.', field: 'password' })
      return
    }
    if (signingUp && password !== fields.get('confirmPassword')) {
      setError({ text: 'Your passwords do not match.', field: 'confirmPassword' })
      return
    }

    setSubmitting(true)
    try {
      if (signingUp) {
        const { data, error } = await auth.signUp({
          email,
          password,
          options: { emailRedirectTo: new URL('/login', window.location.origin).href },
        })
        if (error) {
          setError({ text: authErrorMessage(error, true) })
        } else if (data.session) {
          await auth.signOut({ scope: 'local' })
          setError({ text: 'Email verification is unavailable. Please try again later.' })
        } else {
          setVerificationEmail(email)
          setConfirmationSent(true)
        }
      } else {
        const { error } = await auth.signInWithPassword({ email, password })
        if (error?.code === 'email_not_confirmed' && verifyEmail && isStudentEmail(email, studentDomains)) {
          setVerificationEmail(email)
          setConfirmationSent(true)
        } else if (error) setError({ text: authErrorMessage(error, false, sharedLogin) })
      }
    } catch {
      setError({ text: 'CampusLink could not connect. Check your connection and try again.' })
    } finally {
      setSubmitting(false)
    }
  }

  if (confirmationSent && verifyEmail) return verifyEmail(verificationEmail, () => setConfirmationSent(false))
  return <AuthShell titleId={titleId}>
        {confirmationSent ? <div className="student-auth-body student-auth-confirmation">
          <span className="student-auth-mail"><MailCheck size={26} aria-hidden="true" /></span>
          <h1 id={titleId} ref={confirmationHeading} tabIndex={-1}>Check your student inbox</h1>
          <p role="status">Open the verification link in your student email to confirm your account before logging in.</p>
          <Link className="cl-button" data-variant="primary" to="/login">Go to log in<ArrowRight size={17} aria-hidden="true" /></Link>
        </div> : <div className="student-auth-body">
          <header className="student-auth-heading">
            <h1 id={titleId}>{title}</h1>
            <p><BadgeCheck size={17} aria-hidden="true" />{sharedLogin && !signingUp ? 'For Taylor’s students and authorized administrators.' : 'For verified Taylor’s University students only.'}</p>
          </header>
          {linkFailed && <p className="student-auth-notice" role="alert">
            <CircleAlert size={19} aria-hidden="true" />
            <span>The verification link is invalid or expired. <Link to="/signup">Sign up again</Link> to request a new link.</span>
          </p>}
          <form className="student-auth-form" ref={formRef} onSubmit={submit} noValidate aria-busy={submitting}>
            <div className="student-auth-field">
              <label htmlFor={emailId}>{sharedLogin && !signingUp ? 'Email' : 'Student email'}</label>
              <input id={emailId} name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
                required disabled={submitting} aria-invalid={error?.field === 'email' || undefined}
                aria-describedby={error?.field === 'email' ? errorId : emailHintId} />
              <small id={emailHintId}>{sharedLogin && !signingUp ? 'Use the email associated with your account.' : studentEmailHint(studentDomains)}</small>
            </div>
            <PasswordField name="password" label="Password" autoComplete={signingUp ? 'new-password' : 'current-password'}
              invalid={error?.field === 'password'} errorId={errorId} disabled={submitting} />
            {!signingUp && <Link className="student-auth-forgot" to="/forgot-password">Forgot password?</Link>}
            {signingUp && <PasswordField name="confirmPassword" label="Confirm password" autoComplete="new-password"
              invalid={error?.field === 'confirmPassword'} errorId={errorId} disabled={submitting} />}
            {error && <p className="student-auth-notice" id={errorId} role="alert"><CircleAlert size={19} aria-hidden="true" />{error.text}</p>}
            <ActionButton type="submit" variant="primary" pending={submitting}
              pendingLabel={signingUp ? 'Creating account…' : 'Logging in…'}>
              {signingUp ? 'Create account' : 'Sign in'}
            </ActionButton>
          </form>
          {submitting && <span className="workspace-visually-hidden" role="status">{signingUp ? 'Creating account…' : 'Logging in…'}</span>}
          <p className="student-auth-switch">
            {signingUp ? 'Already registered? ' : 'New to CampusLink? '}
            <Link to={signingUp ? '/login' : '/signup'}>{signingUp ? 'Sign in' : 'Create account'}</Link>
          </p>
        </div>}
  </AuthShell>
}
