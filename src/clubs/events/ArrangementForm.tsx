import { useId, useState } from 'react'
import { arrangementErrors, type ArrangementFields } from './arrangementPresentation'
import type { EventVenue } from './eventTypes'

export default function ArrangementForm({ fields, change, venues, busy, save, cancel, publishedRevision = false, submitLabel, saveDraft, planning = false, showErrors = false }: {
  fields: ArrangementFields; change: (fields: ArrangementFields) => void; venues: EventVenue[]
  busy: boolean; save: () => void; cancel: () => void; publishedRevision?: boolean; submitLabel?: string; saveDraft?: () => void; planning?: boolean; showErrors?: boolean
}) {
  const [venueSearch, setVenueSearch] = useState('')
  const [attempted, setAttempted] = useState(false)
  const errors = arrangementErrors(fields)
  const reveal = attempted || showErrors
  const errorId = useId()
  const errorProps = (key: keyof typeof errors) => ({ 'aria-invalid': reveal && !!errors[key], 'aria-describedby': reveal && errors[key] ? errorId + key : undefined })
  const note = (key: keyof typeof errors) => reveal && errors[key] ? <small className="auth-error" id={errorId + key} role="alert">{errors[key]}</small> : null
  const update = <K extends keyof ArrangementFields>(key: K, value: ArrangementFields[K]) => change({ ...fields, [key]: value })
  const information = (<fieldset className="arrangement-group"><legend>Event information</legend>
      <label>Title<input {...errorProps('title')} required maxLength={160} value={fields.title} onChange={e => update('title', e.target.value)} />{note('title')}</label>
      <label>Description<textarea {...errorProps('description')} required rows={planning ? 4 : 6} maxLength={10000} value={fields.description} onChange={e => update('description', e.target.value)} />{note('description')}</label>
      </fieldset>)
  const audience = (<fieldset className="arrangement-group"><legend>Audience and admission</legend>
      <label>Event audience<select value={fields.audience} onChange={e => update('audience', e.target.value as ArrangementFields['audience'])}><option value="public">Public — verified Taylor’s students</option><option value="club">Club members</option><option value="officers">Officers and Club Leader</option></select></label>
      <label>Registration mode<select value={fields.registrationMode} onChange={e => update('registrationMode', e.target.value as ArrangementFields['registrationMode'])}><option value="open">Open registration</option><option value="invitation_only">Invitation-only</option></select></label>
      </fieldset>)
  const venue = (<fieldset className="arrangement-group"><legend>Venue and location</legend>
      <label>Campus classification<select value={fields.campusKind} onChange={e => update('campusKind', e.target.value as ArrangementFields['campusKind'])}><option value="on_campus">On-campus</option><option value="off_campus">Off-campus</option></select></label>
      {fields.campusKind === 'on_campus' && fields.venueRequests ? <>{!!venues.length && <label>Registered university venue<select value={fields.venue} disabled={busy} onChange={e=>change({...fields,venue:e.target.value,requestedVenue:''})}><option value="">Request a venue by name</option>{fields.venue && !venues.some(v=>v.venue_id===fields.venue) && <option value={fields.venue}>Saved registered venue</option>}{venues.map(v=><option key={v.venue_id} value={v.venue_id}>{v.name}{v.capacity!==null?` · Capacity ${v.capacity}`:''}</option>)}</select></label>}<label>Requested University Venue<input {...errorProps('location')} required={!fields.venue} maxLength={300} placeholder="For example, LT21" value={fields.requestedVenue || ''} onChange={e => change({ ...fields, requestedVenue: e.target.value, venue: '' })} />{note('location')}</label><p>{fields.venue?<>Selected registered venue: <strong>{venues.find(v=>v.venue_id===fields.venue)?.name||'Saved registered venue'}</strong>. Typing a different request replaces this selection.</>:'The university will resolve this request to a registered venue. Approval is required.'}</p></> : fields.campusKind === 'on_campus' ? <><label>Search university venues on this directory page<input type="search" value={venueSearch} onChange={e => setVenueSearch(e.target.value)} placeholder="Type a registered venue name" /></label>{!venues.length && <p>No university venues are loaded. Contact a university administrator to register a venue, or check the next directory page. A venue request service is not available here.</p>}{venues.length > 0 && !venues.some(v => v.name.toLocaleLowerCase().includes(venueSearch.toLocaleLowerCase())) && <p>No venues match on this page. Clear the search or browse another directory page.</p>}<label>University venue<select {...errorProps('location')} required value={fields.venue} onChange={e => update('venue', e.target.value)}><option value="">Select a venue</option>{fields.venue && !venues.some(v => v.venue_id === fields.venue) && <option value={fields.venue} disabled>Saved venue — load more venues or choose another</option>}{venues.filter(v => v.venue_id === fields.venue || v.name.toLocaleLowerCase().includes(venueSearch.toLocaleLowerCase())).map(v => <option key={v.venue_id} value={v.venue_id}>{v.name}{v.capacity === null ? '' : ` (capacity ${v.capacity})`}</option>)}</select>{note('location')}</label></>
        : <label>Off-campus location<input {...errorProps('location')} required maxLength={1000} value={fields.location} onChange={e => update('location', e.target.value)} />{note('location')}</label>}
      <p>Venue records and CampusLink bookings do not prove external university availability. Administrators must verify it separately.</p>
      </fieldset>)
  const schedule = (<fieldset className="arrangement-group"><legend>Schedule · Malaysia time</legend>
      <label>Start date and time (Malaysia)<input {...errorProps('schedule')} required type="datetime-local" step="60" value={fields.startsLocal.slice(0, 16)} onChange={e => update('startsLocal', e.target.value)} />{note('schedule')}</label>
      <label>End date and time (Malaysia)<input {...errorProps('schedule')} required type="datetime-local" step="60" value={fields.endsLocal.slice(0, 16)} onChange={e => update('endsLocal', e.target.value)} /></label>
      </fieldset>)
  const attendance = (<fieldset className="arrangement-group"><legend>Attendance and capacity</legend>
      <label>Expected attendance<input {...errorProps('attendance')} required type="number" min="1" max="2147483647" step="1" value={fields.attendance} onChange={e => update('attendance', e.target.value)} />{note('attendance')}</label>
      <p className="planning-helper">Expected attendance is the planning estimate. Maximum capacity is the participant limit.</p>
      <label>Maximum participant capacity<input {...errorProps('capacity')} required type="number" min="1" max="2147483647" step="1" value={fields.capacity} onChange={e => update('capacity', e.target.value)} />{note('capacity')}</label>
      </fieldset>)
  const fee = (<fieldset className="arrangement-group"><legend>Informational fee</legend>
      <label>Informational MYR fee<input {...errorProps('fee')} required type="number" min="0" max="99999999.99" step="0.01" value={Number.isNaN(fields.feeMyr) ? '' : fields.feeMyr} onChange={e => update('feeMyr', e.target.value === '' ? NaN : Number(e.target.value))} />{note('fee')}</label>
      <p>Payment arrangements are external. CampusLink does not process payments, verify payment proof or issue refunds.</p>
      </fieldset>)
  return <form className="auth-form arrangement-form" onInvalidCapture={() => setAttempted(true)} onSubmit={event => {
    event.preventDefault(); setAttempted(true)
    if (!Object.values(errors).some(Boolean)) save()
  }}>
    {!planning && <h3>{publishedRevision ? 'Propose revised published arrangements' : 'Edit arrangements draft'}</h3>}
    {!planning && <p>All date/time fields use Asia/Kuala_Lumpur (UTC+08:00). {publishedRevision ? 'Supabase decides whether a revision activates directly or waits for administrator approval. No Announcement is created.' : 'Saving does not publish an Event or create an Announcement.'}</p>}
    {planning && <p className="planning-helper">Malaysia time (UTC+08:00). Saving a draft does not publish the Event.</p>}
    <fieldset className="proposal-fields" disabled={busy}>
      {information}
      {planning ? <><div className="planning-date-location">{venue}{schedule}</div>{audience}</> : <>{audience}{venue}{schedule}</>}
      {attendance}{fee}





      <div className="clubs-actions"><button className="auth-button">{submitLabel || (publishedRevision ? 'Submit Published Revision' : 'Save Draft')}</button>{saveDraft && <button className="clubs-secondary" type="button" onClick={() => { setAttempted(true); if (!Object.values(errors).some(Boolean)) saveDraft() }}>Save Draft</button>}<button className="clubs-secondary" type="button" onClick={cancel}>Cancel</button></div>
    </fieldset>
  </form>
}
