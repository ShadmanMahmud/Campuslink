import { useCallback, useEffect, useId, useRef, useState } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { useConfirmation } from '../ui/useConfirmation'
import { VisualAvatar } from '../ui/VisualMedia'
import { setEventPermissionFlags, setExecutionOfficerPermissions } from './events/eventExecutionApi'
import { authorizationLost, eventErrorCode } from './events/eventErrors'
import { getManagedOfficers, updateOfficer, type ManagedOfficer } from './officersApi'
import { eventLabels, eventPermissionGroups, readOfficerEventPermissions, sameEventFlags, type EventFlags } from './officerPermissionModel'

export function ClubPermissionFields({ invites, members, busy, onInvites, onMembers }: {
  invites: boolean; members: boolean; busy: boolean; onInvites: (value: boolean) => void; onMembers: (value: boolean) => void
}) {
  return <>
    <label className="clubs-checkbox"><input type="checkbox" checked={members || invites} disabled={busy || members}
      onChange={event => onInvites(event.target.checked)} />Manage Invitations</label>
    <label className="clubs-checkbox"><input type="checkbox" checked={members} disabled={busy}
      onChange={event => onMembers(event.target.checked)} />Manage Members</label>
    <small>Manage Members includes Manage Invitations. All accepted Officers can publish posts.</small>
  </>
}

const appointmentUnavailable = 'This appointment is no longer available for editing. Refresh the Officer directory.'

