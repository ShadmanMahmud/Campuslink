import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { AuthError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { isStudentEmail, studentEmailHint } from './studentEmail'
import './auth.css'

function authErrorMessage(error: AuthError, signingUp: boolean): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'The email or password is incorrect. Please try again.'
    case 'email_not_confirmed':
      return 'Verify your student email using the link in your inbox, then try again.'
    case 'weak_password':
      return 'Your password does not meet the project’s password requirements. Try a stronger password.'
    case 'email_address_not_authorized':
      return 'Supabase could not send a verification email to this address. Ask the project administrator to check email delivery settings.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a little and try again.'
    default:
      return signingUp
        ? 'CampusLink could not complete sign-up. Please try again.'
        : 'CampusLink could not log you in. Please try again.'
  }
}

export default function AuthPage({ mode }: { mode: 'signup' | 'login' }) {
  const signingUp = mode === 'signup'
  const title = signingUp ? 'Sign up' : 'Log in'
  const { hash, search } = useLocation()
  const linkFailed = [hash.slice(1), search].some(
    (params) => new URLSearchParams(params).has('error'),
  )
  const [error, setError] = useState('')
  const [confirmationSent, setConfirmationSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email') ?? '').trim().toLowerCase()
    const password = String(fields.get('password') ?? '')
    setError('')

    if (!isStudentEmail(email)) {
      setError(studentEmailHint)
      return
    }
    if (!password) {
      setError('Enter your password.')
      return
    }
    if (signingUp && password !== fields.get('confirmPassword')) {
      setError('Your passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      if (signingUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: new URL('/login', window.location.origin).href },
        })
        if (error) {
          setError(authErrorMessage(error, true))
        } else if (data.session) {
          await supabase.auth.signOut({ scope: 'local' })
          setError('Email verification is unavailable. Please try again later.')
        } else {
          setConfirmationSent(true)
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) setError(authErrorMessage(error, false))
      }
    } catch {
      setError('CampusLink could not reach Supabase. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="container">
      <section className="auth-panel" aria-labelledby="auth-title">
        <h1 id="auth-title">{title}</h1>
        {confirmationSent ? (
          <>
            <p role="status">Check your student inbox for a verification link. Open it to confirm your email before logging in.</p>
            <Link to="/login">Go to log in</Link>
          </>
        ) : (
          <>
            <p>{studentEmailHint}</p>
            {linkFailed && (
              <p className="auth-error" role="alert">The verification link is invalid or expired. Try signing up again to request a new link.</p>
            )}
            <form className="auth-form" onSubmit={submit} noValidate>
              <label>
                Student email
                <input name="email" type="email" autoComplete="username" required />
              </label>
              <label>
                Password
                <input name="password" type="password" autoComplete={signingUp ? 'new-password' : 'current-password'} required />
              </label>
              {signingUp && (
                <label>
                  Confirm password
                  <input name="confirmPassword" type="password" autoComplete="new-password" required />
                </label>
              )}
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button className="auth-button" type="submit" disabled={submitting}>
                {submitting ? 'Please wait…' : title}
              </button>
            </form>
            <p>
              {signingUp ? 'Already registered? ' : 'New to CampusLink? '}
              <Link to={signingUp ? '/login' : '/signup'}>{signingUp ? 'Log in' : 'Sign up'}</Link>
            </p>
          </>
        )}
      </section>
    </main>
  )
}
