import EventOfficerPermissions from './events/EventOfficerPermissions'
import { useConfirmation } from '../ui/useConfirmation'
import { RefreshCw, Plus } from 'lucide-react'
import { IconButton } from '../ui/CompactControls'
import { ManagementMenu, ManagementPages } from './ClubManagementControls'
import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubDateTime, ClubLoadError } from './ClubComponents'
import { clubsPageSize, getClub } from './clubsApi'
import { Feedback } from './ClubMembership'
import { appointOfficer, dismissOfficer, getManagedOfficers, getOfficerAppointments, officerReadError, permissionDescription, respondToOfficer, searchOfficerCandidates, updateOfficer, type ManagedOfficer, type OfficerCandidate } from './officersApi'
import useClubRefresh from './useClubRefresh'
import { StudentClubStatus } from './StudentClubVisuals'
import useMembershipAction from './useMembershipAction'

function PermissionFields({ invites, members, busy, onInvites, onMembers }: {
  invites: boolean; members: boolean; busy: boolean; onInvites: (value: boolean) => void; onMembers: (value: boolean) => void
}) {
  return <>
    <label className="clubs-checkbox"><input type="checkbox" checked={members || invites} disabled={busy || members}
      onChange={(event) => onInvites(event.target.checked)} />Manage Invitations</label>
    <label className="clubs-checkbox"><input type="checkbox" checked={members} disabled={busy}
      onChange={(event) => onMembers(event.target.checked)} />Manage Members</label>
    <small>Manage Members includes Manage Invitations. All accepted officers can publish posts.</small>
  </>
}

function OfficerPermissionEditor({ officer, busy, save, cancel }: {
  officer: ManagedOfficer; busy: boolean; save: (invites: boolean, members: boolean) => Promise<boolean>; cancel: () => void
}) {
  const [invites, setInvites] = useState(officer.manage_invitations)
  const [members, setMembers] = useState(officer.manage_members)
  return (
    <form className="auth-form clubs-form clubs-officer-editor" aria-label={'Edit permissions for ' + (officer.full_name || 'officer')}
      onSubmit={(event) => { event.preventDefault(); if (!busy) void save(invites, members).then((saved) => { if (saved) cancel() }) }}>
      <PermissionFields {...{ invites, members, busy }} onInvites={setInvites} onMembers={setMembers} />
      <div className="clubs-actions">
        <button className="auth-button" disabled={busy}>Save</button>
        <button type="button" className="clubs-secondary" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </form>
  )
}

