import { useCallback, useEffect, useRef, useState } from 'react'
import { SlidersHorizontal, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CompactPages, CompactToolbar, IconButton } from '../../ui/CompactControls'
import { ContextMenu } from '../../ui/ContextMenu'
import { ManagementRecord } from '../../ui/ManagementRecord'
import { StatusBadge } from '../../ui/InteractionControls'
import { useConfirmation } from '../../ui/useConfirmation'
import { checkInParticipant, controlExecution, type getExecution, getExecutionHistory, registerWalkIn, searchExecutionPeople } from './eventExecutionApi'
import { eventError } from './eventErrors'
import type { EventId, LifecycleState } from './eventTypes'
import { malaysiaDate } from './studentEventPresentation'
import useEventRead from './useEventRead'

type Execution = Awaited<ReturnType<typeof getExecution>>
type Work = () => Promise<void>
const labels = {
  started: 'Event commenced', settings: 'Operational settings changed', completed: 'Event completed early',
  walk_in: 'Walk-in registered', check_in: 'Attendance recorded', check_in_corrected: 'Attendance corrected',
}

export default function EventExecution({ userId, event, tab, leader, canInvite, data, lifecycle, revision, attendancePath }: {
  userId: string; event: EventId; tab: 'overview' | 'participation' | 'attendance' | 'history'; leader: boolean; canInvite: boolean
  data: Execution; lifecycle: LifecycleState; revision: number; attendancePath?: string
}) {
  const [starting, setStarting] = useState(false)
  const [registration, setRegistration] = useState(true)
  const [attendance, setAttendance] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const confirmation = useConfirmation()
  const operational = lifecycle === 'started'
  const canControl = leader && operational && data.can_control
  const admissionOpen = (operational || lifecycle === 'active') && data.registration_open
  async function run(work: Work) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await work(); if (mounted.current) setStarting(false) }
    catch (failure) { if (mounted.current) setError(eventError(failure)) }
    finally {
      lock.current = false
      if (mounted.current) setBusy(false)
      window.dispatchEvent(new CustomEvent('campuslink:student-event-change', { detail: { userId } }))
    }
  }
  function confirm(title: string, description: string, work: Work, destructive = false) {
    void confirmation.confirm({title, description, confirmLabel: title, destructive}, () => run(work))
  }
  const start = () => {
    if (!data.can_start) return
    confirm('Start Event', `Registration will be ${registration ? 'open' : 'closed'}. Attendance will be ${attendance ? 'enabled' : 'untracked'}.${data.pending_revision ? '\nThis Event has a pending arrangements revision. Starting the Event will proceed using the currently approved arrangements. The pending revision will no longer be eligible for approval.' : ''}`,
      () => controlExecution(event, data.version, 'start', registration, attendance))
  }
  return <section className={tab === 'attendance' ? 'event-execution event-attendance' : 'clubs-card event-execution'} aria-label={tab === 'attendance' ? 'Attendance' : 'Event execution'}>
    <h3>{tab === 'attendance' ? 'Attendance' : tab === 'history' ? 'Event operations history' : tab === 'participation' ? 'Participation summary' : 'Event operations'}</h3>
    {error && <p role="alert">{error}</p>}
    {data.started_at && <p>Actual commencement: {malaysiaDate(data.started_at)}</p>}
    {data.completed_at && <p>Completed early: {malaysiaDate(data.completed_at)}</p>}
    {(tab === 'overview' || tab === 'participation') && <p>Registration {admissionOpen ? 'open' : 'closed'} · {operational && data.attendance_open ? 'Attendance open' : data.attendance_tracked === false ? 'Attendance Not Tracked' : data.attendance_tracked ? 'Attendance closed' : 'Attendance unavailable'}</p>}
    {leader && tab === 'overview' && lifecycle === 'active' && !data.started_at && !data.completed_at && <>
      <button className="auth-button" disabled={busy || !data.can_start} onClick={() => setStarting(true)}>Start Event</button>
      {!data.can_start && <p>Earliest commencement: {malaysiaDate(data.start_available_at)}. The Event and booking must also allow operation.</p>}
      {starting && data.can_start && <form className="auth-form" onSubmit={event => { event.preventDefault(); start() }}>
        <label className="clubs-checkbox"><input type="checkbox" checked={registration} onChange={event => setRegistration(event.target.checked)} /> Keep registration open</label>
        <label className="clubs-checkbox"><input type="checkbox" checked={attendance} onChange={event => setAttendance(event.target.checked)} /> Enable attendance taking</label>
        <div className="clubs-actions"><button className="auth-button" disabled={busy}>Review Start</button><button className="clubs-secondary" type="button" onClick={() => setStarting(false)}>Close</button></div>
      </form>}
    </>}
    {tab === 'overview' && canControl && <button className="clubs-secondary" disabled={busy} onClick={() => confirm('Complete Event Early',
      'This permanently closes registration and attendance. Any approved university venue allocation keeps its scheduled end.',
      () => controlExecution(event, data.version, 'completed', null, null), true)}>Complete Event Early</button>}
    {tab === 'participation' && <>
      <dl className="event-attendance-summary"><div><dt>Confirmed registrations</dt><dd>{data.confirmed}</dd></div>
        {data.walk_ins !== null && <div><dt>Confirmed walk-ins (included)</dt><dd>{data.walk_ins}</dd></div>}</dl>
      <div className="clubs-actions">
        {canControl && <button className="clubs-secondary" disabled={busy} onClick={() => void run(() => controlExecution(event, data.version, 'settings', !data.registration_open, null))}>{data.registration_open ? 'Close Registration' : 'Reopen Registration'}</button>}
        {attendancePath && <Link className="cl-button" to={attendancePath}>Open Attendance</Link>}
      </div>
      {data.invitation_only && (canInvite || leader) && <p>Walk-ins need an invitation. Arrange any fees outside CampusLink.</p>}
      {admissionOpen && data.can_walk_in && <ExecutionSearch key={`walk-in:${revision}`} {...{userId,event,busy,data,run}} walkIn />}
    </>}
    {tab === 'attendance' && <>
      <div className="event-attendance-state">
        <StatusBadge state={lifecycle === 'frozen' ? 'frozen' : lifecycle === 'cancelled' ? 'cancelled' : operational && data.attendance_open ? 'open' : 'closed'}
          tone={lifecycle === 'frozen' ? 'warning' : lifecycle === 'cancelled' ? 'error' : operational && data.attendance_open ? 'success' : 'neutral'}>
          {attendanceStatus(lifecycle, data)}
        </StatusBadge>
        {canControl && <button className="cl-button" disabled={busy}
          onClick={() => void run(() => controlExecution(event, data.version, 'settings', null, !data.attendance_open))}>
          {data.attendance_open ? 'Pause Attendance' : 'Enable Attendance'}
        </button>}
      </div>
      <dl className="event-attendance-summary">
        <div><dt>Confirmed registrations</dt><dd>{data.confirmed}</dd></div>
        {data.walk_ins !== null && <div><dt>Confirmed walk-ins (included)</dt><dd>{data.walk_ins}</dd></div>}
        {data.attendance_tracked && data.checked_in !== null && <>
          <div><dt>Current check-ins</dt><dd>{data.checked_in}</dd></div>
          <div><dt>Without a current check-in</dt><dd>{data.confirmed - data.checked_in}</dd></div>
        </>}
        {data.attendance_tracked && data.historical_attendees !== null && <div><dt>Distinct students with a recorded check-in</dt><dd>{data.historical_attendees}</dd></div>}
      </dl>
      {data.attendance_tracked && <p className="event-inspection-scope">Attendance records may be partial.</p>}
      <div className="event-attendance-tools">
        <h4>Participant lookup</h4>
        <p className="event-inspection-scope">The full attendance roster is unavailable. Look up a participant or review the activity history.</p>
        <ExecutionSearch key={`attendance:${revision}`} {...{userId,event,busy,data,run}} allowAttendanceWrites={operational} />
      </div>
      <section className="event-attendance-history" aria-label="Attendance activity history">
        <h4>Attendance activity history</h4>
        <p className="event-inspection-scope">{leader ? 'Includes check-ins, corrections and related Event activity.' : 'Shows check-ins and corrections in recorded order.'}</p>
        <ExecutionHistory {...{userId,event,revision}} />
      </section>
    </>}
    {tab === 'history' && (leader || data.can_search_attendance) && <ExecutionHistory {...{userId,event,revision}} />}
    {confirmation.dialog}
  </section>
}

