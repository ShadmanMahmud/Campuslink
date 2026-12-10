import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { isStudentEmail, studentEmailHint } from '../../src/auth/studentEmail'
import { CampusBrand } from '../../src/ui/CampusBrand'
import { ActionButton, ResultState } from '../../src/ui/InteractionControls'
import { parseAppearance, useAppearance } from '../../src/workspaces/appearance'
import './onboarding-preview.css'

const demoCode = '482613'
const demoEmail = 'preview@example.invalid'
const fixtures = ['registration', 'existing-profile', 'recovery', 'incorrect', 'expired', 'recovery-expired', 'rate-limit', 'delivery-failure', 'save-failure', 'reset-failure'] as const
type Fixture = typeof fixtures[number]
type Step = 'login' | 'register' | 'verify' | 'verified' | 'profile' | 'campus' | 'recover' | 'recover-code' | 'reset' | 'reset-done'

const initialStep: Record<Fixture, Step> = {
  registration: 'register', 'existing-profile': 'profile', recovery: 'login', incorrect: 'verify',
  expired: 'verify', 'recovery-expired': 'recover-code', 'rate-limit': 'verify', 'delivery-failure': 'register', 'save-failure': 'profile', 'reset-failure': 'reset',
}
const titles: Record<Step, string> = {
  login: 'Log in', register: 'Create your account', verify: 'Verify your student email', verified: 'Email verified',
  profile: 'Complete your profile', campus: 'Profile complete', recover: 'Reset your password',
  'recover-code': 'Enter the recovery code', reset: 'Choose a new password', 'reset-done': 'Password reset',
}

function Password({ name, label }: { name: string; label: string }) {
  const [visible, setVisible] = useState(false)
  return <label>{label}<span className="onboarding-password">
    <input name={name} type={visible ? 'text' : 'password'} required autoComplete="off" />
    <button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  </span></label>
}