function OfficerSection({ clubId, status, revision, busy, save, dismiss }: {
  clubId: string; status: 'pending' | 'accepted'; revision: number; busy: boolean
  save: (officer: ManagedOfficer, invites: boolean, members: boolean) => Promise<boolean>
  dismiss: (officer: ManagedOfficer) => Promise<void>
}) {
  const [page, setPage] = useState(0)
  const [retry, setRetry] = useState(0)
  const [editingId, setEditingId] = useState<string>()
  const load = useCallback((signal: AbortSignal) => getManagedOfficers(clubId, status, page, signal), [clubId, status, page])
  const result = useAsyncLoad(load, 'Could not load officers.', revision + retry, 0, officerReadError)
  const label = status === 'pending' ? 'Pending Officer Invitations' : 'Current Officers'
  return (
    <section className="clubs-management" aria-label={label} id={status === 'pending' ? 'pending-officers' : undefined}>
      <h4>{label}</h4>
      {!result && <p role="status">Loading {label.toLowerCase()}…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRetry((value) => value + 1)} />}
      {result?.data && <>
        {!result.data.length && <p>{status === 'pending'
          ? page ? 'No pending officer invitations on this page.' : 'No pending officer invitations.'
          : page ? 'No current officers on this page.' : 'No accepted officers.'}</p>}
        <ul className="clubs-member-list">
          {result.data.slice(0, clubsPageSize).map((officer) => (
            <li className="clubs-officer-item" key={officer.appointment_id}>
              <div className="clubs-officer-row">
                <div className="clubs-member-identity">
                  <strong>{officer.full_name || 'Name unavailable'}</strong>
                  <small>{officer.title}</small>
                  <small>{status === 'pending'
                    ? permissionDescription(officer.manage_invitations, officer.manage_members)
                    : officer.manage_members ? 'Manage Members · Manage Invitations'
                      : officer.manage_invitations ? 'Manage Invitations' : 'Posting permissions only'}</small>
                  {officer.status === 'pending' && <small>Sent <ClubDateTime value={officer.appointed_at} /></small>}
                  {!officer.eligible_now && <small>Membership is no longer eligible. Officer privileges are inactive.</small>}
                </div>
                <ManagementMenu label={'Officer actions for ' + (officer.full_name || 'officer')} actions={[
                  ...(status === 'accepted' && officer.eligible_now ? [{ label: editingId === officer.appointment_id ? 'Close editor' : 'Edit', disabled: busy, run: () => setEditingId(editingId === officer.appointment_id ? undefined : officer.appointment_id) }] : []),
                  { label: status === 'pending' ? 'Cancel Appointment' : 'Dismiss Officer', disabled: busy, run: () => { void dismiss(officer) } },
                ]} />
              </div>
              {status === 'accepted' && officer.eligible_now && <EventOfficerPermissions club={clubId} appointment={officer.appointment_id} />}
              {editingId === officer.appointment_id && status === 'accepted' && officer.eligible_now && (
                <OfficerPermissionEditor
                  key={[officer.appointment_id, officer.manage_invitations, officer.manage_members].join(':')}
                  officer={officer} busy={busy} save={(invites, members) => save(officer, invites, members)}
                  cancel={() => setEditingId(undefined)} />
              )}
            </li>
          ))}
        </ul>
        <ManagementPages page={page} count={result.data.length} disabled={busy}
          onPage={(next) => { setEditingId(undefined); setPage(next) }} />
      </>}
    </section>
  )
}

