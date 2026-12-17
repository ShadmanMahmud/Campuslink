import {getVenueDetail} from './venueCalendarApi'
import {EventPhotoError, photoFailure} from './eventPhotoErrors'
import usePlanningDraftGuard, {discardPlanningDraft} from './usePlanningDraftGuard'
import {RefreshCw} from 'lucide-react'
import {CompactPages, CompactToolbar, IconButton} from '../../ui/CompactControls'
import './event-management.css'
import { LeaderCancellationNotice, AdminCancellationRequests } from './EventCancellationRequests'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { EventId, EventRevision, PlanId } from './eventTypes'
import { adminCancelPublishedEvent, reclaimEventVenue, cancelPublishedEvent, freezeEvent, getCancellationSnapshot, getEventLifecycle, getEventStatusHistory, getRevisionHistory, reviseEvent, unfreezeEvent } from './eventLifecycleApi'
import { getEventCapabilities, getEventDetails } from './eventParticipationApi'
import { getModerationPlan } from './moderationApi'
import { getVenues } from './eventArrangementsApi'
import { requireEventAdmin } from './useAdminEvent'
import useEventRead from './useEventRead'
import { useStudentEventRefresh } from './useStudentEvents'
import { authorizationLost, eventError, eventErrorCode } from './eventErrors'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { EventHoldNotice, EventStatus } from './StudentEventComponents'
import { ManagementRecord } from '../../ui/ManagementRecord'
import EventPhotoEditor from './EventPhotos'
import ArrangementForm from './ArrangementForm'
import { arrangementInput, malaysiaInput, type ArrangementFields } from './arrangementPresentation'

type LifecycleAction = 'cancel' | 'freeze' | 'unfreeze' | 'reclaim' | 'admin-cancel'

type ManagementContext = {
  tab: 'overview' | 'arrangements' | 'participation' | 'history'
  caps: Awaited<ReturnType<typeof getEventCapabilities>>
  details: Awaited<ReturnType<typeof getEventDetails>> | null
  arrangementsPath: string
}

