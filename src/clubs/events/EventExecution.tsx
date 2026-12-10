import { useCallback, useEffect, useRef, useState } from 'react'
import { CompactPages } from '../../ui/CompactControls'
import { StatusBadge } from '../../ui/InteractionControls'
import { useConfirmation } from '../../ui/useConfirmation'
import { checkInParticipant, controlExecution, getExecution, getExecutionHistory, registerWalkIn, searchExecutionPeople } from './eventExecutionApi'
import { eventError } from './eventErrors'
import type { EventId } from './eventTypes'
import { malaysiaDate } from './studentEventPresentation'
import useEventRead from './useEventRead'
import { useStudentEventRefresh } from './useStudentEvents'

type Execution = Awaited<ReturnType<typeof getExecution>>
type Work = () => Promise<void>
const labels = {
  started: 'Event commenced', settings: 'Operational settings changed', completed: 'Event completed early',
  walk_in: 'Walk-in registered', check_in: 'Attendance recorded', check_in_corrected: 'Attendance corrected',
}

export default function EventExecution({ userId, event, tab, leader, canInvite }: {
  userId: string; event: EventId; tab: 'overview' | 'arrangements' | 'participation' | 'history'; leader: boolean; canInvite: boolean
}) {
  const refresh = useStudentEventRefresh(userId)
  const load = useCallback((signal: AbortSignal) => getExecution(event, signal), [event])
  const read = useEventRead(userId, load, refresh.revision)
  const [starting, setStarting] = useState(false)
  const [registration, setRegistration] = useState(true)
  const [attendance, setAttendance] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const confirmation = useConfirmation()
  const { dismiss } = confirmation
  useEffect(() => { if (read?.error) dismiss() }, [read?.error, dismiss])
  const data = read?.data
  if (tab === 'arrangements') return null
  // Older deployments have no execution RPC. Keep their existing management UI usable.
  if (!data) return null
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
  return <section className="clubs-card event-execution" aria-label="Event execution">
    <h3>{tab === 'history' ? 'Execution history' : tab === 'participation' ? 'Participation summary' : 'Event operations'}</h3>
    {error && <p role="alert">{error}</p>}
    {data.started_at && <p>Actual commencement: {malaysiaDate(data.started_at)}</p>}
    {data.completed_at && <p>Completed early: {malaysiaDate(data.completed_at)}</p>}
    {(tab === 'overview' || tab === 'participation') && <p>Registration {data.registration_open ? 'open' : 'closed'} · {data.attendance_open ? 'Attendance open' : data.attendance_tracked === false ? 'Attendance Not Tracked' : data.attendance_tracked ? 'Attendance closed' : 'Attendance unavailable'}</p>}
    {leader && tab === 'overview' && !data.started_at && !data.completed_at && <>
      <button className="auth-button" disabled={busy || !data.can_start} onClick={() => setStarting(true)}>Start Event</button>
      {!data.can_start && <p>Earliest commencement: {malaysiaDate(data.start_available_at)}. The Event and booking must also allow operation.</p>}
      {starting && data.can_start && <form className="auth-form" onSubmit={event => { event.preventDefault(); start() }}>
        <label className="clubs-checkbox"><input type="checkbox" checked={registration} onChange={event => setRegistration(event.target.checked)} /> Keep registration open</label>
        <label className="clubs-checkbox"><input type="checkbox" checked={attendance} onChange={event => setAttendance(event.target.checked)} /> Enable attendance taking</label>
        <div className="clubs-actions"><button className="auth-button" disabled={busy}>Review Start</button><button className="clubs-secondary" type="button" onClick={() => setStarting(false)}>Close</button></div>
      </form>}
    </>}
    {leader && tab === 'overview' && data.can_control && <button className="clubs-secondary" disabled={busy} onClick={() => confirm('Complete Event Early',
      'This permanently closes registration and attendance. Any approved university venue allocation keeps its scheduled end.',
      () => controlExecution(event, data.version, 'completed', null, null), true)}>Complete Event Early</button>}
    {tab === 'participation' && <>
      <dl className="event-attendance-summary">
        <div><dt>Confirmed registrations</dt><dd>{data.confirmed}</dd></div>
        {data.walk_ins !== null && <div><dt>Confirmed walk-ins</dt><dd>{data.walk_ins}</dd></div>}
        {data.attendance_tracked && data.checked_in !== null && <>
          <div><dt>Current check-ins</dt><dd>{data.checked_in}</dd></div>
          <div><dt>Without a current check-in</dt><dd>{data.confirmed - data.checked_in}</dd></div>
        </>}
        {data.attendance_tracked && data.historical_attendees !== null && <div><dt>Distinct students ever checked in</dt><dd>{data.historical_attendees}</dd></div>}
      </dl>
      {data.attendance_tracked && data.checked_in !== null && <p className="event-inspection-scope">This attendance record may be partial.</p>}
      {leader && data.can_control && <div className="clubs-actions">
        <button className="clubs-secondary" disabled={busy} onClick={() => void run(() => controlExecution(event, data.version, 'settings', !data.registration_open, null))}>{data.registration_open ? 'Close Registration' : 'Reopen Registration'}</button>
        <button className="clubs-secondary" disabled={busy} onClick={() => void run(() => controlExecution(event, data.version, 'settings', null, !data.attendance_open))}>{data.attendance_open ? 'Pause Attendance' : 'Enable Attendance'}</button>
      </div>}
      {data.can_search_attendance && data.attendance_tracked && <ExecutionSearch key={`attendance:${refresh.revision}`} {...{userId,event,busy,data,run}} />}
      {data.invitation_only && (canInvite || leader) && <p>For a walk-in, send an authorized invitation and ask the student to accept it. Any fees are arranged outside CampusLink.</p>}
      {data.can_walk_in && <ExecutionSearch key={`walk-in:${refresh.revision}`} {...{userId,event,busy,data,run}} walkIn />}
      {!leader && data.can_search_attendance && <details className="event-management-disclosure"><summary>Attendance history</summary><ExecutionHistory {...{userId,event}} revision={refresh.revision} /></details>}
    </>}
    {tab === 'history' && (leader || data.can_search_attendance) && <ExecutionHistory {...{userId,event}} revision={refresh.revision} />}
    {confirmation.dialog}
  </section>
}