export function ManageOfficers({ clubId, userId }: { clubId: string; userId: string }) {
  const [params] = useSearchParams()
  const [open, setOpen] = useState(() => params.get('action') === 'appoint')
  const [query, setQuery] = useState('')
  const [searchMode, setSearchMode] = useState<'name' | 'student_id'>('name')
  const [submittedId, setSubmittedId] = useState('')
  const [selected, setSelected] = useState<OfficerCandidate>()
  const [invites, setInvites] = useState(false)
  const [members, setMembers] = useState(false)
  const [validation, setValidation] = useState('')
  const suggestions = useRef<HTMLUListElement>(null)
  const action = useMembershipAction()
  const focus = useClubRefresh()
  const confirmation = useConfirmation()
  const revision = action.revision + focus.revision
  const search = searchMode === 'name' ? query.trim().length >= 3 ? query.trim() : '' : submittedId
  const searchLoad = useCallback((signal: AbortSignal) => search
    ? searchOfficerCandidates(clubId, search, searchMode, signal) : Promise.resolve([]), [clubId, search, searchMode])
  const matches = useAsyncLoad(searchLoad, 'Could not search club members.', revision, searchMode === 'name' ? 275 : 0, officerReadError)

  async function checkLeader() {
    const club = await getClub(clubId, new AbortController().signal)
    if (!club || club.leader_id !== userId || club.status !== 'active') throw { code: '42501' }
  }
  function close() {
    setOpen(false); setQuery(''); setSubmittedId(''); setSearchMode('name'); setSelected(undefined); setInvites(false); setMembers(false); setValidation('')
  }
  function appoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || action.busy) return
    const title = String(new FormData(event.currentTarget).get('title') ?? '').trim()
    if (!title || title.length > 100) { setValidation('Enter a position title of 1–100 characters.'); return }
    void action.run(async () => {
      await checkLeader()
      await appointOfficer(clubId, selected.member_uuid, title, { manage_invitations: invites, manage_members: members })
      close()
    }, 'Appointment sent. Permissions begin only after acceptance.')
  }
  return (
    <section className="clubs-management" aria-label="Manage Officers">
      {confirmation.dialog}
      <Feedback {...action.feedback} />
      <div className="clubs-actions">
        <button type="button" className="clubs-secondary" disabled={action.busy} aria-expanded={open}
          onClick={() => { if (open) close(); else setOpen(true) }}><Plus size={16} aria-hidden="true" />{open ? 'Close appointment form' : 'Appoint Officer'}</button>
        <IconButton label="Refresh officers" disabled={action.busy} onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton>
      </div>
      {open && <div>
        <form className="auth-form clubs-form" onSubmit={(event) => {
          event.preventDefault()
          if (searchMode === 'student_id' && !action.busy) { setSubmittedId(query.trim()); setSelected(undefined) }
        }}>
        <label>Search by
          <select value={searchMode} disabled={action.busy} onChange={(event) => {
            setSearchMode(event.target.value === 'student_id' ? 'student_id' : 'name')
            setQuery(''); setSubmittedId(''); setSelected(undefined)
          }}><option value="name">Student Name</option><option value="student_id">Student ID</option></select>
        </label>
        <label>Find an existing club member
          <input type="search" value={query} maxLength={120} disabled={action.busy}
            placeholder={searchMode === 'name' ? 'Enter at least 3 characters' : 'Enter the exact Student ID'}
            onChange={(event) => { setQuery(event.target.value); setSubmittedId(''); setSelected(undefined) }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                const first = suggestions.current?.querySelector('button')
                if (first) { event.preventDefault(); first.focus() }
              }
            }} />
        </label>
        {searchMode === 'student_id' && <button className="clubs-secondary" disabled={action.busy || !query.trim()}>Search Student ID</button>}
        </form>
        {search && !matches && <p role="status">Searching members…</p>}
        {matches?.error && <p className="auth-error" role="alert">{matches.error}</p>}
        {search && matches?.data?.length === 0 && <p>No unique eligible member found. Existing officers and pending appointments are excluded.</p>}
        <ul className="clubs-history" ref={suggestions} aria-label="Eligible officer candidates"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
            const next = event.key === 'ArrowUp' ? index - 1 : index + 1
            if (buttons[next]) { event.preventDefault(); buttons[next].focus() }
          }}>
          {matches?.data?.filter((member) => member.member_uuid !== userId).map((member) => (
            <li key={member.member_uuid}>{member.ambiguous_name ? <span>{member.full_name || 'Name unavailable'} · Search by exact Student ID</span> : (
              <button type="button" className="clubs-secondary" disabled={action.busy}
                aria-pressed={selected?.member_uuid === member.member_uuid} onClick={() => { setSelected(member); setQuery(''); setSubmittedId('') }}>
                {member.full_name || 'Name unavailable'} · {member.position_label}
              </button>
            )}</li>
          ))}
        </ul>
        <form className="auth-form clubs-form" onSubmit={appoint}>
        {selected && <p>Selected member <strong>{selected.full_name || 'Name unavailable'}</strong></p>}
        <label>Position title<input name="title" required maxLength={100} disabled={action.busy} /></label>
        <PermissionFields {...{ invites, members, busy: action.busy }} onInvites={setInvites} onMembers={setMembers} />
        <p>Position titles describe the role. Permissions come from the selected checkboxes.</p>
        {validation && <p className="auth-error" role="alert">{validation}</p>}
        <button className="auth-button" disabled={!selected || action.busy}>Send appointment invitation</button>
        </form>
      </div>}
      {(['accepted', 'pending'] as const).map((status) => (
        <OfficerSection key={status} clubId={clubId} status={status} revision={revision} busy={action.busy}
            save={async (officer, invitationPermission, memberPermission) => {
              return confirmation.confirm({ title:'Change officer permissions', confirmLabel:'Save Permissions', description:<><strong>{officer.full_name || 'Name unavailable'}</strong><p>{permissionDescription(invitationPermission, memberPermission)}. Changes take effect immediately.</p></> }, async () => {
              let saved = false
              await action.run(async () => {
              await checkLeader(); await updateOfficer(clubId, officer.appointment_id, invitationPermission, memberPermission)
                saved = true
              }, 'Officer permissions updated.')
              return saved
              })
            }}
            dismiss={async (officer) => {
              const question = officer.status === 'pending'
                ? `Cancel the ${officer.title} appointment invitation for ${officer.full_name || 'this member'}? They will no longer be able to accept it. Their membership continues.`
                : `End the ${officer.title} appointment for ${officer.full_name || 'this member'}? Club membership will continue under its existing terms.`
              if (action.busy) return
              await confirmation.confirm({ title:officer.status === 'pending' ? 'Cancel appointment' : 'Remove officer', confirmLabel:officer.status === 'pending' ? 'Confirm Cancel Appointment' : 'Confirm Remove Officer', destructive:true, description:question }, () => action.run(async () => { await checkLeader(); await dismissOfficer(clubId, officer.appointment_id) },
                officer.status === 'pending' ? 'Appointment invitation cancelled.' : 'Officer appointment ended.'))
            }} />
      ))}
    </section>
  )
}

