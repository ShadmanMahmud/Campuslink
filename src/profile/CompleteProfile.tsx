import { useCallback, useRef, useState, type FormEvent } from 'react'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { VisualAvatar } from '../ui/VisualMedia'
import useAsyncLoad from '../lib/useAsyncLoad'
import { loadStudentProfile, saveStudentProfile, profileIsComplete } from './studentProfile'
import '../auth/student-auth.css'

export default function CompleteProfile({ userId, onSaved }: { userId: string; onSaved: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const load = useCallback((signal: AbortSignal) => loadStudentProfile(userId, signal), [userId])
  const read = useAsyncLoad(load, 'Could not load your verified profile.', attempt)
  const profile = read?.data
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || locked.current) return
    const fields = new FormData(event.currentTarget)
    const details = { full_name: String(fields.get('name') ?? '').trim(), course: String(fields.get('course') ?? '').trim() }
    if (!profileIsComplete(details)) { setError('Enter your full name and programme.'); return }
    locked.current = true
    setBusy(true); setError('')
    try {
      const saved = await saveStudentProfile(userId, details)
      if (!profileIsComplete(saved)) throw new Error('Incomplete profile')
      onSaved()
    } catch { setError('Could not save your profile. Your changes are still here. Please try again.') }
    finally { locked.current = false; setBusy(false) }
  }
  return <main className="container student-onboarding">
    <h1>Complete your profile</h1>
    <p>Add your full name and programme to start using CampusLink.</p>
    {!read && <ResultState kind="loading">Loading your profile…</ResultState>}
    {read?.error && <ResultState kind="error" retry={() => setAttempt(value => value + 1)}>{read.error}</ResultState>}
    {profile && <>
      <VisualAvatar name={profile.full_name || profile.student_id} />
      <dl className="student-onboarding-identity">
        <div><dt>University</dt><dd>{profile.university}</dd></div>
        <div><dt>Student email</dt><dd>{profile.email}</dd></div>
        <div><dt>Student ID</dt><dd>{profile.student_id}</dd></div>
      </dl>
      <form className="student-auth-form" onSubmit={submit}>
        <label className="student-auth-field">Full name<input name="name" autoComplete="name" maxLength={160} defaultValue={profile.full_name ?? ''} required disabled={busy} /></label>
        <label className="student-auth-field">Course or programme<input name="course" maxLength={160} defaultValue={profile.course ?? ''} required disabled={busy} /></label>
        {error && <p role="alert" className="student-auth-notice">{error}</p>}
        <ActionButton type="submit" variant="primary" pending={busy}>Continue</ActionButton>
      </form>
    </>}
  </main>
}