function ExecutionSearch({ userId, event, data, busy, run, walkIn = false }: {
  userId: string; event: EventId; data: Execution; busy: boolean; run: (work: Work) => Promise<void>; walkIn?: boolean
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
  const controls = <>
    {!walkIn && !data.attendance_open && <p>Attendance is paused or the Event is no longer operating.</p>}
    <form className="auth-form event-person-search" onSubmit={event => { event.preventDefault(); clear(); setTerm(input.trim()) }}>
      <label>Search mode<select value={exact ? 'id' : 'name'} onChange={event => { setExact(event.target.value === 'id'); clear(); setInput(''); setTerm('') }}><option value="name">Student name</option><option value="id">Exact Student ID</option></select></label>
      <label>{walkIn ? 'Find an eligible walk-in' : 'Find a registered participant'}<input type="search" value={input} maxLength={120} onChange={event => { setInput(event.target.value); clear(); setTerm('') }} /></label>
      <button className="auth-button" disabled={busy || input.trim().length < (exact ? 1 : 3)}>Search</button>
    </form>
    {term && (!results ? <p role="status">Searching…</p> : results.error ? <p role="alert">{results.error}</p> : !results.data?.length ? <p>No unique eligible result found.</p> :
      <ul className="event-person-results">{results.data.map(person => <li key={person.person_id}><button className="clubs-secondary" type="button" aria-pressed={selected?.person_id === person.person_id} disabled={busy} onClick={() => { clear(); select(person) }}><strong>{person.display_name}</strong>{!walkIn && <StatusBadge state={person.checked_in ? 'confirmed' : 'pending'}>{person.checked_in ? 'Checked in' : 'Not checked in'}</StatusBadge>}</button></li>)}</ul>)}
    {selected && <section className="event-person-selected" aria-label={selected.display_name}>
      <strong>{selected.display_name}</strong>
      {walkIn ? <>
        <p>Open registration. {data.fee_myr > 0 ? `Informational fee RM ${data.fee_myr.toFixed(2)}. Arrange payment outside CampusLink.` : 'No fee.'}</p>
        <label className="clubs-checkbox"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> The student explicitly asked me to register them</label>
        {data.can_check_in && <label className="clubs-checkbox"><input type="checkbox" checked={immediate} onChange={event => setImmediate(event.target.checked)} /> Mark as attended immediately</label>}
        <button className="auth-button" disabled={busy || !consent} onClick={() => void run(() => registerWalkIn(event, selected.person_id, consent, immediate && data.can_check_in))}>{immediate && data.can_check_in ? 'Register & Mark Attended' : 'Register Participant'}</button>
      </> : selected.checked_in ? data.can_correct && <>
        <label>Correction reason<input maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <button className="clubs-secondary" disabled={busy || !reason.trim()} onClick={() => void run(() => checkInParticipant(event, selected.person_id, reason.trim()))}>Correct Check-in</button>
      </> : <button className="auth-button" disabled={busy || !data.can_check_in} onClick={() => void run(() => checkInParticipant(event, selected.person_id, null))}>Mark Attended</button>}
    </section>}
  </>
  return walkIn ? <details className="event-management-disclosure"><summary>Register Walk-in Participant</summary>{controls}</details> :
    <section className="event-attendance-tools" aria-label="Attendance"><h4>Attendance</h4>{controls}</section>
}

function ExecutionHistory({ userId, event, revision }: { userId: string; event: EventId; revision: number }) {
  const [page, setPage] = useState(0)
  const load = useCallback((signal: AbortSignal) => getExecutionHistory(event, page * 20, signal), [event, page])
  const read = useEventRead(userId, load, revision)
  return <>
    {!read && <p role="status">Loading execution history…</p>}
    {read?.error && <p role="alert">{read.error}</p>}
    {read?.data?.length === 0 && <p>No execution records yet.</p>}
    {read?.data?.slice(0,20).map((entry, index) => <article key={index}><strong>{labels[entry.action]}</strong>
      <p>{entry.actor} · {malaysiaDate(entry.recorded_at)}{entry.participant && ` · ${entry.participant}`}</p>
      {entry.settings && <p>Registration {entry.settings.registration_open ? 'open' : 'closed'} · Attendance {entry.settings.attendance_open ? 'open' : 'closed'}</p>}
      {entry.reason && <p>{entry.reason}</p>}
    </article>)}
    <CompactPages label="Execution history pages" page={page} more={(read?.data?.length ?? 0)>20} busy={!read} change={setPage} />
  </>
}