export default function ClubOfficerPage({ userId }: { userId: string }) {
  const { clubId = '' } = useParams()
  const focus = useClubRefresh()
  const load = useCallback((signal: AbortSignal) => getClub(clubId, signal), [clubId])
  const result = useAsyncLoad(load, 'Could not verify officer management access.', focus.revision)
  if (!result) return <p role="status">Checking officer management access…</p>
  if (result.error) return <ClubLoadError message={result.error} retry={focus.refresh} />
  const club = result.data
  if (!club || club.status !== 'active' || club.leader_id !== userId) {
    return <p role="alert">Only the current leader of an active club can manage officers. <Link to={'/clubs/' + clubId}>Back to club</Link></p>
  }
  return (
    <section className="section-card clubs-card club-management-surface">
      <Link to={'/clubs/' + clubId}>Back to club details</Link>
      <h2>Manage Officers</h2>
      <p>{club.name}</p>
      <ManageOfficers clubId={clubId} userId={userId} />
    </section>
  )
}

export function OfficerInbox() {
  const [page, setPage] = useState(0)
  const action = useMembershipAction()
  const focus = useClubRefresh()
  const load = useCallback((signal: AbortSignal) => getOfficerAppointments(page, signal), [page])
  const result = useAsyncLoad(load, 'Could not load officer appointment invitations.', action.revision + focus.revision)
  return (
    <section className="clubs-management" aria-label="Officer Appointment Invitations">
      <div className="club-inbox-tools"><IconButton label="Refresh officer invitations" disabled={action.busy} onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>
      <Feedback {...action.feedback} />
      {!result && <p role="status">Loading officer appointments…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={focus.refresh} />}
      {result?.data && <>
        {!result.data.length && <p>No officer appointments on this page.</p>}
        {result.data.slice(0, clubsPageSize).map((appointment) => (
          <article className="section-card clubs-card" key={appointment.appointment_id}>
            <div className="clubs-card-heading"><h3>{appointment.club_name}</h3><StudentClubStatus status={appointment.status}
              label={appointment.status === 'pending' ? 'Awaiting your response' : undefined} /></div>
            <p className="student-club-meta">{appointment.title} · Offered <ClubDateTime value={appointment.appointed_at} /></p>
            <details className="club-details"><summary>Appointment permissions</summary>
              <p>{permissionDescription(appointment.manage_invitations, appointment.manage_members)}</p>
              <p>Permissions take effect after acceptance while your membership and the club remain eligible.</p>
            </details>
            {appointment.status === 'pending' && <div className="clubs-actions">
              <button type="button" className="auth-button" disabled={action.busy} onClick={() => {
                if (!window.confirm(`Accept the ${appointment.title} position at ${appointment.club_name}?`)) return
                void action.run(async () => {
                  const outcome = await respondToOfficer(appointment.appointment_id, 'accept')
                  if (outcome !== 'accepted') throw { code: 'PT422' }
                }, 'Appointment accepted. Open the club page to see your current permissions.')
              }}>Accept appointment</button>
              <button type="button" className="clubs-secondary" disabled={action.busy}
                onClick={() => void action.run(async () => {
                  const outcome = await respondToOfficer(appointment.appointment_id, 'decline')
                  if (outcome !== 'declined') throw { code: 'PT422' }
                }, 'Appointment declined.')}>Decline</button>
            </div>}
          </article>
        ))}
        <ManagementPages page={page} count={result.data.length} disabled={action.busy} onPage={setPage} />
      </>}
    </section>
  )
}