function AuthFlow({ fixture }: { fixture: Fixture }) {
  const [step, setStep] = useState<Step>(initialStep[fixture])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expired, setExpired] = useState(fixture === 'expired' || fixture === 'recovery-expired')
  const [rateLimited, setRateLimited] = useState(fixture === 'rate-limit')
  const [failedOnce, setFailedOnce] = useState(false)
  const [saving, setSaving] = useState(false)
  const [email, setEmail] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef(step)
  useEffect(() => {
    if (previousStep.current !== step) heading.current?.focus()
    previousStep.current = step
  }, [step])
  useEffect(() => () => clearTimeout(timer.current), [])

  function go(next: Step) {
    clearTimeout(timer.current)
    setSaving(false)
    setError('')
    setNotice('')
    setStep(next)
  }

  function resend() {
    setError('')
    setExpired(false)
    setRateLimited(true)
    setNotice('A new code was requested in this preview. Resend is now limited.')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '')
    setError('')
    setNotice('')
    if (step === 'register' || step === 'recover') {
      const address = field('email').trim()
      if (!isStudentEmail(address)) { setError(studentEmailHint); return }
      if (step === 'recover') { go('recover-code'); return }
      if (field('password').length < 8) { setError('Use at least eight characters for this preview.'); return }
      if (field('password') !== field('confirmation')) { setError('Passwords must match.'); return }
      if (fixture === 'delivery-failure' && !failedOnce) {
        setFailedOnce(true); setError('The verification email could not be sent. Try again.'); return
      }
      setEmail(address)
      go('verify')
    } else if (step === 'verify' || step === 'recover-code') {
      if (expired) { setError('This code expired. Request a new code.'); return }
      if (field('code').trim() !== demoCode) { setError('This code is incorrect. Check the code and try again.'); return }
      go(step === 'verify' ? 'verified' : 'reset')
    } else if (step === 'profile' || step === 'reset') {
      if (saving) return
      if (step === 'profile' && (!field('name').trim() || !field('programme').trim())) {
        setError('Enter a full name and course or programme.'); return
      }
      if (step === 'reset' && (field('password').length < 8 || field('password') !== field('confirmation'))) {
        setError('Use at least eight characters and make sure both passwords match.'); return
      }
      setSaving(true)
      timer.current = setTimeout(() => {
        setSaving(false)
        if (!failedOnce && ((step === 'profile' && fixture === 'save-failure') || (step === 'reset' && fixture === 'reset-failure'))) {
          setFailedOnce(true)
          setError(step === 'profile' ? 'Your profile could not be saved. Try again.' : 'Your password could not be reset. Try again.')
          return
        }
        go(step === 'profile' ? 'campus' : 'reset-done')
      }, 650)
    }
  }

  const codeStep = step === 'verify' || step === 'recover-code'
  return <section className="onboarding-card" aria-labelledby="onboarding-title">
    <CampusBrand />
    <h1 id="onboarding-title" ref={heading} tabIndex={-1}>{titles[step]}</h1>
    {step === 'login' && <div className="onboarding-actions">
      <ActionButton variant="primary" onClick={() => go('register')}>Create an account</ActionButton>
      <ActionButton variant="ghost" onClick={() => go('recover')}>Forgot password?</ActionButton>
    </div>}
    {step === 'verified' && <><p>Your student email is verified in this preview.</p><ActionButton variant="primary" onClick={() => go('profile')}>Complete profile</ActionButton></>}
    {step === 'campus' && <p>Your profile is complete. Campus access is now available in this preview.</p>}
    {step === 'reset-done' && <p>Your new password was accepted in this preview.</p>}
    {['register', 'recover', 'verify', 'recover-code', 'profile', 'reset'].includes(step) && <form onSubmit={submit} noValidate aria-busy={saving} key={step}>
      {(step === 'register' || step === 'recover') && <label>University email<input name="email" type="email" required placeholder="@sd.taylors.edu.my" autoComplete="off" /></label>}
      {step === 'recover-code' && <p>If the address is eligible, it will receive recovery instructions.</p>}
      {codeStep && <>
        <p>Preview code <strong>{demoCode}</strong>.</p>
        <label>{step === 'verify' ? 'Verification code' : 'Recovery code'}<input name="code" inputMode="numeric" maxLength={6} required autoComplete="off" /></label>
        <ActionButton variant="ghost" onClick={resend} disabled={rateLimited}>Resend code</ActionButton>
        {rateLimited && <small>Resend limit reached. Try again later.</small>}
      </>}
      {step === 'profile' && <>
        <p>Complete your profile to unlock campus features.</p>
        <label>Full name<input name="name" required /></label>
        <label>Course or programme<input name="programme" required /></label>
        <dl><div><dt>Student ID</dt><dd>Demo student</dd></div><div><dt>Verified email</dt><dd>{email || demoEmail}</dd></div>
          <div><dt>University</dt><dd>Taylor’s University</dd></div></dl>
        <p>Profile photo is optional.</p>
      </>}
      {(step === 'register' || step === 'reset') && <><Password name="password" label={step === 'reset' ? 'New password' : 'Password'} /><Password name="confirmation" label="Confirm password" /></>}
      {error && <ResultState kind="error">{error}</ResultState>}
      {notice && <p role="status">{notice}</p>}
      <ActionButton variant="primary" type="submit" pending={saving} pendingLabel={step === 'profile' ? 'Saving profile…' : 'Resetting password…'}>
        {step === 'profile' ? 'Save and continue' : step === 'register' ? 'Send verification code' : step === 'recover' ? 'Request recovery code' : step === 'reset' ? 'Reset password' : 'Verify code'}
      </ActionButton>
    </form>}
    {step !== 'login' && <div className="onboarding-actions">
      {step === 'profile' && <ActionButton variant="ghost" onClick={() => { setError('Complete your profile before opening Campus Home.'); heading.current?.focus() }}>Try opening Campus Home</ActionButton>}
      <ActionButton variant="ghost" onClick={() => go('login')}>{step === 'profile' || step === 'campus' ? 'Log out' : 'Back to login'}</ActionButton>
    </div>}
  </section>
}

export function OnboardingPreview({ params }: { params: URLSearchParams }) {
  const [fixture, setFixture] = useState(() => fixtures.find(item => item === params.get('fixture')) ?? 'registration')
  const { appearance, selectAppearance } = useAppearance(parseAppearance(params.get('theme')))
  return <main className="onboarding-preview container">
    <header><p>Interactive design preview · Synthetic data</p><div className="onboarding-actions">
      <label>Scenario<select value={fixture} onChange={event => setFixture(fixtures.find(item => item === event.target.value) ?? 'registration')}>
        {fixtures.map(item => <option key={item} value={item}>{item.replaceAll('-', ' ')}</option>)}
      </select></label>
      <label>Appearance<select value={appearance} onChange={event => selectAppearance(parseAppearance(event.target.value))}>
        <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
      </select></label>
    </div></header>
    <AuthFlow key={fixture} fixture={fixture} />
  </main>
}