function ExecutionSearch({ userId, event, data, busy, run, walkIn = false, allowAttendanceWrites = false }: {
  userId: string; event: EventId; data: Execution; busy: boolean; run: (work: Work) => Promise<void>; walkIn?: boolean; allowAttendanceWrites?: boolean
}) {
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')
  const [exact, setExact] = useState(false)
  const [selected, select] = useState<{ person_id: string; display_name: string; checked_in: boolean } | null>(null)
  const [consent, setConsent] = useState(false)
  const [immediate, setImmediate] = useState(false)
  const [reason, setReason] = useState('')
  const load = useCallback((signal: AbortSignal) =>
    term ? searchExecutionPeople(event, term, exact, walkIn, signal) : Promise.resolve([]), [event, term, exact, walkIn])
  const results = useEventRead(userId, load)
  function clear() { select(null); setConsent(false); setImmediate(false); setReason('') }
  const canSearch = !busy && input.trim().length >= (exact ? 1 : 3)
  function setMode(useId: boolean) {
    if (exact === useId) return
    setExact(useId); clear(); setInput(''); setTerm('')
  }
  const controls = <>
    <form className="event-person-search" role="search" aria-label={walkIn ? 'Walk-in search' : 'Attendance search'} onSubmit={event => {
      event.preventDefault()
      if (canSearch) { clear(); setTerm(input.trim()) }
    }}>
      <CompactToolbar aria-label="Participant search controls">
        <label><span className="activity-sr-only">{walkIn ? 'Find an eligible walk-in' : 'Find a registered participant'}</span>
          <input type="search" placeholder={exact ? 'Exact Student ID' : 'Search student names'} value={input} maxLength={120}
            onChange={event => { setInput(event.target.value); clear(); setTerm('') }} />
        </label>
        <ContextMenu label={exact ? 'Search mode: exact Student ID' : 'Search mode: student name'} triggerIcon={<SlidersHorizontal size={18} aria-hidden="true" />}
          actions={[{ label: 'Student name', checked: !exact, run: () => setMode(false) }, { label: 'Exact Student ID', checked: exact, run: () => setMode(true) }]} />
        <IconButton type="submit" label="Search" disabled={!canSearch}><Search size={18} aria-hidden="true" /></IconButton>
      </CompactToolbar>
    </form>
    {term && (!results ? <p role="status">Searching…</p> : results.error ? <p role="alert">{results.error}</p> : !results.data?.length ? <p>No unique eligible result found.</p> :
      <ul className="event-person-results">{results.data.map(person => <li key={person.person_id}><button className="clubs-secondary" type="button" aria-pressed={selected?.person_id === person.person_id} disabled={busy} onClick={() => { clear(); select(person) }}><strong>{person.display_name}</strong>{!walkIn && <StatusBadge state={person.checked_in ? 'checked-in' : 'not-checked-in'} tone={person.checked_in ? 'success' : 'neutral'}>{person.checked_in ? 'Checked in' : 'No current check-in'}</StatusBadge>}</button></li>)}</ul>)}
    {term && results?.data?.length === 20 && <p className="event-inspection-scope">Showing up to 20 matches. Refine the search to narrow the results.</p>}
    {selected && <section className="event-person-selected" aria-label={selected.display_name}>
      {walkIn ? <>
        <strong>{selected.display_name}</strong>
        <p>Open registration. {data.fee_myr > 0 ? `Informational fee RM ${data.fee_myr.toFixed(2)}. Arrange payment outside CampusLink.` : 'No fee.'}</p>
        <label className="clubs-checkbox"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> The student explicitly asked me to register them</label>
        {data.can_check_in && <label className="clubs-checkbox"><input type="checkbox" checked={immediate} onChange={event => setImmediate(event.target.checked)} /> Mark as attended immediately</label>}
        <button className="auth-button" disabled={busy || !consent} onClick={() => void run(() => registerWalkIn(event, selected.person_id, consent, immediate && data.can_check_in))}>{immediate && data.can_check_in ? 'Register & Mark Attended' : 'Register Participant'}</button>
      </> : allowAttendanceWrites && (selected.checked_in ? data.can_correct && <>
        <label>Correction reason<input maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <button className="clubs-secondary" disabled={busy || !reason.trim()} onClick={() => void run(() => checkInParticipant(event, selected.person_id, reason.trim()))}>Correct Check-in</button>
      </> : data.can_check_in && <button className="auth-button" disabled={busy} onClick={() => void run(() => checkInParticipant(event, selected.person_id, null))}>Mark Attended</button>)}
    </section>}
  </>
  return walkIn ? <details className="event-management-disclosure"><summary>Register Walk-in Participant</summary>{controls}</details> :
    controls
}

