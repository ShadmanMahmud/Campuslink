import { ContextMenu } from '../../ui/ContextMenu'
import { StatusBadge, TabNavigation } from '../../ui/InteractionControls'
import { ManagementRecord } from '../../ui/ManagementRecord'
import { Toast } from '../../ui/Toast'
import EventExecution from './EventExecution'
import {ArrowLeft, RefreshCw} from 'lucide-react'
import {IconButton, CompactPages, CompactSearch, CompactToolbar} from '../../ui/CompactControls'
import {useConfirmation} from '../../ui/useConfirmation'
import './event-management.css'
import { getEventLifecycle } from './eventLifecycleApi'
import { getExecution } from './eventExecutionApi'
import Lifecycle from './EventLifecycleWorkspace'
import { EventPhotos } from './EventPhotos'
import { dashboardPath, dashboardTabs } from './eventDashboardApi'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { id } from './contracts'
import { eventId, type EventId } from './eventTypes'
import { cancelEventInvitation, getEventCapabilities, getEventDetails, getEventInvitations, getEventParticipants, issueEventInvitation, removeEventParticipant, searchEventCandidates } from './eventParticipationApi'
import { authorizationLost, eventError } from './eventErrors'
import { hasEventManagementAccess } from './eventActions'
import { useStudentEventRefresh } from './useStudentEvents'
import useEventRead from './useEventRead'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { EventHoldNotice, EventSchedule, EventStatus } from './StudentEventComponents'
import EventInviteSearch, { type EventCandidateSelection } from './EventInviteSearch'
import { searchEventParticipants, type InvitationExpiry } from './eventParticipationApi'

const managementTabs = ['overview', 'arrangements', 'participation', 'attendance', 'history'] as const

export default function EventManagementPage({ userId, legacy = false }: { userId: string; legacy?: boolean }) {
  const { eventId: raw = '', clubId = '' } = useParams()
  let event: EventId; let club: string
  try { event = eventId(raw); club = id('club')(clubId) }
  catch { return <p role="alert">This Event management link is invalid.</p> }
  return <Manage key={`${userId}:${raw}:${clubId}`} userId={userId} event={event} club={club} legacy={legacy} />
}

