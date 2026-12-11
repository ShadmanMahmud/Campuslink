import './event-management.css'
import { RefreshCw } from 'lucide-react'
import { CompactPages, IconButton } from '../../ui/CompactControls'
import usePlanningDraftGuard, { discardPlanningDraft } from './usePlanningDraftGuard'
import './event-planning.css'
import {getReviewDisplay} from './eventReviewDisplayApi'
import {ReviewComparison} from './eventReviewDisplay'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { rpc } from '../postsApi'
import { getClub } from '../clubsApi'
import useClubRefresh from '../useClubRefresh'
import useEventRead from './useEventRead'
import { getProposals } from './eventProposalsApi'
import { createLeaderPlan, getArrangements, getSubmission, getSubmissions, getReviewVenueNames, getVenues, publishOffCampus, saveArrangements, submitArrangements } from './eventArrangementsApi'
import { authorizationLost, eventError } from './eventErrors'
import { planId, type PlanId, type EventVenue } from './eventTypes'
import { arrangementErrors, arrangementFields, arrangementInput, malaysiaInput, malaysiaTimestamp, type ArrangementFields } from './arrangementPresentation'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import ProposalForm from './ProposalForm'
import { emptyConcept } from './proposalValidation'
import EventPhotoEditor, { EventPhotos } from './EventPhotos'
import { cleanupEventImages } from './eventPhotosApi'
import ArrangementForm from './ArrangementForm'
import { dashboardPath } from './eventDashboardApi'

const planPath = (club: string, plan: string) => `/clubs/${club}/event-plans/${plan}/arrangements`

async function leaderAccess(clubId: string, userId: string, signal: AbortSignal) {
  // Proposal read confirms verified planning-role access; the current club row
  // distinguishes Leader from Officer. The write RPC enforces both under lock.
  await getProposals(clubId, 'arrangements', { limit: 1, offset: 0 }, signal)
  const club = await getClub(clubId, signal)
  if (!club || club.status !== 'active' || club.leader_id !== userId) throw { code: '42501' }
  return club
}

function usePlanWrite() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [blocked, setBlocked] = useState(false)
  const lock = useRef(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function run<T>(work: (signal: AbortSignal) => Promise<T>, success: (result: T) => void, failure: (error: unknown) => void) {
    if (lock.current || blocked) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    const request = new AbortController(); controller.current = request
    try {
      const result = await work(request.signal)
      if (!request.signal.aborted) success(result)
    } catch (cause) {
      if (!request.signal.aborted) { setError(eventError(cause)); setBlocked(true); failure(cause) }
    } finally { lock.current = false; if (!request.signal.aborted) setBusy(false) }
  }
  return { busy, error, notice, blocked, run, setNotice, acknowledge: () => { setBlocked(false); setError('') } }
}

export default function EventArrangements({ userId }: { userId: string }) {
  const { clubId = '', planId: rawPlan } = useParams()
  return rawPlan ? <Arrangements key={`${userId}:${clubId}:${rawPlan}`} userId={userId} clubId={clubId} rawPlan={rawPlan} />
    : <NewPlan key={`${userId}:${clubId}:new`} userId={userId} clubId={clubId} />
}