async function readLifecycleAccess(event: EventId, administrator: boolean, signal: AbortSignal, knownCaps?: ManagementContext['caps']) {
  if (administrator) await requireEventAdmin(signal)
  const [lifecycle, caps] = await Promise.all([
    getEventLifecycle(event, signal),
    // Independent administrators have lifecycle access without student eligibility.
    administrator ? null : knownCaps ?? getEventCapabilities(event, signal),
  ])
  if (signal.aborted || (!administrator && !caps?.is_current_leader)) throw { code: '42501' }
  if (lifecycle.event_id !== event || (caps && lifecycle.status !== caps.effective_status)) throw { code: 'PT409' }
  return { lifecycle, caps }
}
export default function Lifecycle({ userId, event, club, administrator, plan, embedded=false, revisionsPanel, auditPanel, onChanged, onStarting, revalidating=false, management }: { userId: string; event: EventId; club: string | null; administrator: boolean; plan: PlanId | null; embedded?: boolean; revisionsPanel?: ReactNode; auditPanel?:ReactNode; onChanged?:(message:string)=>void; onStarting?:()=>void; revalidating?:boolean; management?: ManagementContext }) {
  const panel = management?.tab
  const sharedCaps = management?.caps
  const sharedDetails = management?.details
  const overview = !panel || panel === 'overview'
  const arrangements = !panel || panel === 'arrangements'
  const historyTab = !panel || panel === 'history'
  const refresh = useStudentEventRefresh(userId)
  const [historyPage, setHistoryPage] = useState(0), [statusPage, setStatusPage] = useState(0), [cohortPage, setCohortPage] = useState(0), [venuePage, setVenuePage] = useState(0)
  const preparePhotos = useRef<(() => Promise<string[] | undefined>) | null>(null)
  const [editor, setEditor] = useState<{ version: number; planId: string; fields: ArrangementFields } | null>(null)
  const [action, setAction] = useState<{ kind: LifecycleAction; version: number } | null>(null)
  const [revisionDirty,setRevisionDirty]=useState(false)
  const [reason, setReason] = useState(''), [studentNotice, setStudentNotice] = useState('')
  const [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [revoked, setRevoked] = useState(false)
  const [notice, setNotice] = useState(''), [error, setError] = useState(''), [errorReference,setErrorReference]=useState('')
  usePlanningDraftGuard(!!editor && (revisionDirty || !!reason.trim()),busy)
  const lock = useRef(false), barrier = useRef(false), active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const load = useCallback(async (signal: AbortSignal) => {
    const { lifecycle, caps } = await readLifecycleAccess(event, administrator, signal, sharedCaps)
    let title = 'Event lifecycle', clubName = 'Club information unavailable', eventClub = club
    if (administrator && plan) {
      const inspection = await getModerationPlan(plan, signal)
      if (inspection.event?.id !== event) throw { code: '42501' }
      title = lifecycle.arrangements?.title ?? inspection.plan.title; clubName = inspection.club_name; eventClub = inspection.plan.club_id
    } else if (lifecycle.club_status === 'active') {
      const details = sharedDetails ?? await getEventDetails(event, signal)
      if (details.club_id !== club) throw { code: '42501' }
      title = details.title; clubName = details.club_name
    }
    // Inactive-club Leaders have minimal lifecycle access, not private revisions,
    // cohort reads or necessarily participant-detail access. Do not broaden it.
    const privateHistory = administrator || lifecycle.club_status === 'active'
    const [history, statuses, cohort] = await Promise.all([
      privateHistory && !embedded && (arrangements || historyTab) ? getRevisionHistory(event, eventPage(historyPage), signal) : Promise.resolve([]),
      privateHistory && historyTab ? getEventStatusHistory(event, eventPage(statusPage), signal) : Promise.resolve([]),
      privateHistory && historyTab && lifecycle.status === 'cancelled' ? getCancellationSnapshot(event, eventPage(cohortPage), signal) : Promise.resolve([]),
    ])
    if (history.some(row => row.event_id !== event)) throw { code: 'EVENT_CONTRACT' }
    return { lifecycle, caps, history, statuses, cohort, privateHistory, title, clubName, club: eventClub }
  }, [administrator, plan, club, event, historyPage, statusPage, cohortPage,embedded,sharedCaps,sharedDetails,arrangements,historyTab])
  const read = useEventRead(userId, load, refresh.revision)
  const current = !revoked ? read?.data : undefined
  const readData = read?.data
  const refreshPage = refresh.refresh
  const venueLoad = useCallback(async (signal: AbortSignal) => {
    if (!readData || revoked) return []
    try {
      if (administrator) await requireEventAdmin(signal)
      if (!administrator && !readData.caps?.can_edit_arrangements) return []
      if(administrator && readData.lifecycle.arrangements?.venue_id)return [(await getVenueDetail(readData.lifecycle.arrangements.venue_id,signal)).venue]
      return await getVenues(false, eventPage(venuePage), signal)
    } catch (failure) {
      if (!signal.aborted && authorizationLost(failure)) { setRevoked(true); refreshPage() }
      throw failure
    }
  }, [administrator, readData, venuePage, refreshPage, revoked])
  const venues = useEventRead(userId, venueLoad, refresh.revision)
  // Drop retained private form input after a confirmed authorization/read failure.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error) { setEditor(null); setAction(null); setReason(''); setStudentNotice('') } }, [read?.error])
  function invalidate() { window.dispatchEvent(new CustomEvent('campuslink:student-event-change', { detail: { userId } })) }
  async function fresh(expected: number, signal: AbortSignal) {
    const { lifecycle, caps } = await readLifecycleAccess(event, administrator, signal)
    if (lifecycle.version !== expected) throw { code: 'PT409' }
    return { lifecycle, caps }
  }
  async function run(work: (signal: AbortSignal) => Promise<string>) {
    if (lock.current || barrier.current || revoked) return
    lock.current = true;onStarting?.(); setBusy(true); setError('');setErrorReference(''); setNotice('')
    const request = new AbortController(); active.current = request
    try { const message = await work(request.signal); if (!request.signal.aborted) { setNotice(onChanged?'':message); setEditor(null); setAction(null); setReason(''); setStudentNotice('');onChanged?.(message) } }
    catch (failure) { if (!request.signal.aborted) { if(administrator && ['ADMIN_ACCESS_REVOKED','PGRST301','PGRST303'].includes(eventErrorCode(failure)))window.dispatchEvent(new CustomEvent('campuslink:admin-event-access-lost',{detail:userId}));barrier.current = true; setBlocked(true); setError(failure instanceof EventPhotoError && failure.photoStage==='preparation'?'Event photos could not be verified. Reload the latest Event state before retrying.':eventError(failure).replace(' No automatic retry was made.',''));setErrorReference(failure instanceof EventPhotoError?failure.code:''); if (authorizationLost(failure)) { setRevoked(true); setEditor(null); setAction(null); setReason(''); setStudentNotice('') } } }
    finally { if (!request.signal.aborted) { lock.current = false; setBusy(false); invalidate() } }
  }
  async function reload() {
    if (lock.current) return
    lock.current = true;onStarting?.(); setBusy(true); setNotice(''); setError('');setErrorReference(''); invalidate()
    const request = new AbortController(); active.current = request
    try { await load(request.signal); if (!request.signal.aborted) { barrier.current = false; setBlocked(false); setRevoked(false); setEditor(null); setAction(null); setReason(''); setStudentNotice('');onChanged?.('Event state refreshed.') } }
    catch (failure) { if (!request.signal.aborted) { barrier.current = true; setBlocked(true); setError(eventError(failure)) } }
    finally { if (!request.signal.aborted) { lock.current = false; setBusy(false); invalidate() } }
  }
  const disabled = busy || blocked || revalidating
  const venueName = (venue: string | null) => venues?.data?.find(row => row.venue_id === venue)?.name ?? 'University venue (name not loaded)'
  function begin(kind: LifecycleAction) {
    if (!current || (editor && (revisionDirty || reason.trim()) && !discardPlanningDraft())) return
    setAction({ kind, version: current.lifecycle.version }); setEditor(null); setReason(''); setStudentNotice(''); setNotice('')
  }
  const adminCanFreeze = current && administrator && !current.lifecycle.frozen_at && ['active', 'started'].includes(current.lifecycle.status)
  const adminCanUnfreeze = current && administrator && current.lifecycle.status === 'frozen' && (current.lifecycle.can_resume ?? true)
  const adminCanReclaim = administrator && current?.lifecycle.can_reclaim_venue === true
  const adminCanCancel = administrator && current?.lifecycle.can_admin_cancel === true
  const privateAction = action?.kind === 'admin-cancel' || action?.kind === 'reclaim'
  const actionAllowed = action && current && (action.kind === 'cancel' ? !administrator && current.caps?.can_cancel_event : action.kind === 'freeze' ? adminCanFreeze : action.kind === 'reclaim' ? adminCanReclaim : action.kind === 'admin-cancel' ? adminCanCancel : adminCanUnfreeze)
  const actionForm = action && actionAllowed && <form className="auth-form" onSubmit={e => {
        e.preventDefault(); if (!reason.trim() || (!privateAction && !studentNotice.trim()) || reason.trim().length > 2000 || studentNotice.trim().length > 2000) return
        const snapshot = action
        if (!window.confirm(snapshot.kind === 'reclaim' ? 'Release the confirmed venue and booking buffers? The Event will remain frozen and require approved replacement arrangements.' : snapshot.kind === 'admin-cancel' ? 'Permanently cancel this Event now? Any active booking will be released and affected students will receive a cancellation update.' : snapshot.kind === 'cancel' ? 'Cancel the Event? Registrations and invitation history are preserved; payments and refunds must be handled externally.' : snapshot.kind === 'freeze' ? (current.lifecycle.operational_freeze ? 'Pause registration and attendance until the Event is resumed? If still frozen at scheduled end, the Event will be cancelled.' : 'Freeze this Event until its original scheduled start? If that deadline has passed, cancellation is immediate.') : 'Unfreeze only if Supabase confirms the cancellation deadline has not passed?')) return
        void run(async signal => {
          const latest = await fresh(snapshot.version, signal)
          if (snapshot.kind === 'cancel') { if (administrator || !latest.caps?.can_cancel_event) throw { code: '42501' }; const result = await cancelPublishedEvent(event, snapshot.version, reason.trim(), studentNotice.trim()); return `Supabase confirmed Event status: ${result.status}. Participation history is preserved; external refunds remain outside CampusLink. A replacement date or venue requires a new Event request.` }
          if (!administrator) throw { code: '42501' }
          if (snapshot.kind === 'reclaim') {
            if (!latest.lifecycle.can_reclaim_venue) throw { code: 'PT409' }
            await reclaimEventVenue(event, snapshot.version, reason)
            return 'Venue reclaimed. The Event remains frozen.'
          }
          if (snapshot.kind === 'admin-cancel') {
            if (!latest.lifecycle.can_admin_cancel) throw { code: 'PT409' }
            await adminCancelPublishedEvent(event, snapshot.version, reason)
            return 'Event cancelled. Participation and booking history are preserved.'
          }
          if (snapshot.kind === 'unfreeze' ? latest.lifecycle.status !== 'frozen' || latest.lifecycle.can_resume === false : latest.lifecycle.frozen_at || !['active', 'started'].includes(latest.lifecycle.status)) throw { code: 'PT422' }
          const result = snapshot.kind === 'freeze' ? await freezeEvent(event, snapshot.version, reason.trim(), studentNotice.trim()) : await unfreezeEvent(event, snapshot.version, reason.trim(), studentNotice.trim())
          return `Supabase confirmed Event status: ${result.status}.`
        })
      }}><h3>{action.kind === 'cancel' ? 'Cancel Published Event' : action.kind === 'freeze' ? 'Freeze Event' : action.kind === 'reclaim' ? 'Reclaim Venue' : action.kind === 'admin-cancel' ? 'Cancel Event Immediately' : 'Unfreeze Event'}</h3>{action.kind === 'reclaim' && <p>Confirmed booking: {venueName(current.lifecycle.arrangements?.venue_id ?? null)}{current.lifecycle.arrangements && ` · ${malaysiaDate(current.lifecycle.arrangements.starts_at)} – ${malaysiaDate(current.lifecycle.arrangements.ends_at)}`}. The booking and its preparation and cleanup time will be released.</p>}{action.kind === 'admin-cancel' && <p>This permanently cancels the Event, releases any confirmed booking and sends an update to affected students.</p>}{action.kind === 'cancel' && <p>Cancellation closes active reservations and invalidates pending invitations atomically, preserving confirmed participation and history. CampusLink does not process payments or refunds.</p>}<label>{administrator ? 'Private moderation reason' : 'Cancellation reason'}<textarea required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>{!privateAction && <label>Student-facing notice<textarea required maxLength={2000} value={studentNotice} onChange={e => setStudentNotice(e.target.value)} /></label>}<div className="clubs-actions"><button disabled={disabled || action.version !== current.lifecycle.version || !reason.trim() || (!privateAction && !studentNotice.trim())}>{action.kind === 'admin-cancel' ? 'Confirm Immediate Cancellation' : action.kind === 'reclaim' ? 'Confirm Reclamation' : `Confirm ${action.kind}`}</button><button disabled={busy} type="button" onClick={() => { setAction(null); setReason(''); setStudentNotice('') }}>Close</button></div>{action.version !== current.lifecycle.version && <p role="alert">The Event version changed. Reload before this action.</p>}</form>
  return <section className={administrator ? 'event-student-page admin-event-lifecycle event-management-workspace event-lifecycle-workspace' : 'event-student-page event-management-workspace event-lifecycle-workspace'}>{!embedded && !management && <><h2>Event Lifecycle</h2><div className="clubs-actions">{administrator ? <Link to="/clubs/admin/events">Administrator Events</Link> : <Link to={`/clubs/${club}/events/${event}/manage`}>Event Management</Link>}<IconButton label="Reload Event State" disabled={busy} onClick={() => void reload()}><RefreshCw size={18} aria-hidden="true" /></IconButton></div></>}
    {!management && (embedded || current) && <CompactToolbar className="event-lifecycle-status-toolbar" aria-label="Event status and controls">
      {current && <><EventStatus status={current.lifecycle.status} /><small>Event version {current.lifecycle.version}</small></>}
      {embedded && <IconButton label="Reload Event State" disabled={busy} onClick={() => void reload()}><RefreshCw size={17} aria-hidden="true" /></IconButton>}
    </CompactToolbar>}
    {notice && <p role="status">{notice}</p>}{error && <div role="alert" className="event-lifecycle-error"><p>{error}</p>{errorReference && <details><summary>Technical details</summary><code>{errorReference}</code></details>}{blocked && management && <button onClick={() => void reload()}>Reload Event State</button>}{blocked && <p>No automatic retry was made. Reload Event State before retrying; an uncertain request may have completed.</p>}</div>}
    {!read && <p role="status">Loading protected Event lifecycle…</p>}{!error && read?.error && <p role="alert">{read.error}</p>}{revoked && <p role="alert">Lifecycle access must be reverified.</p>}
    {current && <>
      {!administrator && (overview || historyTab) && <LeaderCancellationNotice key={`${userId}:${event}`} userId={userId} event={event} club={club!} canCancel={false} filter={panel === 'overview' ? 'pending' : panel === 'history' ? 'history' : undefined} />}
      {!embedded && !management && <><h3>{current.title}</h3><p>{current.clubName} · Club {current.lifecycle.club_status}</p></>}
      {administrator && current.lifecycle.status === 'frozen' && <EventHoldNotice status="frozen">Review the hold deadline and authorized lifecycle actions below.</EventHoldNotice>}
      {administrator && current.lifecycle.status === 'cancelled' && <EventHoldNotice status="cancelled"><a className="cl-button" data-variant="ghost" href="#cancellation-participants">Confirmed participation</a></EventHoldNotice>}
      {(overview || arrangements) && current.lifecycle.freeze_reason && <p>Freeze reason: {current.lifecycle.freeze_reason}</p>}
      {(overview || arrangements || historyTab) && current.lifecycle.reclamation && (!management || historyTab || (current.lifecycle.reclamation_active_episode && current.lifecycle.status === 'frozen') || current.lifecycle.venue_reclaimed) && <aside className="event-administrative-notice" aria-label="Venue reclamation">
        <strong>{current.lifecycle.venue_reclaimed && current.lifecycle.status === 'frozen' ? 'Frozen · Venue Reassignment Required' : current.lifecycle.reclamation_active_episode && current.lifecycle.status === 'frozen' ? 'Replacement arrangements approved. Awaiting university administrator resumption.' : 'Previous Venue Reclamation'}</strong>
        <p>{current.lifecycle.reclamation.venue_name} · Released {malaysiaDate(current.lifecycle.reclamation.reclaimed_at)}</p>
        <p>{current.lifecycle.reclamation.reason}</p><p>Original cancellation deadline: {malaysiaDate(current.lifecycle.reclamation.freeze_deadline)}</p>
      </aside>}
      {!management && !administrator && current.club && <Link to={`/clubs/${current.club}/events/${event}`}>Event Details</Link>}
      {administrator && overview && current.lifecycle.actual_start && <p>Actual commencement: {malaysiaDate(current.lifecycle.actual_start)}</p>}
      {administrator && overview && current.lifecycle.arrangements?.campus_kind === 'on_campus' &&
        current.lifecycle.booking_active !== undefined && <p>University booking: {current.lifecycle.booking_active ? 'Active' : 'Released or unavailable'}</p>}
      {arrangements && !administrator && current.lifecycle.actual_start && <p>Arrangements cannot change after the Event has commenced.</p>}
      {(overview || arrangements) && current.lifecycle.freeze_deadline && (!management || !current.lifecycle.reclamation) && <section className="clubs-card"><h3>Fixed freeze cancellation deadline</h3><p>{malaysiaDate(current.lifecycle.freeze_deadline)} (Asia/Kuala_Lumpur)</p><p>Effective cancellation occurs at this deadline using database time, even if maintenance has not recorded the cancellation yet. It cannot then be revived or unfrozen. The Leader cannot reset or postpone the deadline.</p>{current.lifecycle.status === 'frozen' && <p>A frozen schedule change needs separate, version-bound administrator authorization through the university revision review workflow.</p>}</section>}
      {current.lifecycle.inactive_club_deadline && <p>Inactive-club deadline: {malaysiaDate(current.lifecycle.inactive_club_deadline)}. Organizer actions remain blocked while the club is inactive.</p>}
      {current.lifecycle.effective_cancelled_at && <p>Effectively cancelled at {malaysiaDate(current.lifecycle.effective_cancelled_at)}.</p>}
      {embedded && administrator && <nav className="admin-event-jumps" aria-label="Event record sections">
        <a href="#effective-event-arrangements">Overview &amp; Venue</a>
        <a href="#administrative-actions">Lifecycle &amp; Cancellation</a>
        {revisionsPanel && <a href="#admin-event-revisions">Revisions</a>}
        {auditPanel && <a href="#admin-event-audit">History</a>}
      </nav>}
      {management && overview && current.lifecycle.arrangements && <p>Expected attendance: {current.lifecycle.arrangements.expected_attendance}</p>}
      {management && overview && current.lifecycle.venue_reclaimed && current.caps?.can_edit_arrangements && <Link to={management.arrangementsPath}>Reschedule Event</Link>}
      {management && overview && current.lifecycle.reclamation_active_episode && <Link to={management.arrangementsPath}>View replacement approval status</Link>}
      {management && arrangements && current.history.filter(row => row.current && row.requires_administrator && !row.review).slice(0, 1).map(row => <section key={row.request_id}>
        <h3>Proposed arrangements awaiting university approval</h3>
        <LifecycleArrangement revision={row.revision} venue={venueName(row.revision.venue_id)} />
      </section>)}
      {arrangements && <section id="effective-event-arrangements"><h3>{embedded?'Event Overview':'Currently effective arrangements'}</h3>{current.lifecycle.arrangements ? <LifecycleArrangement hideTitle revision={current.lifecycle.arrangements} venue={current.lifecycle.venue_reclaimed ? "Venue reclaimed" : sharedDetails && !sharedDetails.historical_details_unavailable ? sharedDetails.location : venueName(current.lifecycle.arrangements.venue_id)} /> : <p>Private arrangements are unavailable under the current club access rules.</p>}</section>}
      {embedded && administrator ? <AdminCancellationRequests userId={userId} event={event} version={current.lifecycle.version} title={current.title} status={current.lifecycle.status} statusControls={<><div className="clubs-actions">{adminCanFreeze && <button disabled={disabled} onClick={() => begin('freeze')}>Freeze Event</button>}{adminCanUnfreeze && <button disabled={disabled} onClick={() => begin('unfreeze')}>Unfreeze Event</button>}{adminCanReclaim && <button disabled={disabled} onClick={() => begin('reclaim')}>Reclaim Venue</button>}{adminCanCancel && <button disabled={disabled} onClick={() => begin('admin-cancel')}>Cancel Event Immediately</button>}</div>{actionForm}</>} /> : <>      <div className="clubs-actions">
        {arrangements && !administrator && current.caps?.can_edit_arrangements && current.lifecycle.arrangements && <button disabled={disabled} onClick={() => { setRevisionDirty(false);setEditor({ version: current.lifecycle.version, planId: current.lifecycle.arrangements!.plan_id, fields: revisionFields(current.lifecycle.arrangements!) }); setAction(null); setReason(''); setNotice('') }}>{current.lifecycle.venue_reclaimed ? 'Reschedule Event' : 'Revise Published Arrangements'}</button>}
        {overview && !administrator && current.caps?.can_cancel_event && <button className={management ? 'event-cancel-action' : undefined} disabled={disabled} onClick={() => begin('cancel')}>Cancel Published Event</button>}
        {adminCanFreeze && <button disabled={disabled} onClick={() => begin('freeze')}>Freeze Event</button>}{adminCanUnfreeze && <button disabled={disabled} onClick={() => begin('unfreeze')}>Unfreeze Event</button>}{adminCanReclaim && <button disabled={disabled} onClick={() => begin('reclaim')}>Reclaim Venue</button>}{adminCanCancel && <button disabled={disabled} onClick={() => begin('admin-cancel')}>Cancel Event Immediately</button>}
      </div></>}


      {arrangements && editor && !administrator && current.caps?.can_edit_arrangements && <section><details className="event-context-help"><summary>Revision requirements</summary><p>Any revision from or to on-campus arrangements requires university approval. Off-campus revisions can activate directly when permitted. Confirmed registrations remain valid.</p><p>After any invitation or registration activity, Supabase fixes the audience, admission mode and fee. Capacity cannot fall below occupied places. Historical activity is checked by Supabase, not inferred from current participant lists.</p></details><label>Revision reason (required)<textarea required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>{editor.version !== current.lifecycle.version && <p role="alert">This editor is based on an older version. Reload and reopen it before submitting.</p>}
      </section>}
    </>}
    {editor && !administrator && !revoked && !read?.error && (!current || current.caps?.can_edit_arrangements) && <div hidden={!arrangements || !current || !current.caps?.can_edit_arrangements || blocked}>
      <EventPhotoEditor onDirty={()=>setRevisionDirty(true)} published planId={editor.planId} prepare={preparePhotos} disabled={disabled || !current || editor.version !== current.lifecycle.version} revalidating={!current} />
    </div>}
    {current && <>
      {arrangements && editor && !administrator && current.caps?.can_edit_arrangements && <section>
        <ArrangementForm publishedRevision fields={editor.fields} change={fields => {setRevisionDirty(true);setEditor({ ...editor, fields })}} venues={venues?.data?.slice(0, eventPageSize) ?? []} busy={disabled || editor.version !== current.lifecycle.version} cancel={() => { if((revisionDirty || reason.trim())&&!discardPlanningDraft())return;setEditor(null); setReason('');setRevisionDirty(false) }} save={() => {
          if (!reason.trim() || reason.trim().length > 2000) { setError('A revision reason of 1–2,000 characters is required.'); return }
          const snapshot = editor
          // Freeze the validated media preparation context before native confirmation can trigger focus reloads.
          const prepareMedia=preparePhotos.current
          if (!window.confirm('Submit this full immutable revision? Supabase determines whether it activates or waits for administrator approval. Existing bookings remain effective until approval. Confirmed registrations are preserved.')) return
          void run(async signal => { const latest = await fresh(snapshot.version, signal); if (!latest.caps?.can_edit_arrangements) throw { code: 'PT422' }; if(!prepareMedia)throw photoFailure('preparation',{code:'PHOTO_NOT_READY'});const imageIds = await prepareMedia(); if (signal.aborted) throw { code: '42501' }; const result = await reviseEvent(event, snapshot.version, { ...arrangementInput(snapshot.fields), ...(imageIds ? { imageIds } : {}) }, reason.trim()); return result.status === 'applied' ? 'Supabase confirmed activation of the revised arrangements.' : latest.lifecycle.venue_reclaimed ? 'Replacement submitted for university review. The Event remains frozen.' : 'Supabase confirmed a pending administrator revision. Current arrangements and reservation remain effective.' })
        }} />
        {editor.fields.campusKind === 'on_campus' && <>{venues?.error && <p role="alert">{venues.error}</p>}<CompactPages label="Event page navigation" page={venuePage} more={(venues?.data?.length ?? 0) > eventPageSize} busy={!venues || busy} change={setVenuePage} /></>}
      </section>}
      {!embedded && overview && actionForm}
      {!current.privateHistory && <p>Revision, notice and cohort reads are unavailable to a Leader of an inactive club. Administrator inspection remains separate.</p>}
      {revisionsPanel}
      {current.privateHistory && <>
        {!embedded && (arrangements || historyTab) && <>        <details className="event-management-disclosure"><summary>{panel === 'arrangements' ? 'Revision submissions and decisions' : 'Revision History'}</summary>{!current.history.length && <p>No published revision requests on this page.</p>}{current.history.slice(0, eventPageSize).map(row => <article key={row.request_id} className="clubs-card"><h4>Revision {row.revision.revision_number}</h4><p>{row.revision.id === current.lifecycle.arrangements?.id ? 'Currently effective' : row.review ? `Review: ${row.review.decision}` : row.current && row.requires_administrator ? 'Pending administrator review — not effective' : row.applied ? 'Previously activated' : row.superseded_by_commencement ? 'Superseded by commencement' : 'Superseded or no longer actionable'}</p><LifecycleArrangement revision={row.revision} venue={venueName(row.revision.venue_id)} /><p>Request reason: {row.reason}</p>{row.review && <p>{row.review.reviewer_name_snapshot || 'Name unavailable'} · {malaysiaDate(row.review.reviewed_at)} · {row.review.reason}</p>}{administrator && row.current && row.requires_administrator && !row.review && <Link to={`/clubs/admin/events/requests/${row.request_id}`}>Review exact revision and frozen reschedule authorization</Link>}</article>)}<CompactPages label="Event page navigation" page={historyPage} more={current.history.length > eventPageSize} busy={busy} change={setHistoryPage} /></details></>}
        {historyTab && <details className="event-management-disclosure event-history-timeline"><summary>Lifecycle History</summary>
          {!current.statuses.length && <p>No recorded status notices on this page.</p>}
          {current.statuses.slice(0, eventPageSize).map((row, index) => <ManagementRecord key={`${row.effective_at}:${index}`}
            heading="h4" title={row.status.replaceAll('_',' ').replace(/^./, letter=>letter.toUpperCase())} meta={malaysiaDate(row.effective_at)}><p>{row.notice}</p></ManagementRecord>)}
          <CompactPages label="Lifecycle history pages" page={statusPage} more={current.statuses.length > eventPageSize} busy={busy} change={setStatusPage} />
        </details>}
        {historyTab && current.lifecycle.status === 'cancelled' && <section id="cancellation-participants" className="event-cancellation-history">
          <h3>Cancellation Snapshot</h3>
          <p className="event-inspection-scope">Recorded participation at cancellation does not establish attendance or payment.</p>
          {!current.cohort.length && <p>No persisted cohort entries on this page. Effective cancellation remains authoritative even if maintenance has not recorded the snapshot yet.</p>}
          {(['confirmed_participant', 'pending_invitee'] as const).map(category => <details key={category} className="event-management-disclosure"
            open={category === 'confirmed_participant' ? true : undefined}>
            <summary>{category === 'confirmed_participant' ? 'Confirmed participants at cancellation' : 'Pending invitees at cancellation'}</summary>
            {current.cohort.slice(0, eventPageSize).filter(row => row.category === category).map((row, index) =>
              <ManagementRecord key={`${category}:${index}`} heading="h4" title={row.name || 'Name unavailable'} meta={malaysiaDate(row.effective_at)}>
                {category === 'pending_invitee' && <p>Issuer: {row.issuer_name || 'Name unavailable'}{row.invitation_issued_at ? ` · Issued ${malaysiaDate(row.invitation_issued_at)}` : ''}{row.invitation_expires_at ? ` · Invitation expiry ${malaysiaDate(row.invitation_expires_at)}` : ''}</p>}
              </ManagementRecord>
            )}
          </details>)}
          <CompactPages label="Cancellation snapshot pages" page={cohortPage} more={current.cohort.length > eventPageSize} busy={busy} change={setCohortPage} />
        </section>}
      </>}
      {auditPanel}
    </>}
  </section>
}

function revisionFields(revision: EventRevision): ArrangementFields {
  return { title: revision.title, description: revision.description, audience: revision.audience, campusKind: revision.campus_kind, registrationMode: revision.registration_mode, feeMyr: revision.fee_myr, startsLocal: malaysiaInput(revision.starts_at), endsLocal: malaysiaInput(revision.ends_at), venue: revision.venue_id ?? '', location: revision.external_location ?? '', attendance: String(revision.expected_attendance), capacity: String(revision.capacity), originalStartsAt: revision.starts_at, originalEndsAt: revision.ends_at }
}
function LifecycleArrangement({ revision, venue, hideTitle=false }: { revision: EventRevision; venue: string; hideTitle?: boolean }) {
  return <article className="clubs-card">{!hideTitle && <h4>{revision.title}</h4>}<p className="proposal-body">{revision.description}</p><p>{malaysiaDate(revision.starts_at)} – {malaysiaDate(revision.ends_at)} (Asia/Kuala_Lumpur)</p><p>{revision.campus_kind === 'on_campus' ? `On-campus: ${venue}` : `Off-campus: ${revision.external_location}`}</p><p>Audience: {revision.audience} · {revision.registration_mode} · RM {revision.fee_myr.toFixed(2)}</p><p>Expected attendance {revision.expected_attendance} · Maximum capacity {revision.capacity}</p></article>
}
