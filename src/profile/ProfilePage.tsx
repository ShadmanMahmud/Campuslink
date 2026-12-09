import { useEffect, useState, type FormEvent } from 'react'
import { loadStudentProfile, saveStudentProfile } from './studentProfile'

import { Link } from 'react-router-dom'
import { ActionButton } from '../ui/InteractionControls'
import './student.css'

type Profile = Awaited<ReturnType<typeof loadStudentProfile>>

export default function ProfilePage({ userId, onSaved }: { userId: string; onSaved?: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [original,setOriginal] = useState<Profile | null>(null)
  const [editing,setEditing] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const controller = new AbortController()

    loadStudentProfile(userId, controller.signal)
      .then((profile) => {
        if (!controller.signal.aborted) { setOriginal(profile); setProfile(profile) }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : 'Could not load your profile. Please try again.')
        }
      })

    return () => controller.abort()
  }, [userId, attempt])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || saving) return

    setSaving(true)
    setSaved(false)
    setSaveError('')

    try {
      const details = await saveStudentProfile(profile.id, {
        full_name: (profile.full_name ?? '').trim(),
        course: (profile.course ?? '').trim(),
      })
      setProfile({ ...profile, ...details })
      setOriginal({ ...profile, ...details }); setEditing(false)
      setSaved(true)
      onSaved?.()
    } catch {
      setSaveError('Could not save your profile. Your edits are still here. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="container student-page">
      <section aria-labelledby="profile-title">
        <h1 id="profile-title">Student Profile</h1>
        {loadError ? (
          <>
            <p className="auth-error" role="alert">{loadError}</p>
            <button className="auth-button" type="button" onClick={() => {
              setLoadError('')
              setAttempt(attempt + 1)
            }}>Try again</button>
          </>
        ) : profile ? (
          <><header className="student-identity"><span aria-hidden="true" className="student-avatar">{original?.full_name?.trim().split(/\s+/).slice(0,2).map((name: string)=>name[0]).join('') || '•'}</span><div><h2>{original?.full_name || 'Student'}</h2><p>{original?.course}</p><small>Verified student</small></div></header>
          {editing ? <form className="auth-form profile-form" onSubmit={save} onChange={() => setSaved(false)}>
            <label>
              Full name
              <input
                name="fullName"
                value={profile.full_name ?? ''}
                onChange={(event) => setProfile({ ...profile, full_name: event.target.value })}
                autoComplete="name"
                disabled={saving}
              />
            </label>
            <label>
              Course / programme
              <input
                name="course"
                value={profile.course ?? ''}
                onChange={(event) => setProfile({ ...profile, course: event.target.value })}
                disabled={saving}
              />
            </label>

            {saveError && <p className="auth-error" role="alert">{saveError}</p>}
            {saved && <p className="profile-success" role="status">Profile saved.</p>}
            <button className="auth-button" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          <ActionButton disabled={saving} onClick={()=>{setProfile(original);setEditing(false);setSaveError('')}}>Cancel</ActionButton>
          </form> : <div><ActionButton onClick={()=>{setEditing(true);setSaved(false)}}>Edit personal information</ActionButton>{saved && <p role="status">Profile saved.</p>}</div>}
          <h2>Verified university identity</h2><dl>{[['University',profile.university],['Student ID',profile.student_id],['University email',profile.email]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          <h2>Personal activity</h2><nav aria-label="Personal activity"><Link to="/clubs/my-events">My Events</Link><Link to="/clubs/invitations">My Invitations</Link><Link to="/marketplace/mine">My Listings</Link></nav></>
        ) : <p role="status">Loading your profile…</p>}
      </section>
    </main>
  )
}