function NewPlan({ userId, clubId }: { userId: string; clubId: string }) {
  const navigate = useNavigate()
  const focus = useClubRefresh()
  const write = usePlanWrite()
  const [dirty, setDirty] = useState(false)
  const load = useCallback((signal: AbortSignal) => leaderAccess(clubId, userId, signal), [clubId, userId])
  const read = useEventRead(userId, load, focus.revision)
  return <section className="event-student-page event-planning-page"><h2>Create Event Plan</h2><Link to={`/clubs/${clubId}`}>Back to Club</Link>
    <p className="planning-helper">Leader-initiated concept · Arrangements and publication follow separately.</p>
    {!read && <p role="status">Checking current Leader access…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {write.error && <p role="alert">{write.error}</p>}
    {write.blocked && <p>Creation may have completed. <Link to={dashboardPath(clubId)}>Check existing plans before intentionally starting another.</Link> No automatic retry was made.</p>}
    {!read?.error && (read?.data || (!read && dirty)) && <ProposalForm saving={write.busy} onDirty={() => setDirty(true)} initial={emptyConcept} busy={write.busy || write.blocked || !read?.data} submitLabel="Create Leader Plan" cancel={() => navigate(`/clubs/${clubId}`)} save={input => {
      if (!window.confirm('Create this Leader-initiated plan? Arrangements and publication are separate steps.')) return
      void write.run(async signal => {
        await leaderAccess(clubId, userId, signal)
        if (signal.aborted) throw { code: '42501' }
        return createLeaderPlan(clubId, input)
      }, result => navigate(planPath(clubId, result), { replace: true }), () => focus.refresh())
    }} />}
  </section>
}

function Arrangements({ userId, clubId, rawPlan }: { userId: string; clubId: string; rawPlan: string }) {
  const navigate = useNavigate(),location=useLocation()
  const historyOnly=location.pathname.endsWith('/history')
  const [applying,setApplying]=useState(false),[appliedVenue,setAppliedVenue]=useState<EventVenue|null>(null)
  const [step, setStep] = useState(0)
  const [validationError, setValidationError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [focusMessage,setFocusMessage]=useState('')
  const detailPanel = useRef<HTMLDivElement>(null)
  useEffect(() => { if (step === 0 && showErrors) { const alert=Array.from(detailPanel.current?.querySelectorAll<HTMLElement>('[role=alert]')??[]).find(node=>node.textContent===focusMessage); const control=alert?.closest('label')?.querySelector<HTMLElement>('input,select,textarea')??detailPanel.current?.querySelector<HTMLElement>('[aria-invalid=true]');control?.focus() } }, [step, showErrors,focusMessage])
  const focus = useClubRefresh()
  const initialized = useRef(false)
  const applyController=useRef<AbortController|null>(null)
  useEffect(()=>()=>applyController.current?.abort(),[])
  const preparePhotos = useRef<(() => Promise<string[] | undefined>) | null>(null)
  const write = usePlanWrite()
  const [revision, setRevision] = useState(0)
  const [historyPage, setHistoryPage] = useState(0)
  const [venuePage, setVenuePage] = useState(0)
  const [editor, setEditor] = useState<{ version: number; fields: ArrangementFields } | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const id = planId(rawPlan)
    const data = await getArrangements(id, signal)
    if (data.plan.club_id !== clubId || data.plan.id !== id || (data.draft && data.draft.plan_id !== id)) throw { code: 'EVENT_CONTRACT' }
    const [history, currentSubmission] = await Promise.all([
      getSubmissions(id, eventPage(historyPage), signal),
      data.draft?.submitted_revision_id ? getSubmission(data.draft.submitted_revision_id, signal) : Promise.resolve(null),
    ])
    if (history.some(item => item.plan_id !== id) || (currentSubmission && currentSubmission.plan_id !== id)) throw { code: 'EVENT_CONTRACT' }
    const reviewVenueNames=await getReviewVenueNames(id,history.filter(item=>item.review?.alternative_venue_id).map(item=>item.revision.id),signal)
    const reviewDisplay=await getReviewDisplay([...new Set([...history.map(h=>h.revision.id),...(currentSubmission?[currentSubmission.revision.id]:[])])],signal)
    return { ...data, history, currentSubmission, reviewVenueNames,reviewDisplay }
  }, [clubId, rawPlan, historyPage])
  const read = useEventRead(userId, load, focus.revision + revision)
  usePlanningDraftGuard(dirty && !!editor && !read?.error, write.busy)
  const venueLoad = useCallback((signal: AbortSignal) => getVenues(false, eventPage(venuePage), signal), [venuePage])
  const venues = useEventRead(userId, venueLoad, focus.revision + revision)
  // Discard retained private input after confirmed access/read failure.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error) {setEditor(null);setDirty(false);applyController.current?.abort();setApplying(false)} }, [read?.error])
  const refresh = () => setRevision(value => value + 1)
  async function fresh(id: PlanId, expectedVersion: number, signal: AbortSignal) {
    const current = await getArrangements(id, signal)
    if (signal.aborted) throw { code: '42501' }
    if (current.plan.club_id !== clubId || current.plan.id !== id) throw { code: 'EVENT_CONTRACT' }
    if (current.plan.version !== expectedVersion || current.plan.status !== 'arrangements' || current.event_id) throw { code: 'PT409' }
    return current
  }
  function failed(cause: unknown) { if (authorizationLost(cause)) setEditor(null); refresh() }
  const featureLoad = useCallback(async (signal: AbortSignal) => { try { return await rpc<boolean>('get_club_event_venue_request_features', {}, signal) === true } catch { return false } }, [])
  const features = useEventRead(userId, featureLoad)
  const data = read?.data
  useEffect(() => {
    if (data && !initialized.current) {
      initialized.current = true
      // Initialize once from the authorized server draft; subsequent refreshes must not overwrite unsaved input.
      // oxlint-disable-next-line react/set-state-in-effect
      if (data.plan.status === 'arrangements' && !data.event_id) {
        // Hydrate the initial step once from the authorized asynchronous read.
        // oxlint-disable-next-line react/set-state-in-effect
        if (data.currentSubmission?.is_current_submission && !data.currentSubmission.review) setStep(2)
        // oxlint-disable-next-line react/set-state-in-effect
        else setEditor({ version: data.plan.version, fields: arrangementFields(data) })
      }
    }
  }, [data])
  const planning = data?.plan.status === 'arrangements' && !data.event_id
  const venueName = (id: string | null) => venues?.data?.find(item => item.venue_id === id)?.name ?? 'University venue'
  const pending = data?.currentSubmission?.is_current_submission && !data.currentSubmission.review
  const disabled = applying || write.busy || write.blocked || !data || (!!editor && editor.version !== data.plan.version)
  const fields = editor?.fields ?? (data?.draft ? arrangementFields(data) : null)
  const displayFields = fields ? { ...fields, venueRequests: features?.data === true } : null
  const errors = displayFields ? Object.values(arrangementErrors(displayFields)).filter(Boolean) : []
  const saveDraft = () => {
    if (!editor || !data || disabled) return
    if (errors.length) { setValidationError('Check the highlighted Event Details before saving.'); setShowErrors(true); setStep(0); return }
    setValidationError('')
    const snapshot = editor
    void write.run(async signal => {
      const input = arrangementInput({ ...snapshot.fields, venueRequests: features?.data === true })
      await fresh(data.plan.id, snapshot.version, signal)
      const imageIds = await preparePhotos.current?.()
      if (signal.aborted) throw { code: '42501' }
      const version = await saveArrangements(data.plan.id, snapshot.version, { ...input, ...(imageIds ? { imageIds } : {}) })
      if (imageIds) { try { await cleanupEventImages(data.plan.id) } catch { /* Explicit cleanup remains available. */ } }
      return version
    }, () => { setEditor(null); setDirty(false); setStep(2); write.setNotice('Draft saved. You can reopen it from My Club Events → Drafts.'); refresh() }, failed)
  }
  const reopen = () => {
    if (!data) return
    setDirty(false); setEditor({ version: data.plan.version, fields: arrangementFields(data) }); setStep(0); write.setNotice('')
  }
  const feedbackSubmission=data?.currentSubmission?.review?data.currentSubmission:data?.history[0]?.review?data.history[0]:null
  const feedbackDetail=data?.reviewDisplay?.find(d=>d.revision.id===feedbackSubmission?.revision.id)
  const applySuggested=async()=>{
    const review=feedbackSubmission?.review;if(!data||!review||disabled||!planning)return
    if(applyController.current&&!applyController.current.signal.aborted)return
    const controller=new AbortController();applyController.current=controller
    setApplying(true);setValidationError('')
    try{
      await fresh(data.plan.id,data.plan.version,controller.signal)
      let selected:EventVenue|undefined
      if(review.alternative_venue_id){
        for(let offset=0;offset<=1000000;offset+=50){const rows=await getVenues(false,{limit:50,offset},controller.signal);selected=rows.find(v=>v.venue_id===review.alternative_venue_id&&v.enabled);if(selected||rows.length<50)break}
        if(!selected)throw {code:'SUGGESTED_VENUE_UNAVAILABLE'}
      }
      if(controller.signal.aborted)return
      const current=editor?.fields??arrangementFields(data)
      setEditor({version:data.plan.version,fields:{...current,
        ...(selected?{venue:selected.venue_id,requestedVenue:'',location:'',campusKind:'on_campus' as const}:{}),
        ...(review.alternative_starts_at&&review.alternative_ends_at?{startsLocal:malaysiaInput(review.alternative_starts_at),endsLocal:malaysiaInput(review.alternative_ends_at),originalStartsAt:review.alternative_starts_at,originalEndsAt:review.alternative_ends_at}:{})}})
      setDirty(true);if(selected)setAppliedVenue(selected);setStep(0);write.setNotice('Suggested changes applied locally. Review and save the draft when ready.')
    }catch(error){if(!controller.signal.aborted)setValidationError(error&&typeof error==='object'&&'code' in error&&error.code==='SUGGESTED_VENUE_UNAVAILABLE'?'The suggested venue is no longer selectable. No suggested changes were applied. Choose another venue or contact the university.':eventError(error))}
    finally{if(!controller.signal.aborted)setApplying(false);if(applyController.current===controller)applyController.current=null}
  }
  if(historyOnly)return <section className="event-student-page"><Link to={planPath(clubId,rawPlan)}>Back to Event Arrangements</Link><h2>Approval History</h2>{!read&&<p role="status">Loading review history…</p>}{read?.error&&<p role="alert">{read.error}</p>}{data&&<section className="event-approval-history review-history-timeline">
        {data.reviewVenueNames===null&&<p>Historical suggested venue names require the review venue-name database update. Saved suggestions remain unchanged.</p>}{!data.history.length && <p>No submissions yet.</p>}{data.history.slice(0, eventPageSize).map(item => <article className="clubs-card" key={item.revision.id}><h4>Revision {item.revision.revision_number} · {item.revision.title}</h4><p>Submitted {malaysiaDate(item.revision.submitted_at)} · {item.is_current_submission?'Current submission':'Historical submission'}</p><ReviewComparison revision={item.revision} review={item.review} originalVenue={data.reviewDisplay?.find(d=>d.revision.id===item.revision.id)?.original_venue_name||item.revision.requested_venue||venueName(item.revision.venue_id)} suggestedVenue={data.reviewVenueNames?.find(n=>n.revision_id===item.revision.id)?.venue_name} reviewer={data.reviewDisplay?.find(d=>d.revision.id===item.revision.id)?.reviewer_name}/></article>)}<CompactPages label="Event page navigation" page={historyPage} more={data.history.length > eventPageSize} busy={write.busy} change={setHistoryPage} />
      </section>}</section>
  return <section className="event-student-page event-planning-page event-management-workspace"><h2>Event Arrangements</h2>
    <div className="planning-toolbar"><Link to={dashboardPath(clubId)}>My Club Events</Link><IconButton label="Refresh Arrangements" disabled={write.busy} onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>
    {write.notice && <p role="status">{write.notice}</p>}{write.error && <p role="alert">{write.error} No automatic retry was made.</p>}
    {validationError && data && <p role="alert">{validationError}</p>}
    {!read && <p role="status">Loading private arrangements…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {data && <>
      <p>{data.plan.origin === 'officer' ? `Accepted Officer proposal — ${data.plan.proposer_name_snapshot || 'Name unavailable'}` : 'Leader-initiated plan'}</p>
      {data.event_id ? <p role="status">This Event is published. <Link to={`/clubs/${clubId}/events/${data.event_id}`}>Open published Event</Link></p> : <span className="clubs-status event-draft-state">{pending ? 'Awaiting University Approval' : editor ? 'Editing draft' : 'Saved draft'}</span>}
      {feedbackSubmission?.review && planning && <section className="university-feedback" aria-label="University Review Feedback"><h3>University Review Feedback</h3><ReviewComparison revision={feedbackSubmission.revision} review={feedbackSubmission.review} originalVenue={feedbackDetail?.original_venue_name||feedbackSubmission.revision.requested_venue||venueName(feedbackSubmission.revision.venue_id)} suggestedVenue={data.reviewVenueNames?.find(n=>n.revision_id===feedbackSubmission.revision.id)?.venue_name} reviewer={feedbackDetail?.reviewer_name}/>{(feedbackSubmission.review.alternative_venue_id||feedbackSubmission.review.alternative_starts_at)&&<button disabled={disabled} onClick={()=>void applySuggested()}>Apply Suggested Changes</button>}</section>}
      {pending && <p role="status">The submitted arrangements remain unchanged until reviewed. Editing and saving replaces the pending submission.</p>}
      {write.blocked && <p>Review the refreshed plan and Approval History before retrying. {editor && 'Discard the stale local draft before editing again.'} <button disabled={write.busy} onClick={() => { if (dirty && !discardPlanningDraft()) return; setEditor(null); setDirty(false); write.acknowledge() }}>Use refreshed state</button></p>}
      {!planning && !data.event_id && <p>This plan is not at the arrangements stage.</p>}
      {planning && <nav className="event-editor-steps" aria-label="Event editor steps">{['Event Details', 'Event Photos', 'Review & Submit'].map((label, index) => <button key={label} type="button" disabled={write.busy} aria-current={step === index ? 'step' : undefined} onClick={() => setStep(index)}>{index + 1}. {label}</button>)}</nav>}
      {planning && editor && <>
        <p className="event-draft-state">Unsaved changes — Save Draft to keep details and photos.</p>
        {editor.version !== data.plan.version && <p role="alert">This draft is based on an older version. Discard and reopen it before saving.</p>}
        <div ref={detailPanel} hidden={step !== 0}>
          <ArrangementForm planning showErrors={showErrors} fields={{ ...editor.fields, venueRequests: features?.data === true }} change={fields => { setDirty(true); setEditor({ ...editor, fields }); setValidationError('') }} venues={[...(appliedVenue?[appliedVenue]:[]),...(venues?.data?.slice(0,eventPageSize).filter(v=>v.venue_id!==appliedVenue?.venue_id)??[])]} busy={disabled} cancel={() => { if (dirty && !discardPlanningDraft()) return; setEditor(null); setDirty(false); setValidationError(''); setStep(2) }} submitLabel="Continue to Photos" save={() => setStep(1)}  />
          {editor.fields.campusKind === 'on_campus' && <details className="event-optional-lookup"><summary>University venue lookup</summary><p>This directory does not confirm external availability or create a booking.</p>{!venues && <p role="status">Loading venues…</p>}{venues?.error && <p role="alert">{venues.error}</p>}{venues?.data?.length === 0 && <p>No enabled venues on this page.</p>}{venues?.data?.slice(0, eventPageSize).map(venue => <p key={venue.venue_id}>{venue.name}{venue.capacity !== null && ` · Capacity ${venue.capacity}`}</p>)}<CompactPages label="Event page navigation" page={venuePage} more={(venues?.data?.length ?? 0) > eventPageSize} busy={write.busy || !venues} change={setVenuePage} /></details>}
        </div>
      </>}
      {planning && !editor && step !== 2 && <><p>Open the saved draft to edit details or photos. <button disabled={disabled} onClick={reopen}>Reopen Draft</button></p>{step === 1 && <EventPhotos planId={rawPlan} />}</>}
    </>}
    {/* Keep the photo child mounted across steps and temporary read revalidation.
        Confirmed access loss, cancellation and account/plan changes unmount it. */}
    {editor && !read?.error && (!data || planning) && <div hidden={!data || !planning || step !== 1}>
      <EventPhotoEditor onDirty={() => setDirty(true)} planId={rawPlan} prepare={preparePhotos} disabled={disabled} revalidating={!data} />
      <div className="clubs-actions"><button disabled={write.busy} onClick={() => setStep(0)}>Back to Details</button><button className="auth-button" disabled={write.busy} onClick={() => setStep(2)}>Continue to Review</button></div>
    </div>}
    {data && <>
      {planning && step === 2 && <section className="clubs-card event-arrangement-review" aria-label="Review Event arrangements"><h3>Review &amp; Submit</h3>
        {displayFields ? <>
          <p>{editor && (dirty || !data.draft) ? 'Preview of unsaved arrangements. Save Draft before submitting or publishing.' : 'Saved arrangements'}</p>
          <h4>{displayFields.title || 'Event title not set'}</h4><p className="proposal-body">{displayFields.description}</p>
          <dl className="planning-summary">
            <div><dt>Schedule · Malaysia</dt><dd>{malaysiaTimestamp(displayFields.startsLocal) ? malaysiaDate(malaysiaTimestamp(displayFields.startsLocal)!) : 'Start time not set'} – {malaysiaTimestamp(displayFields.endsLocal) ? malaysiaDate(malaysiaTimestamp(displayFields.endsLocal)!) : 'End time not set'}</dd></div>
            <div><dt>Location</dt><dd>{displayFields.campusKind === 'on_campus' ? `University venue: ${displayFields.requestedVenue || venueName(displayFields.venue)}` : `Off-campus: ${displayFields.location || 'Location not set'}`}</dd></div>
            <div><dt>Audience &amp; registration</dt><dd>{displayFields.audience === 'club' ? 'Club members' : displayFields.audience === 'officers' ? 'Officers and Club Leader' : 'Verified Taylor’s students'} · {displayFields.registrationMode === 'open' ? 'Open registration' : 'Invitation-only'}</dd></div>
            <div><dt>Expected attendance</dt><dd>{displayFields.attendance || 'Not set'}</dd></div>
            <div><dt>Maximum capacity</dt><dd>{displayFields.capacity || 'Not set'}</dd></div>
            <div><dt>Informational fee</dt><dd>RM {Number.isFinite(displayFields.feeMyr) ? displayFields.feeMyr.toFixed(2) : 'Not set'}</dd></div>
          </dl>
          <details className="event-context-help"><summary>Payment arrangements</summary><p>Payments and refunds are arranged externally. CampusLink does not process payments or verify payment proof.</p></details>
          <div className="planning-validation">{!!errors.length && <><ul aria-label="Missing Event details">{errors.map(error => <li key={error}><button type="button" onClick={()=>{setFocusMessage(error);setShowErrors(true);setStep(0)}}>{error}</button></li>)}</ul><button type="button" onClick={() => { setShowErrors(true); setStep(0) }}>Complete Event Details</button></>}</div>
          {editor && (dirty || !data.draft) ? <div className="clubs-actions"><button disabled={write.busy} onClick={() => setStep(0)}>Back to Details</button><button className="auth-button" disabled={disabled || !!errors.length} onClick={saveDraft}>Save Draft</button><button disabled={write.busy} onClick={() => setStep(1)}>Review Photos</button></div> : <>
            <div className="clubs-actions">{editor && <button disabled={disabled || !!errors.length} onClick={saveDraft}>Save Draft</button>}<button disabled={disabled} onClick={reopen}>Reopen Draft</button><Link to={dashboardPath(clubId)}>My Club Events → Drafts</Link></div>
            {data.draft?.campus_kind === 'on_campus' ? <><p>The saved arrangements require university approval and external venue availability verification before publication.</p><button className="auth-button" disabled={disabled || !!pending} onClick={() => {
              if (!window.confirm('Submit these saved arrangements for university approval? This does not publish the Event.')) return
              void write.run(async signal => { await fresh(data.plan.id, data.plan.version, signal); return submitArrangements(data.plan.id, data.plan.version) }, () => navigate(dashboardPath(clubId, 'pending_approval'), { state: { eventFeedback: 'submitted' } }), failed)
            }}>Submit for University Approval</button></> : <><p>The current Club Leader can publish these saved off-campus arrangements directly.</p><button className="auth-button" disabled={disabled} onClick={() => {
              if (!window.confirm('Publish this off-campus Event using the saved arrangements? Eligible students may then discover it.')) return
              void write.run(async signal => { await fresh(data.plan.id, data.plan.version, signal); return publishOffCampus(data.plan.id, data.plan.version) }, () => navigate(dashboardPath(clubId, 'published'), { state: { eventFeedback: 'published' } }), failed)
            }}>Publish Event</button></>}
          </>}
        </> : <p>No saved arrangements yet. <button onClick={reopen}>Start Event Details</button></p>}
      </section>}
      <Link className="clubs-secondary" to={`${planPath(clubId,rawPlan)}/history`}>Approval History</Link>
    </>}
  </section>
}