export default function OfficerPermissionEditor({ clubId, officer, page, checkLeader, onSaved, onRecheck, cancel }: {
  clubId: string; officer: ManagedOfficer; page: number; checkLeader: () => Promise<void>;
  onSaved: () => void; onRecheck: () => void; cancel: () => void
}) {
  const appointmentId = officer.appointment_id
  const name = officer.full_name || 'Name unavailable'
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const confirmation = useConfirmation()
  const [revision, setRevision] = useState(0)
  const [draft, setDraft] = useState<{ invites: boolean; members: boolean; events: EventFlags | null }>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const readAppointment = useCallback(async (signal: AbortSignal) => {
    const accepted = await getManagedOfficers(clubId, 'accepted', page, signal)
    const current = accepted.find(row => row.appointment_id === appointmentId && row.student_uuid === officer.student_uuid)
    if (current?.status !== 'accepted' || !current.eligible_now) throw { code: 'PT409' }
    return current
  }, [clubId, page, appointmentId, officer.student_uuid])
  const load = useCallback(async (signal: AbortSignal) => {
    const current = await readAppointment(signal)
    const events = await readOfficerEventPermissions(clubId, appointmentId, signal)
    return { invites: current.manage_invitations, members: current.manage_members, events }
  }, [readAppointment, clubId, appointmentId])
  const read = useAsyncLoad(load, 'Could not load this Officer’s permissions.', revision, 0, permissionLoadError)
  const saved = read?.data
  const values = saved && (draft ?? { invites: saved.invites, members: saved.members, events: saved.events?.flags ?? null })
  const clubChanged = !!(saved && values && (values.invites !== saved.invites || values.members !== saved.members))
  const eventChanged = !!(saved?.events && values?.events && !sameEventFlags(saved.events.flags, values.events))
  useEffect(() => { heading.current?.focus() }, [appointmentId])

  async function save() {
    if (!saved || !values || (!clubChanged && !eventChanged)) return false
    setBusy(true)
    setNotice('')
    let step: 'check' | 'club' | 'event' = 'check'
    let clubSaved = false
    const signal = new AbortController().signal
    async function verifyEventFlags() {
      const recent = await readOfficerEventPermissions(clubId, appointmentId, signal)
      if (!saved?.events || !recent || recent.legacy !== saved.events.legacy ||
        !sameEventFlags(recent.flags, saved.events.flags)) throw { code: 'STALE_PERMISSIONS' }
    }
    try {
      await checkLeader()
      const latest = await readAppointment(signal)
      if (clubChanged && (latest.manage_invitations !== saved.invites || latest.manage_members !== saved.members)) throw { code: 'STALE_PERMISSIONS' }
      if (eventChanged) await verifyEventFlags()
      if (clubChanged) {
        step = 'club'
        await updateOfficer(clubId, appointmentId, values.invites, values.members)
        clubSaved = true
      }
      if (eventChanged && values.events) {
        step = 'event'
        if (clubSaved) await verifyEventFlags()
        if (saved.events?.legacy) await setExecutionOfficerPermissions(clubId, appointmentId, values.events.attendance, values.events.walk_ins)
        else await setEventPermissionFlags(clubId, appointmentId, values.events)
      }
      onSaved()
      return true
    } catch (error) {
      const message = step === 'event' ? (clubSaved ? 'Club permissions were saved. Event changes could not be confirmed.' : 'Event changes could not be confirmed.')
        : step === 'club' ? 'Club changes could not be confirmed. Event changes were not attempted.'
          : permissionLoadError(error)
      setNotice(message + ' Review the reloaded permissions before retrying.')
      setDraft(undefined)
      setRevision(value => value + 1)
      onRecheck()
      return false
    } finally { setBusy(false) }
  }
  return <section className="officer-permission-editor" aria-labelledby={id + '-title'}>
    <header className="officer-permission-heading">
      <VisualAvatar name={name} />
      <div><h3 ref={heading} tabIndex={-1} id={id + '-title'}>Edit permissions for {name}</h3><p>{officer.title}</p></div>
    </header>
    <p>Changes apply only to this Officer’s current appointment.</p>
    {notice && <p className="auth-error" role="alert">{notice}</p>}
    {!read && <ResultState kind="loading">Loading permissions…</ResultState>}
    {read?.error && <ResultState kind="error" retry={() => setRevision(value => value + 1)}>{read.error}</ResultState>}
    <form aria-label={'Permissions for ' + name} onSubmit={event => {
      event.preventDefault()
      if (busy || (!clubChanged && !eventChanged)) return
      void confirmation.confirm({ title: 'Save Officer permissions?', confirmLabel: 'Confirm changes', description: <>Changes for <strong>{name}</strong>, {officer.title}, take effect immediately.</> }, save)
    }}>
      {values && <div className="officer-permission-groups">
        <fieldset disabled={busy}><legend>Club management</legend>
          <ClubPermissionFields {...{ invites: values.invites, members: values.members, busy }}
            onInvites={invites => setDraft({ ...values, invites })} onMembers={members => setDraft({ ...values, members })} />
        </fieldset>
        {values.events && eventPermissionGroups.filter(group => !saved?.events?.legacy || group.label === 'Event operations').map(group => <fieldset key={group.label} disabled={busy}>
          <legend>{group.label}</legend>
          {group.flags.map(flag => <label className="clubs-checkbox" key={flag}><input type="checkbox"
            checked={values.events![flag]} onChange={event => {
              if (values.events) setDraft({ ...values, events: { ...values.events, [flag]: event.target.checked } })
            }} />{eventLabels[flag]}</label>)}
        </fieldset>)}
        {!values.events && <p>Event permissions are unavailable. You can still update Club permissions.</p>}
        {saved?.events?.legacy && <p>This installation supports attendance and walk-in permissions only.</p>}
      </div>}
      <div className="clubs-actions officer-permission-actions">
        <ActionButton type="submit" variant="primary" pending={busy} pendingLabel="Saving…" disabled={!values || (!clubChanged && !eventChanged)}>Save changes</ActionButton>
        <ActionButton variant="ghost" disabled={busy} onClick={cancel}>Cancel</ActionButton>
      </div>
    </form>
    {confirmation.dialog}
  </section>
}

function permissionLoadError(error: unknown) {
  if (authorizationLost(error)) return 'Officer permission access changed. Check your account and current club leadership.'
  switch (eventErrorCode(error)) {
    case 'PT409': return appointmentUnavailable
    case 'STALE_PERMISSIONS': return 'This Officer’s permissions changed while you were editing.'
    default: return 'Could not verify the selected Officer’s permissions.'
  }
}
