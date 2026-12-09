import {useConfirmation} from '../../ui/useConfirmation'
import {useEffect,useId,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import type {EventVenue,ReviewDecision} from './eventTypes'
import {malaysiaTimestamp} from './arrangementPresentation'
import {getVenueBuffers} from './venueBuffersApi'
import {withinVenueHours} from './venueOperatingHours'
import {malaysiaDate} from './studentEventPresentation'
import {reviewApprovalError} from './reviewApprovalErrors'

export type AdminReviewInput={resolvedVenueId?:EventVenue['venue_id']|null;decision:ReviewDecision;reason:string;availabilityConfirmed:boolean;availabilityReference:string|null;authorizeFrozenReschedule:boolean;alternativeVenueId:EventVenue['venue_id']|null;alternativeStartsAt:string|null;alternativeEndsAt:string|null}
type Field='reason'|'venue'|'verification'|'reference'|'frozen'|'schedule'
type Props={eventTitle?:string;expectedVersion?:number;occupancy?:{start:string;end:string;venue:string|null};suggestionRevision?:string;alternative?:{venue:EventVenue['venue_id'];start:string;end:string;name:string}|null;registeredVenue?:string;resolveVenue?:boolean;initial:boolean;external:boolean;frozen:boolean;preserveFreezeDeadline?:boolean;venues:EventVenue[];busy:boolean;blocked?:boolean;save:(input:AdminReviewInput)=>void|Promise<void>}
export default function AdminEventReviewForm({initial,external,frozen,preserveFreezeDeadline=false,venues,busy,blocked=false,save,resolveVenue=false,registeredVenue,suggestionRevision,alternative,occupancy,eventTitle,expectedVersion}:Props){
 const confirmation=useConfirmation()
 const [resolvedVenue,setResolvedVenue]=useState(''),[selectedVenue,setSelectedVenue]=useState<EventVenue|null>(null)
 const [decision,setDecision]=useState<ReviewDecision>(alternative?'changes_requested':'approved'),[reason,setReason]=useState('')
 const [verified,setVerified]=useState(false),[reference,setReference]=useState(''),[authorized,setAuthorized]=useState(false)
 const [venue,setVenue]=useState(''),[starts,setStarts]=useState(''),[ends,setEnds]=useState('')
 const [errors,setErrors]=useState<Partial<Record<Field,string>>>({}),[error,setError]=useState(''),[checking,setChecking]=useState(false)
 const validation=useRef(false),controller=useRef<AbortController|null>(null),form=useRef<HTMLFormElement|null>(null),id=useId()
 useEffect(()=>()=>controller.current?.abort(),[])
 const approval=decision==='approved',alternatives=initial&&decision==='changes_requested'
 const attrs=(field:Field)=>({name:`review-${field}`,'aria-invalid':!!errors[field],'aria-describedby':errors[field]?`${id}-${field}`:undefined})
 const note=(field:Field)=>errors[field]?<small className="auth-error review-field-error" role="alert" id={`${id}-${field}`}>{errors[field]}</small>:null
 const clear=(field:Field)=>{setErrors(previous=>({...previous,[field]:undefined}));setError('')}
 const venueOptions=selectedVenue?[selectedVenue,...venues.filter(v=>v.venue_id!==selectedVenue.venue_id)]:venues
 return <><form ref={form} noValidate className="auth-form admin-review-form" aria-label="Administrator Decision" onSubmit={async e=>{
  e.preventDefault();if(busy||blocked||validation.current)return
  setError('');const next:Partial<Record<Field,string>>={}
  if(!reason.trim()||reason.trim().length>2000)next.reason='Enter a review reason of 1–2,000 characters.'
  if(approval&&resolveVenue&&!resolvedVenue)next.venue='Select a registered venue to resolve this request.'
  if(approval&&external&&!verified)next.verification='Confirm external university availability before approval.'
  if(approval&&external&&(!reference.trim()||reference.trim().length>1000))next.reference='Enter the genuine university confirmation reference (1–1,000 characters).'
  if(approval&&frozen&&!authorized)next.frozen='Explicit frozen rescheduling authorization is required.'
  const start=alternative?.start??(starts?malaysiaTimestamp(starts):null),end=alternative?.end??(ends?malaysiaTimestamp(ends):null)
  if(alternatives&&!alternative&&(starts||ends)&&(!start||!end||Date.parse(end)<=Date.parse(start)))next.schedule='Provide a complete start and later end time in Malaysia time.'
  if(alternatives&&start&&end&&!withinVenueHours(start,end,0,0))next.schedule='Alternative university schedules must fit 08:00–midnight Malaysia time.'
  setErrors(next)
  if(Object.keys(next).length){form.current?.querySelector<HTMLElement>(`[name="review-${Object.keys(next)[0]}"]`)?.focus();return}
  validation.current=true;const request=new AbortController();controller.current=request
  try{
   if(approval&&external&&occupancy){
    const candidate=resolveVenue?resolvedVenue:occupancy.venue
    if(!candidate){setErrors({venue:'Choose a registered venue before approval.'});return}
    setChecking(true)
    const buffers=await getVenueBuffers(candidate,request.signal)
    if(request.signal.aborted)return
    if(!buffers){setError('Current scheduling buffers could not be verified. The scheduling RPC is unavailable; refresh before approving.');return}
    if(!withinVenueHours(occupancy.start,occupancy.end,buffers.preparation_minutes,buffers.cleanup_minutes)){setErrors({venue:'Venue occupancy, including preparation and cleanup, must fit 08:00–midnight Malaysia time.'});return}
   }
   if(request.signal.aborted)return
   const input:AdminReviewInput={...(resolveVenue?{resolvedVenueId:resolvedVenue?resolvedVenue as EventVenue['venue_id']:null}:{}),decision,reason:reason.trim(),availabilityConfirmed:approval&&external&&verified,availabilityReference:approval&&external?reference.trim():null,authorizeFrozenReschedule:approval&&frozen&&authorized,
    alternativeVenueId:alternatives?alternative?.venue??(venue?venue as EventVenue['venue_id']:null):null,alternativeStartsAt:alternatives?start:null,alternativeEndsAt:alternatives?end:null}
   setChecking(false)
   await confirmation.confirm({title:approval?'Confirm Event Approval':decision==='changes_requested'?'Confirm Change Request':'Confirm Rejection',confirmLabel:approval?'Confirm Approval':decision==='changes_requested'?'Send Change Request':'Confirm Rejection',destructive:decision==='rejected',description:<><strong>{eventTitle || 'Submitted Event revision'}</strong>{expectedVersion!==undefined&&<p>Review version {expectedVersion}</p>}<p>{approval ? initial?'Approval publishes this exact submitted revision and reserves its approved venue.':'Approval activates this exact revision and atomically replaces the effective arrangements and booking.':decision==='changes_requested'?'Send the entered feedback and suggestions for correction. This does not approve or reserve them.':'Reject this submitted revision with the reason entered.'}</p><p className="proposal-body">{input.reason}</p></>},async()=>{if(!request.signal.aborted)await save(input)})
  }catch(cause){if(!request.signal.aborted)setError(reviewApprovalError(cause))}
  finally{validation.current=false;if(!request.signal.aborted)setChecking(false)}
 }}>
  <fieldset className="review-decision-section" disabled={busy||checking||blocked}><legend>Administrator Decision</legend>
   <div className="admin-decision-options">{([['approved','Approve'],['changes_requested','Request Changes'],['rejected','Reject']] as const).map(([value,label])=><label key={value} data-selected={decision===value}><input type="radio" name="reviewDecision" value={value} checked={decision===value} onChange={()=>{setDecision(value);setVerified(false);setReference('');setAuthorized(false);setErrors({});setError('')}}/><span>{label}</span></label>)}</div>
  </fieldset>
  <fieldset className="review-requirements-section" disabled={busy||checking||blocked}><legend>{approval?'Approval Requirements':decision==='changes_requested'?'Change Request Requirements':'Rejection Requirements'}</legend>
   <p className="review-required-note">* Required</p>
   {approval&&resolveVenue&&<label>Resolve to registered university venue *<select required {...attrs('venue')} value={resolvedVenue} onChange={e=>{setResolvedVenue(e.target.value);setSelectedVenue(venueOptions.find(v=>v.venue_id===e.target.value)??null);setVerified(false);setReference('');clear('venue')}}><option value="">Select a registered venue</option>{venueOptions.map(v=><option key={v.venue_id} value={v.venue_id}>{v.name}{v.capacity!==null?` · capacity ${v.capacity}`:''}</option>)}</select>{note('venue')}{!venues.length&&!selectedVenue&&<small>No registered venues loaded. <Link to="/clubs/admin/event-venues">View University Venues</Link></small>}</label>}
   {approval&&!resolveVenue&&external&&<div className="admin-review-selected-venue"><span>Registered university venue</span><strong>{registeredVenue||'Name unavailable'}</strong>{note('venue')}</div>}
   <label>Review reason *<textarea required {...attrs('reason')} maxLength={2000} value={reason} onChange={e=>{setReason(e.target.value);clear('reason')}}/>{note('reason')}<small>{approval?'Record the basis for approval.':'Explain the requested correction or rejection.'}</small></label>
   {approval&&external&&<section className="admin-verification" aria-label="External University Availability"><label className="admin-check"><input type="checkbox" required {...attrs('verification')} checked={verified} onChange={e=>{setVerified(e.target.checked);clear('verification')}}/><span>I have checked external university venue availability. *<small>Including classes, examinations and other university bookings.</small></span></label>{note('verification')}<label>External availability reference *<input required {...attrs('reference')} maxLength={1000} placeholder="Actual facilities confirmation or booking reference" value={reference} onChange={e=>{setReference(e.target.value);clear('reference')}}/>{note('reference')}</label><small>An empty CampusLink calendar is not external university confirmation.</small></section>}
   {approval&&!external&&<p className="review-context-note">Off-campus destination: university venue verification is not required.</p>}
   {approval&&frozen&&<div><label className="admin-check"><input type="checkbox" required {...attrs('frozen')} checked={authorized} onChange={e=>{setAuthorized(e.target.checked);clear('frozen')}}/><span>{preserveFreezeDeadline ? 'I authorize these replacement arrangements. The original freeze deadline will stay in effect. *' : 'I explicitly authorize this version-bound frozen Event rescheduling and its deadline change. *'}</span></label>{note('frozen')}</div>}
   {alternatives&&suggestionRevision&&<section className="admin-review-alternatives">{alternative&&<div className="review-chosen-alternative"><strong>Suggested: {alternative.name}</strong><p>{malaysiaDate(alternative.start)} – {malaysiaDate(alternative.end)}</p></div>}<Link className="clubs-secondary" to={`/clubs/admin/events/reviews/${suggestionRevision}/alternative`}>{alternative?'Change Alternative':'Suggest Alternative'}</Link><small>Suggestion only · not approved or reserved.</small></section>}
   {alternatives&&!alternative&&<details className="admin-review-alternatives"><summary>Manual suggestion (optional)</summary><div className="review-manual-fields"><label>Suggested alternative venue (optional)<select value={venue} onChange={e=>setVenue(e.target.value)}><option value="">No alternative venue</option>{venues.map(v=><option key={v.venue_id} value={v.venue_id}>{v.name}</option>)}</select></label><label>Alternative start (Malaysia, optional)<input {...attrs('schedule')} type="datetime-local" step="60" value={starts} onChange={e=>{setStarts(e.target.value);clear('schedule')}}/>{note('schedule')}</label><label>Alternative end (Malaysia, optional)<input {...attrs('schedule')} type="datetime-local" step="60" value={ends} onChange={e=>{setEnds(e.target.value);clear('schedule')}}/></label></div></details>}
  </fieldset>
  {error&&<p role="alert" className="auth-error">{error}</p>}
  {(checking||busy)&&<p role="status">{checking?'Checking current venue requirements…':'Submitting decision…'}</p>}
  <div className="review-submit-row"><button type="submit" className="auth-button" disabled={busy||checking||blocked}>{checking?'Checking requirements…':busy?'Submitting…':blocked?'Refresh required':approval?'Confirm Approval':decision==='changes_requested'?'Send Change Request':'Confirm Rejection'}</button></div>
 </form>{confirmation.dialog}</>
}
