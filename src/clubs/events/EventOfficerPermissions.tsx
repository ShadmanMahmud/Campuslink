import { useCallback, useRef, useState } from 'react'
import { getExecutionOfficerPermissions, setEventPermissionFlags, setExecutionOfficerPermissions } from './eventExecutionApi'
import { eventError } from './eventErrors'
import useEventRead from './useEventRead'

export default function EventOfficerPermissions({ club, appointment }: { club: string; appointment: string }) {
  const [open, setOpen] = useState(false)
  return <details className="event-management-disclosure" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Event permissions</summary>
    {open && <PermissionEditor key={appointment} club={club} appointment={appointment} />}
  </details>
}

const permissionLabels = { proposal: 'Propose Events', invitations: 'Invite Event Participants', withdrawal: 'Withdraw Issued Invitations',
  removal: 'Remove Event Participants', walk_ins: 'Register Walk-in Participants', attendance: 'Manage Attendance' } as const
type Permission = keyof typeof permissionLabels
type Flags = Record<Permission, boolean>
const permissionGroups: { label: string; options: Permission[] }[] = [
  { label: 'Planning', options: ['proposal'] },
  { label: 'Participants and invitations', options: ['invitations', 'withdrawal', 'removal'] },
  { label: 'Event operations', options: ['walk_ins', 'attendance'] },
]

function PermissionEditor({ club, appointment }: { club: string; appointment: string }) {
  const [revision, setRevision] = useState(0)
  const [draft, setDraft] = useState<Flags | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const lock = useRef(false)
  const load = useCallback((signal: AbortSignal) => getExecutionOfficerPermissions(club, appointment, signal), [club, appointment])
  const read = useEventRead(appointment, load, revision)
  const recorded = read?.data
  const values = recorded && (draft ?? { attendance: recorded.attendance, walk_ins: recorded.walk_ins,
    proposal: recorded.proposal ?? false, invitations: recorded.invitations ?? false,
    withdrawal: recorded.withdrawal ?? false, removal: recorded.removal ?? false })
  const legacy = read?.data?.proposal === undefined
  return <>
    {!read && <p role="status">Loading Event permissions…</p>}
    {read?.error && <p role="alert">{read.error}</p>}
    {message && <p role="status">{message}</p>}
    {values && <form className="auth-form officer-event-form" onSubmit={async event => {
      event.preventDefault()
      if (!draft || lock.current) return
      lock.current = true
      setBusy(true)
      setMessage('')
      try {
        if (legacy) await setExecutionOfficerPermissions(club, appointment, draft.attendance, draft.walk_ins)
        else await setEventPermissionFlags(club, appointment, draft)
        setMessage('Event permissions saved.')
      } catch (failure) { setMessage(eventError(failure)) }
      finally { lock.current = false; setBusy(false); setDraft(null); setRevision(value => value + 1) }
    }}>
      {permissionGroups.filter(group => !legacy || group.label === 'Event operations').map(group => <fieldset key={group.label} disabled={busy}>
        <legend>{group.label}</legend>
        {group.options.map(key => <label className="clubs-checkbox" key={key}>
          <input type="checkbox" checked={values[key]} onChange={event => setDraft({...values, [key]: event.target.checked})} />
          <span>{permissionLabels[key]}</span>
        </label>)}
      </fieldset>)}
      <div className="clubs-actions">
        <button className="auth-button" disabled={busy || !draft}>Save Event Permissions</button>
        <button type="button" className="clubs-secondary" disabled={busy || !draft} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>}
  </>
}