function Manage({ userId, event, club, legacy }: { userId: string; event: EventId; club: string; legacy: boolean }) {
  const [query] = useSearchParams()
  const requestedTab = managementTabs.find(tab => tab === query.get('tab')) ?? (legacy ? 'arrangements' : 'overview')
  const from = dashboardTabs.find(tab => tab === query.get('from')) ?? 'published'
  const basePath = `/clubs/${club}/events/${event}/manage`
  function tabLink(tab: typeof managementTabs[number]) {
    return `${basePath}?tab=${tab}&from=${from}`
  }
  const confirmation = useConfirmation()
  const [reloadKey, setReloadKey] = useState(0)
  const [composerOpen,setComposerOpen]=useState(false)
  const dismissConfirmation=confirmation.dismiss
  const refresh = useStudentEventRefresh(userId)
  const [invitationPage, setInvitationPage] = useState(0), [participantPage, setParticipantPage] = useState(0)
  const [participantSearch, setParticipantSearch] = useState('')
  const [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [revoked, setRevoked] = useState(false)
  const [notice, setNotice] = useState(''), [error, setError] = useState('')
  const [decision, setDecision] = useState<{ kind: 'cancel' | 'remove'; id: string; name: string } | null>(null)
  const [reason, setReason] = useState('')
  const lock = useRef(false), active = useRef<AbortController | null>(null), blockedRef = useRef(false)
  const refreshPage = refresh.refresh
  const searchUnavailable = useCallback((denied: boolean) => { if (denied) setRevoked(true); refreshPage() }, [refreshPage])
  useEffect(() => () => active.current?.abort(), [])
  const load = useCallback(async (signal: AbortSignal) => {
    const [result, caps] = await Promise.all([getEventDetails(event, signal).then(details => ({ details }), error => ({ error })), getEventCapabilities(event, signal)])
    if ('error' in result) {
      if (!caps.is_current_leader || !authorizationLost(result.error)) throw result.error
      const lifecycle = await getEventLifecycle(event, signal)
      if (lifecycle.club_status === 'active' || lifecycle.event_id !== event || lifecycle.status !== caps.effective_status) throw result.error
      // Independent lifecycle authorization permits a status-only inactive-club view.
      return { details: null, caps }
    }
    const { details } = result
    if (details.club_id !== club) throw { code: '42501' }
    if (details.status !== caps.effective_status) throw { code: 'PT409' }
    if (legacy ? !caps.is_current_leader : !hasEventManagementAccess(caps)) throw { code: '42501' }
    return { details, caps }
  }, [event, club, legacy])
  const read = useEventRead(userId, load, refresh.revision, 0, true)
  const retained = !revoked ? read?.data : undefined
  const context = read?.revision === refresh.revision ? retained : undefined
  const canReadExecution = !!(context?.details || context?.caps.is_current_leader)
  const loadExecution = useCallback((signal: AbortSignal) => canReadExecution ? getExecution(event, signal) : Promise.resolve(null), [event, canReadExecution])
  const execution = useEventRead(userId, loadExecution, refresh.revision)
  const executionData = canReadExecution ? execution?.data : undefined
  const canReadAttendance = !!executionData?.can_search_attendance
  const baseTabs = context?.caps.is_current_leader ? managementTabs : (['overview', 'participation', 'attendance'] as const)
  const tabs = baseTabs.filter(tab => tab !== 'attendance' || canReadAttendance)
  const tab = requestedTab === 'attendance' ? 'attendance' :
    context && !context.caps.is_current_leader && !query.has('tab') ? 'participation' :
      tabs.some(tab => tab === requestedTab) ? requestedTab : 'participation'
  const loadParticipation = useCallback(async (signal: AbortSignal) => {
    if (!context?.details || tab !== 'participation') return null
    const {caps, details} = context
    const [invitations, participants] = await Promise.all([
      caps.can_view_invitations ? getEventInvitations(event, eventPage(invitationPage), signal) : Promise.resolve([]),
      caps.can_view_participants ? (participantSearch.trim() ? searchEventParticipants(event, participantSearch, eventPage(participantPage), signal) : getEventParticipants(event, eventPage(participantPage), signal)) : Promise.resolve([]),
    ])
    return { details, caps, invitations, participants }
  }, [context, event, invitationPage, participantPage, participantSearch, tab])
  const participation = useEventRead(userId, loadParticipation, refresh.revision, participantSearch ? 250 : 0)
  const current = context ? participation?.data : undefined
  useEffect(()=>{if(revoked||read?.error||tab!=='participation')dismissConfirmation()},[revoked,read?.error,tab,dismissConfirmation])
  // Discard sensitive selection and reason after a confirmed authorization/read failure.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error) { setDecision(null); setReason(''); setComposerOpen(false) } }, [read?.error])
  function invalidate() { window.dispatchEvent(new CustomEvent('campuslink:student-event-change', { detail: { userId } })) }
  async function run(work: (signal: AbortSignal) => Promise<string>) {
    if (lock.current || blockedRef.current || revoked) return
    lock.current = true; setBusy(true); setNotice(''); setError('')
    const request = new AbortController(); active.current = request
    try { const message = await work(request.signal); if (!request.signal.aborted) setNotice(message) }
    catch (failure) { if (!request.signal.aborted) { blockedRef.current = true; setBlocked(true); setError(eventError(failure)); if (authorizationLost(failure)) setRevoked(true) } }
    finally { if (!request.signal.aborted) { lock.current = false; setBusy(false); setDecision(null); setReason(''); invalidate() } }
  }
  async function reload() {
    if (lock.current) return
    lock.current = true; setBusy(true); setNotice(''); setError('')
    const request = new AbortController(); active.current = request; invalidate()
    try { await load(request.signal); if (!request.signal.aborted) { blockedRef.current = false; setBlocked(false); setRevoked(false); setReloadKey(key => key + 1) } }
    catch (failure) { if (!request.signal.aborted) { blockedRef.current = true; setBlocked(true); setError(eventError(failure)) } }
    finally { if (!request.signal.aborted) { lock.current = false; setBusy(false); invalidate() } }
  }
  async function capabilities(signal: AbortSignal) {
    const caps = await getEventCapabilities(event, signal)
    if (signal.aborted) throw { code: '42501' }
    return caps
  }
  async function send(selection: EventCandidateSelection, expiry: InvitationExpiry, custom: string | null) {
    if (!window.confirm(`Send an account-bound Event invitation to ${selection.name}? It reserves a place until the invitation expires.`)) return
    await run(async signal => {
      const caps = await capabilities(signal)
      if (!caps.can_invite) throw { code: 'PT422' }
      const rows = await searchEventCandidates(event, selection.query, selection.mode, 20, signal)
      const candidate = rows.find(row => row.student_uuid === selection.student)
      if (!candidate?.can_invite || candidate.ambiguous_name || candidate.has_confirmed_registration || candidate.has_pending_invitation || signal.aborted) throw { code: 'PT409' }
      await issueEventInvitation(event, selection.student, expiry, custom)
      return 'Invitation sent.'
    })
  }
  const disabled = busy || blocked
  const lifecycle = context?.caps.effective_status
  const archivedParticipants = context?.caps.is_current_leader && context.details &&
    !context.details.historical_details_unavailable && context.details.club_status === 'active'
  return <section className="event-student-page event-management-workspace" data-management-tab={tab}>
    <div className="clubs-card-heading">
      <Link className="event-management-back" to={context?.caps.is_current_leader ? dashboardPath(club, from) : context ? `/clubs/${club}/manage/events` : `/clubs/${club}/events/${event}`}>
        <ArrowLeft size={16} aria-hidden="true" />{context?.caps.is_current_leader ? 'Back to My Club Events' : context ? 'Back to Club Event tools' : 'Back to Event Details'}
      </Link>
      <IconButton label={legacy ? 'Reload Event State' : 'Reload authoritative state'} disabled={busy} onClick={() => void reload()}><RefreshCw size={18} aria-hidden="true" /></IconButton>
    </div>
    <header className="organizer-event-header"><div><h2>{context?.details?.title ?? 'Event Management'}</h2>
      {context?.details && <p>{context.details.club_name}</p>}</div>
      {context && <EventStatus status={context.caps.effective_status} waiting={context.caps.waiting_to_start} venueReclaimed={context.details?.venue_reclaimed} />}
    </header>
    {context && <>
      {lifecycle === 'frozen' && <EventHoldNotice status="frozen">
        Registration and attendance are paused. Existing records remain available to authorized organizers.
      </EventHoldNotice>}
      {lifecycle === 'cancelled' && <EventHoldNotice status="cancelled">
        <p>Existing participation records are retained.</p>
        {(archivedParticipants || context.caps.can_view_participants) && tab !== (archivedParticipants ? 'history' : 'participation') &&
          <Link className="cl-button" data-variant="ghost" to={tabLink(archivedParticipants ? 'history' : 'participation')}>Confirmed participation</Link>}
      </EventHoldNotice>}
      <TabNavigation className="event-management-tabs" aria-label="Event Management sections">
        {tabs.map(section => <Link key={section} to={tabLink(section)} aria-current={tab === section ? 'page' : undefined}>{section[0].toUpperCase() + section.slice(1)}</Link>)}
      </TabNavigation>
    </>}
    <Toast message={notice} dismiss={() => setNotice('')} />{error && <p role="alert">{error} No automatic retry was made.</p>}
    {blocked && <p>Reload authoritative state before retrying. An uncertain request may have completed.</p>}
    {(!read || read.revision !== refresh.revision) && <p role="status">Loading Event management…</p>}{read?.error && <p role="alert">{read.error}</p>}{revoked && <p role="alert">Organizer access must be rechecked before continuing.</p>}
    {retained?.caps.is_current_leader && tab !== 'attendance' && <div hidden={!context}><Lifecycle key={reloadKey} userId={userId} event={event} club={club} administrator={false} plan={null}
      management={{ tab, caps: retained.caps, details: retained.details, arrangementsPath: tabLink('arrangements') }} /></div>}
    {context && tab === 'attendance' && (!execution ? <p role="status">Checking attendance access…</p> :
      !canReadAttendance && <p role="alert">Attendance tools are unavailable for this Event or account.</p>)}
    {context && executionData && tab !== 'arrangements' && (tab !== 'attendance' || canReadAttendance) &&
      <EventExecution key={tab} userId={userId} event={event} tab={tab} leader={context.caps.is_current_leader} canInvite={context.caps.can_invite}
        data={executionData} lifecycle={context.caps.effective_status} revision={refresh.revision} attendancePath={canReadAttendance ? tabLink('attendance') : undefined} />}
    {context?.details && tab === 'overview' && <section aria-label="Event details">
      {!context.details.historical_details_unavailable && <>
        <div className="event-management-facts">
          <div><strong>Approved schedule</strong><EventSchedule startsAt={context.details.starts_at} endsAt={context.details.ends_at} /></div>
          <div><strong>Venue</strong><p>{context.details.location}</p></div>
          <div><strong>Admission fee</strong><p>{context.details.fee_myr ? 'RM ' + context.details.fee_myr.toFixed(2) : 'Free'}</p></div>
        </div>
        {!context.details.essential_only && <><p className="proposal-body">{context.details.description}</p>
          <p>Audience: {context.details.audience} · Registration: {context.details.registration_mode === 'open' ? 'Open registration' : 'Invitation only'}</p>
          <p>Maximum capacity {context.details.capacity} · Occupied places {context.details.occupied} (confirmed registrations plus valid pending invitations).</p></>}
        <EventPhotos eventId={event} />
      </>}
      <Link to={`/clubs/${club}/events/${event}`}>Student Event Details</Link>
    </section>}
    {context && tab==='participation' && (!context.details ? <p>Participation is unavailable while the club is inactive.</p> : !participation ? <p role="status">Loading participation…</p> : participation.error && <p role="alert">{participation.error}</p>)}
    {tab==='participation' && current && <>
      {!current.details.historical_details_unavailable && typeof current.details.capacity === 'number' && typeof current.details.occupied === 'number' &&
        <p>Occupied places {current.details.occupied} of {current.details.capacity} · {Math.max(0,current.details.capacity-current.details.occupied)} available</p>}

      {current.caps.can_invite && !disabled && <><button className="cl-button event-invitation-trigger" data-variant="primary" type="button" aria-expanded={composerOpen} onClick={()=>setComposerOpen(value=>!value)}>Send Invitation</button>{composerOpen && <EventInviteSearch key={`${userId}:${event}:${refresh.revision}`} userId={userId} event={event} busy={busy} send={(selection, expiry, custom) => void send(selection, expiry, custom)} unavailable={searchUnavailable} />}</>}
      {!current.caps.can_invite && current.caps.can_view_invitations && <p>{current.caps.effective_status === 'frozen' ? 'New invitations are paused while the Event is frozen.' : 'New invitations are unavailable for the current Event, capacity or club state.'}</p>}
      {current.caps.can_view_invitations && <details className="event-management-disclosure"><summary>Event Invitations <small>({Math.min(current.invitations.length,eventPageSize)} on this page{current.invitations.length>eventPageSize?' + more':''})</small></summary>{!current.invitations.length && <p>No invitations on this page.</p>}
        {current.invitations.slice(0, eventPageSize).map(row => <ManagementRecord heading="h4" key={row.invitation_id}
          title={row.recipient_name || 'Name unavailable'}
          meta={<>Issued by {row.issuer_name || 'Name unavailable'} · {malaysiaDate(row.issued_at)}<br />Expires {malaysiaDate(row.expires_at)} (Malaysia time)</>}
          status={<StatusBadge state={row.status} tone={row.status === 'pending' ? 'warning' : row.status === 'accepted' ? 'success' : 'neutral'}>Status: {row.status}</StatusBadge>}
          actions={row.can_cancel && current.caps.can_cancel_invitations && <button className="cl-button" data-variant="ghost" disabled={disabled} onClick={() => { setDecision({ kind: 'cancel', id: row.invitation_id, name: row.recipient_name }); setReason(''); setNotice('') }}>Cancel Invitation</button>} />)}
        <CompactPages label="Event page navigation" page={invitationPage} more={current.invitations.length > eventPageSize} busy={busy} change={page => { setInvitationPage(page); setDecision(null); setReason(''); setNotice('') }} />
      </details>}
    </>}
      {tab==='participation' && context?.details && context.caps.can_view_participants && <details className="event-management-disclosure"><summary>Confirmed Participants {current && <small>({Math.min(current.participants.length,eventPageSize)} on this page{current.participants.length>eventPageSize?' + more':''})</small>}</summary>
        <CompactToolbar aria-label="Participant filters"><CompactSearch label="Search registered participants" value={participantSearch} change={value=>{setParticipantSearch(value.slice(0,120));setParticipantPage(0)}} /></CompactToolbar>
        {!current && <p role="status">Loading confirmed participants…</p>}
        {current && <>{!current.participants.length && <p>No confirmed participants on this page.</p>}
        {current.participants.slice(0, eventPageSize).map(row => <ManagementRecord heading="h4" key={row.registration_id} title={row.name || 'Name unavailable'} meta={`Confirmed ${malaysiaDate(row.confirmed_at)}`} actions={row.can_remove && current.caps.can_manage_participants && <ContextMenu className="event-row-menu" label={'Actions for ' + (row.name || 'participant')} actions={[{
          label: 'Remove Participant', disabled, destructive: true,
          run: () => { setDecision({ kind: 'remove', id: row.registration_id, name: row.name }); setReason(''); setNotice('') },
        }]} />} />)}
        <CompactPages label="Event page navigation" page={participantPage} more={current.participants.length > eventPageSize} busy={busy} change={page => { setParticipantPage(page); setDecision(null); setReason(''); setNotice('') }} /></>}
      </details>}
      {tab==='participation' && current && decision && !disabled && (decision.kind === 'cancel' ? current.caps.can_cancel_invitations : current.caps.can_manage_participants) && <form className="auth-form" onSubmit={e => {
        e.preventDefault()
        if (!reason.trim() || reason.trim().length > 2000) return
        const snapshot = decision, explanation = decision.kind === 'cancel' ? 'Cancel this Event invitation?' : 'Remove this Event participant? Club membership is unchanged and no permanent rejoining ban is imposed.'
        const explanationReason=reason.trim()
        void confirmation.confirm({title:decision.kind==='cancel'?'Cancel Event Invitation':'Remove Event Participant',description:<><strong>{decision.name || 'Name unavailable'}</strong><p>{explanation}</p><p>{explanationReason}</p></>,confirmLabel:decision.kind==='cancel'?'Confirm Cancellation':'Confirm Removal',destructive:true},async()=>{await run(async signal => {
          const caps = await capabilities(signal)
          if (snapshot.kind === 'cancel' ? !caps.can_cancel_invitations : !caps.can_manage_participants) throw { code: 'PT422' }
          // Scope lookup to this Event and recheck the per-record permission.
          for (let offset = 0; offset <= 1000000; offset += 50) {
            if (snapshot.kind === 'cancel') {
              const rows = await getEventInvitations(event, { limit: 50, offset }, signal)
              const row = rows.find(item => item.invitation_id === snapshot.id)
              if (row) { if (!row.can_cancel || signal.aborted) throw { code: 'PT409' }; const result = await cancelEventInvitation(row.invitation_id, reason.trim()); return `Invitation status confirmed by Supabase: ${result.status}.` }
              if (rows.length < 50) break
            } else {
              const rows = await getEventParticipants(event, { limit: 50, offset }, signal)
              const row = rows.find(item => item.registration_id === snapshot.id)
              if (row) { if (!row.can_remove || signal.aborted) throw { code: 'PT409' }; const result = await removeEventParticipant(row.registration_id, reason.trim()); return `Participation status confirmed by Supabase: ${result.status}. Club membership is unchanged.` }
              if (rows.length < 50) break
            }
          }
          throw { code: 'PT409' }
        })})
      }}><h3>{decision.kind === 'cancel' ? 'Cancel Event Invitation' : 'Remove Event Participant'}</h3><p>{decision.name || 'Name unavailable'}</p>{decision.kind === 'remove' && <p>This removes Event participation only. It does not remove Club membership or impose a permanent rejoining ban.</p>}<label>Required reason<textarea required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label><div className="clubs-actions"><button className="auth-button" disabled={!reason.trim()}>Confirm {decision.kind === 'cancel' ? 'Cancellation' : 'Removal'}</button><button type="button" className="clubs-secondary" onClick={() => { setDecision(null); setReason('') }}>Close</button></div></form>}
    {confirmation.dialog}
  </section>
}
