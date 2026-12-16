import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { AuthShell, PasswordField } from './StudentAuth'
import '../admin/administratorAccounts.css'

type TotpFactor = { id: string; friendly_name?: string }
type Enrolled = { id: string; secret: string; qrCode?: string }

async function listTotp() {
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error) throw error
  return data.totp
}

export function TotpForm({ mode, verified }: { mode: 'signin' | 'setup' | 'backup'; verified: () => Promise<void> }) {
  const codeLabel = useId(), factorLabel = useId()
  const [selected, setSelected] = useState('')
  const [newFactor, setFactor] = useState<Enrolled>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const held = useRef(false)
  const load = useCallback(async () => mode === 'backup' ? [] : listTotp(), [mode])
  const factors = useAsyncLoad(load, 'Could not load your authenticators.', attempt, 0)
  const verifiedFactors: TotpFactor[] = factors?.data ?? []
  const factor = newFactor?.id ?? (selected || verifiedFactors[0]?.id)
  const allowEnroll = !newFactor && (mode === 'backup' || (mode === 'setup' && factors?.data && !verifiedFactors.length))

  async function run(action: () => Promise<void>, message: string) {
    if (held.current) return
    held.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch { setError(message) }
    finally { held.current = false; setBusy(false) }
  }

  async function enroll() {
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp', issuer: 'CampusLink', friendlyName: 'CampusLink ' + (mode === 'backup' ? 'backup ' : '') + Date.now(),
    })
    if (error) throw error
    const qrCode = /^data:image\/svg\+xml;(?:utf-8,|base64,)/i.test(data.totp.qr_code) ? data.totp.qr_code : undefined
    setFactor({ id: data.id, secret: data.totp.secret, qrCode })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const code = String(form.get('code') ?? '').trim()
    if (!factor || !/^\d{6}$/.test(code)) { setError('Enter the six-digit authenticator code.'); return }
    void run(async () => {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor, code })
      if (error) throw error
      await verified()
      setFactor(undefined)
    }, 'The code could not be verified or applied. Try a new code or contact the project owner.')
  }

  if (!factors && mode !== 'backup') return <ResultState kind="loading">Checking your authenticators…</ResultState>
  if (factors?.error && mode !== 'backup') return <ResultState kind="error" retry={() => setAttempt(value => value + 1)}>{factors.error}</ResultState>

  return <div className="student-auth-form">
    {allowEnroll && <ActionButton type="button" variant="primary" pending={busy}
      onClick={() => void run(enroll, 'Could not start authenticator enrollment.')}>
      {mode === 'backup' ? 'Add backup authenticator' : 'Set up authenticator'}
    </ActionButton>}
    {mode === 'signin' && !factor && <ResultState kind="error">Contact the project owner to recover administrator access.</ResultState>}
    {newFactor && <div className="student-auth-field">
      {newFactor.qrCode && <img className="administrator-setup-qr" src={newFactor.qrCode} alt="Scan with your authenticator app" width={160} height={160} />}
      <p>Use this key for manual setup in your authenticator app.</p>
      <code className="administrator-setup-key">{newFactor.secret}</code>
    </div>}
    {factor && <form className="student-auth-form" onSubmit={submit}>
      {!newFactor && verifiedFactors.length > 1 && <div className="student-auth-field">
        <label htmlFor={factorLabel}>Authenticator</label>
        <select id={factorLabel} value={factor} onChange={event => setSelected(event.target.value)} disabled={busy}>
          {verifiedFactors.map((item, index) => <option key={item.id} value={item.id}>{item.friendly_name || 'Authenticator ' + (index + 1)}</option>)}
        </select>
      </div>}
      <div className="student-auth-field">
        <label htmlFor={codeLabel}>Authenticator code</label>
        <input id={codeLabel} name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
          required maxLength={6} disabled={busy} />
      </div>
      <ActionButton variant="primary" type="submit" pending={busy}>Verify code</ActionButton>
    </form>}
    {error && <ResultState kind="error">{error}</ResultState>}
  </div>
}

async function loadAdministratorRecoveryReference(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('campuslink_admin_recovery_reference').abortSignal(signal)
  if (error) throw error
  return typeof data?.account === 'string' && typeof data?.session === 'string'
    ? { account: data.account, session: data.session } : null
}

export function AdministratorMfa({ refresh }: { refresh: () => void }) {
  const title = useId()
  const [attempt, setAttempt] = useState(0)
  const [checking, setChecking] = useState(false)
  const [refreshError, setRefreshError] = useState(false)
  // MFA verification refreshes App's account guard and can remount this screen.
  // Read the reference from the current Auth session when the guard returns here.
  const recovery = useAsyncLoad(loadAdministratorRecoveryReference,
    'Could not check for administrator recovery instructions.', attempt)
  const reference = recovery?.data

  async function checkRecovery() {
    setChecking(true)
    setRefreshError(false)
    try {
      const { error } = await supabase.auth.refreshSession()
      if (error) throw error
      refresh()
    } catch { setRefreshError(true) }
    finally { setChecking(false) }
  }
  return <AuthShell titleId={title} showMobileBrand={false}><div className="student-auth-body">
    <h1 id={title}>Verify administrator access</h1>
    <p>Use your approved authenticator. Contact the project owner if you need recovery.</p>
    {reference && <div className="student-auth-field">
      <p role="status">Backup authenticator verified. If you lost your approved device, give the project owner these recovery references through your agreed support channel.</p>
      <code className="administrator-setup-key">Account {reference.account}<br />Session {reference.session}</code>
      <ActionButton variant="ghost" pending={checking} onClick={() => void checkRecovery()}>Check recovery status</ActionButton>
      {refreshError && <ResultState kind="error">Could not refresh your session. Try checking recovery status again.</ResultState>}
    </div>}
    {recovery?.error && <ResultState kind="error" retry={() => setAttempt(value => value + 1)}>{recovery.error}</ResultState>}
    <TotpForm mode="signin" verified={async () => refresh()} />
  </div></AuthShell>
}