function ExecutionHistory({ userId, event, revision }: { userId: string; event: EventId; revision: number }) {
  const [page, setPage] = useState(0)
  const load = useCallback((signal: AbortSignal) => getExecutionHistory(event, page * 20, signal), [event, page])
  const read = useEventRead(userId, load, revision)
  return <>
    {!read && <p role="status">Loading Event activity…</p>}
    {read?.error && <p role="alert">{read.error}</p>}
    {read?.data?.length === 0 && <p>No activity recorded yet.</p>}
    <div className="management-record-list">{read?.data?.slice(0,20).map((entry, index) => <ManagementRecord key={index}
      heading="h4" title={labels[entry.action]} meta={`${entry.actor} · ${malaysiaDate(entry.recorded_at)}${entry.participant ? ` · ${entry.participant}` : ''}`}>
      {entry.settings && <p>Registration {entry.settings.registration_open ? 'open' : 'closed'} · Attendance {entry.settings.attendance_open ? 'open' : 'closed'}</p>}
      {entry.reason && <p>{entry.reason}</p>}
    </ManagementRecord>)}</div>
    <CompactPages label="Event activity pages" page={page} more={(read?.data?.length ?? 0)>20} busy={!read} change={setPage} />
  </>
}

function attendanceStatus(lifecycle: LifecycleState, data: Execution) {
  if (lifecycle === 'cancelled' || lifecycle === 'completed') return 'Historical attendance'
  if (lifecycle === 'frozen') return 'Attendance on hold'
  if (lifecycle === 'active') return 'Available after commencement'
  if (data.attendance_open) return 'Attendance open'
  return data.attendance_tracked ? 'Attendance paused' : 'Attendance not enabled'
}
