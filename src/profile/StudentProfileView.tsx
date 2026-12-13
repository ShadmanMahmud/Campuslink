import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BadgeCheck, CalendarDays, CircleAlert, ContactRound, GraduationCap, LockKeyhole, Mail, Pencil, Store, Ticket } from 'lucide-react'
import { BentoGrid, VisualCard } from '../ui/EditorialLayout'
import { ActionButton, ResultState, StatusBadge } from '../ui/InteractionControls'
import { VisualAvatar } from '../ui/VisualMedia'
import './student.css'

type ProfileDetails = { full_name: string | null; course: string | null }
type ProfileIdentity = ProfileDetails & { university: string; student_id: string; email: string }

const activityLinks = [
  { to: '/clubs/my-events', label: 'My Events', icon: CalendarDays, tone: 'blue' },
  { to: '/clubs/invitations', label: 'My Invitations', icon: Ticket, tone: 'sage' },
  { to: '/marketplace/mine', label: 'My Listings', icon: Store, tone: 'amber' },
]

export function StudentProfileView({ profile, loadError, retry, saveDetails, photoSrc, photoControls, photoSettings }: {
  profile: ProfileIdentity | null
  loadError?: string
  retry: () => void
  saveDetails: (details: ProfileDetails) => Promise<void>
  photoSrc?: string
  photoControls?: ReactNode
  photoSettings?: ReactNode
}) {
  const [draft, setDraft] = useState<{ full_name: string; course: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saved, setSaved] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const restoreFocus = useRef(false)
  const editing = draft !== null

  useEffect(() => {
    if (editing) firstField.current?.focus()
    else if (restoreFocus.current) {
      editButton.current?.focus()
      restoreFocus.current = false
    }
  }, [editing])

  function finishEditing() {
    restoreFocus.current = true
    setDraft(null)
    setSaveError('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || saving) return
    setSaving(true)
    setSaveError('')
    try {
      await saveDetails({ full_name: draft.full_name.trim(), course: draft.course.trim() })
      finishEditing()
      setSaved(true)
    } catch {
      setSaveError('Could not save your profile. Your edits are still here. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return <main className="container student-profile">
    <BentoGrid>
      {profile ? <>
        <header className="student-profile-masthead" data-wide>
          <div className="student-profile-portrait">
            <svg className="student-profile-art" viewBox="0 0 160 160" aria-hidden="true" focusable="false">
              <path d="M-25 148 147-24M0 174 173 1M31 192 190 32" stroke="currentColor" opacity=".26" />
              <circle cx="80" cy="80" r="69" stroke="currentColor" fill="none" opacity=".47" />
              <path d="M129 131h14m-7-7v14M23 23h10m-5-5v10" stroke="currentColor" />
            </svg>
            <div className="student-profile-photo-anchor">
              <VisualAvatar name={profile.full_name} photoSrc={photoSrc} className="student-profile-avatar" />
              {photoControls}
            </div>
          </div>
          <div className="student-profile-heading">
            <h1>Student Profile</h1>
            <h2>{profile.full_name?.trim() || 'Student'}</h2>
            <StatusBadge state="verified" tone="success"><BadgeCheck size={15} aria-hidden="true" />Verified student</StatusBadge>
            {photoSettings}
          </div>
        </header>
        <VisualCard title="Personal information" icon={<ContactRound size={19} aria-hidden="true" />}>
          {draft ? <form className="student-profile-form" onSubmit={save}>
            <label>Full name
              <input ref={firstField} name="fullName" value={draft.full_name} autoComplete="name" disabled={saving}
                onChange={event => setDraft({ ...draft, full_name: event.target.value })} />
            </label>
            <label>Programme
              <input name="course" value={draft.course} disabled={saving}
                onChange={event => setDraft({ ...draft, course: event.target.value })} />
            </label>
            {saveError && <p className="student-profile-save-error" role="alert"><CircleAlert size={17} aria-hidden="true" />{saveError}</p>}
            <div className="student-profile-actions">
              <ActionButton type="submit" variant="primary" pending={saving} pendingLabel="Saving…">Save profile</ActionButton>
              <ActionButton disabled={saving} onClick={finishEditing}>Cancel</ActionButton>
            </div>
          </form> : <>
            <dl className="student-profile-fields">
              <div><dt>Full name</dt><dd>{profile.full_name?.trim() || 'Not provided'}</dd></div>
              <div><dt>Programme</dt><dd>{profile.course?.trim() || 'Not provided'}</dd></div>
            </dl>
            <div className="student-profile-actions">
              <ActionButton ref={editButton} onClick={() => {
                setSaved(false)
                setDraft({ full_name: profile.full_name ?? '', course: profile.course ?? '' })
              }}><Pencil size={15} aria-hidden="true" />Edit personal information</ActionButton>
              {saved && <p className="student-profile-saved" role="status">Profile saved.</p>}
            </div>
          </>}
        </VisualCard>
        <VisualCard title="Verified university identity" icon={<GraduationCap size={20} aria-hidden="true" />}>
          <p className="student-profile-locked"><LockKeyhole size={13} aria-hidden="true" />Read-only · Managed by your university account</p>
          <dl className="student-profile-fields">
            <div><dt>University</dt><dd>{profile.university}</dd></div>
            <div><dt>Student ID</dt><dd>{profile.student_id}</dd></div>
            <div><dt><Mail size={14} aria-hidden="true" />University email</dt><dd>{profile.email}</dd></div>
          </dl>
        </VisualCard>
        <VisualCard title="Personal activity" wide>
          <nav className="student-profile-links" aria-label="Personal activity">
            {activityLinks.map(({ to, label, icon: Icon, tone }) => <Link key={to} to={to} data-tone={tone}>
              <Icon size={19} aria-hidden="true" />{label}<ArrowUpRight size={16} aria-hidden="true" />
            </Link>)}
          </nav>
        </VisualCard>
      </> : <section className="cl-visual-card student-profile-loading" data-wide>
        <h1>Student Profile</h1>
        {loadError
          ? <ResultState kind="error" retry={retry}>{loadError}</ResultState>
          : <ResultState kind="loading">Loading your profile…</ResultState>}
      </section>}
    </BentoGrid>
  </main>
}