export function AdministratorSetup({ userId, active, refresh }: { userId: string; active: boolean; refresh: () => void }) {
  const title = useId(), nameLabel = useId(), errorLabel = useId()
  const [link] = useState(() => {
    const url = new URL(window.location.href)
    return { id: url.searchParams.get('invitation'), proof: url.searchParams.get('proof') }
  })
  const [name, setName] = useState('')
  const [passwordSaved, setPasswordSaved] = useState(false)
  const [finished, setFinished] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const load = useCallback(async (signal: AbortSignal) => {
    if (!userId) return { state: 'invalid' }
    if (link.id && link.proof) {
      const claim = await supabase.rpc('campuslink_claim_administrator_setup', {
        p_id: link.id, p_proof: link.proof,
      }).abortSignal(signal)
      if (claim.error) throw claim.error
      const url = new URL(window.location.href)
      url.searchParams.delete('proof')
      url.searchParams.delete('invitation')
      window.history.replaceState(window.history.state, '', url)
      if (claim.data !== 'ready') return { state: String(claim.data) }
    }
    const { data, error } = await supabase.rpc('campuslink_resume_administrator_setup').abortSignal(signal)
    if (error) throw error
    return { state: String(data?.state), passwordSet: data?.password_set === true, name: typeof data?.name === 'string' ? data.name : '' }
  }, [link, userId])
  const linkStatus = useAsyncLoad(load, 'Could not verify your invitation.')
  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!userId || linkStatus?.data?.state !== 'ready' || saving.current) return
    const fields = new FormData(event.currentTarget)
    const displayName = String(fields.get('fullName') ?? '').trim()
    const password = String(fields.get('password') ?? '')
    if (!displayName || (!linkStatus.data.passwordSet && (password.length < 12 || password !== fields.get('confirmPassword')))) {
      setError('Enter your name and matching passwords of at least 12 characters.')
      return
    }
    saving.current = true
    setBusy(true)
    setError('')
    try {
      if (!linkStatus.data.passwordSet) {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
      }
      setName(displayName)
      setPasswordSaved(true)
    } catch { setError('Could not save your password. Check the password requirements and try again.') }
    finally { saving.current = false; setBusy(false) }
  }
  async function activate() {
    const { error } = await supabase.rpc('campuslink_activate_administrator', {
      p_id: null, p_proof: null, p_name: name,
    })
    if (error) throw error
    setFinished(true)
    refresh()
  }
  const problem = linkStatus?.data?.state === 'expired' ? 'This invitation expired. Ask for a new link.'
    : linkStatus?.data?.state === 'revoked' ? 'This invitation was revoked.'
    : linkStatus?.data?.state === 'used' ? 'This invitation has already been used.'
    : 'Open the latest invitation email to continue.'
  return <AuthShell titleId={title} showMobileBrand={false}><div className="student-auth-body">
    <h1 id={title}>Set up your administrator account</h1>
    {finished || (active && linkStatus?.data?.state === 'used') ?
      <><p role="status">Your account is ready.</p><Link to="/clubs/admin">Open University Administration</Link></>
      : linkStatus?.error ? <ResultState kind="error">{linkStatus.error}</ResultState>
      : !linkStatus ? <ResultState kind="loading">Checking your invitation…</ResultState>
      : linkStatus.data?.state !== 'ready' ? <><ResultState kind="error">{problem}</ResultState><Link to="/login">Return to sign in</Link></>
      : passwordSaved ? <><p>Verify an authenticator to activate your account.</p><TotpForm mode="setup" verified={activate} /></>
      : <form className="student-auth-form" onSubmit={savePassword}>
        <div className="student-auth-field"><label htmlFor={nameLabel}>Full name</label>
          <input id={nameLabel} name="fullName" autoComplete="name" defaultValue={linkStatus.data.name} required maxLength={120} disabled={busy} />
        </div>
        {linkStatus.data.passwordSet ? <p role="status">Your password is saved. Continue with your authenticator.</p> : <>
          <PasswordField name="password" label="New password" autoComplete="new-password" invalid={Boolean(error)} errorId={errorLabel} disabled={busy} />
          <PasswordField name="confirmPassword" label="Confirm new password" autoComplete="new-password" invalid={Boolean(error)} errorId={errorLabel} disabled={busy} />
          <small>Use at least 12 characters.</small>
        </>}
        {error && <p id={errorLabel} role="alert" className="student-auth-notice">{error}</p>}
        <ActionButton variant="primary" type="submit" pending={busy}>Continue to authenticator</ActionButton>
        <Link to="/login">Cancel setup</Link>
      </form>}
  </div></AuthShell>
}

export function AdministratorBackup() {
  const [saved, setSaved] = useState(false)
  return <section className="admin-overview administrator-security">
    <h2>Authenticator settings</h2>
    <p>Keep a second authenticator on a separate device. The project owner can use it to restore access if you lose your approved device.</p>
    {saved ? <ResultState kind="empty">Backup authenticator verified. Keep it available for the recovery procedure.</ResultState>
      : <TotpForm mode="backup" verified={async () => setSaved(true)} />}
  </section>
}
