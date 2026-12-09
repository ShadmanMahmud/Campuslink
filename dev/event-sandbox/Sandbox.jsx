import { useState } from 'react'
import { useConfirmation } from '../../src/ui/useConfirmation'
import { malaysiaDate } from '../../src/clubs/events/studentEventPresentation'
import '../../src/index.css'
import '../../src/ui/tokens.css'
import '../../src/clubs/events/event-management.css'
import './sandbox.css'
import { apply, fixture, makeNotice, minute, people, roles, scenarios, search, start, view } from './model.mjs'

const times = [
  ['One day before', -1440], ['3:00 PM', -60], ['3:29:59 PM', -30-1/60], ['3:30:00 PM', -30],
  ['3:50 PM', -10], ['4:00 PM', 0], ['4:30 PM', 30], ['6:59:59 PM', 180-1/60], ['7:00 PM', 180], ['After completion', 181],
]
const clock = value => new Date(value + 8*60*minute).toISOString().slice(0,19)
const timeLabel = value => new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Kuala_Lumpur'}).format(value)

export default function Sandbox() {
  const [event, setEvent] = useState(() => fixture())
  const [role, setRole] = useState(roles[0])
  const [page, setPage] = useState('My Club Events')
  const [tab, setTab] = useState('Overview')
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [initialRegistration, setInitialRegistration] = useState(true)
  const [initialAttendance, setInitialAttendance] = useState(false)
  const [reason, setReason] = useState('')
  const [expiry, setExpiry] = useState('12h')
  const [customExpiry, setCustomExpiry] = useState('')
  const [verified, setVerified] = useState(false)
  const confirm = useConfirmation()
  const v = view(event,role)
  const actor = role === roles[6] ? people[0] : people[2]
  const registration = event.participants.find(row => row.id === actor.id)
  const invitation = event.invitations.find(row => row.id === actor.id && event.now < row.expires)
  const organizer = v.organizer
  const isStudentView = role===roles[5] || role===roles[6]
  const receipts = isStudentView ? event.notices.filter(row=>row.recipients.includes(actor.id)) : []
  const historicRegistration = event.registrationHistory.findLast(row=>row.id===actor.id)
  function run(action, input) {
    try { setEvent(apply(event,role,action,input)); setError(''); return true }
    catch (failure) { setError(failure.message); return false }
  }
  function changeTime(now) {
    if (!Number.isFinite(now) || now < event.now) { setError('Choose a later time, or reset the scenario to return to an earlier time.'); return }
    setError('')
    const next = {...event,now}
    if (v.status !== 'Cancelled' && view(next,role).status === 'Cancelled') {
      next.cancelled = event.deadline; next.invitations = []; next.registration = false; next.attendance = false
      next.notices = [makeNotice(event,'Event cancelled at the freeze deadline',event.deadline), ...event.notices]
      next.history = [{label:'Event cancelled at the freeze deadline',role:'System',at:event.deadline}, ...event.history]
    } else if (v.status !== 'Completed' && view(next,role).status === 'Completed') {
      next.invitations = []; next.registration = false; next.attendance = false
      next.notices = [makeNotice(event,'Scheduled Event period ended',event.ends), ...event.notices]
      next.history = [{label:'Scheduled Event period ended',role:'System',at:event.ends}, ...event.history]
    }
    setEvent(next)
  }
  function reset(scenario) {
    setEvent(fixture(scenario)); setStarting(false); setInitialRegistration(true); setInitialAttendance(false); setError(''); setReason(''); setVerified(false)
  }
  function ask(title, description, action, input, destructive = false) {
    void confirm.confirm({title,description,confirmLabel:title,destructive},async () => {
      if (run(action,input)) {setStarting(false);setReason('');setVerified(false)}
    })
  }
  return <main className="sandbox">
    <header><h1>Development Sandbox — Simulated Data</h1><p>Fictional Lantern Society · Event operations preview</p></header>
    <section className="sandbox-card">
      <div className="sandbox-grid">
        <label>Scenario<select value={event.scenario} onChange={e=>reset(e.target.value)}>{scenarios.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Acting as<select value={role} onChange={e=>{setRole(e.target.value);setError('');setReason('');setStarting(false);setVerified(false);setPage(e.target.value===roles[7]?'Admin Controls':e.target.value.includes('Student')||e.target.value===roles[6]?'Event Details':'Event Management');setTab(e.target.value.includes('Officer')?'Participation':'Overview')}}>{roles.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Approved preparation time<select disabled={event.started!==null || !v.live} value={event.preparation} onChange={e=>setEvent({...event,preparation:Number(e.target.value)})}><option value="30">30 minutes</option><option value="15">15 minutes</option><option value="0">At scheduled start</option></select></label>
        <label>Simulated Malaysia time<input type="datetime-local" step="1" value={clock(event.now)} onChange={e=>changeTime(Date.parse(e.target.value+'+08:00'))}/></label>
      </div>
      <p><strong>{timeLabel(event.now)}</strong> MYT</p>
      <div className="sandbox-actions">{times.map(([label,offset])=><button key={label} disabled={start+offset*minute<event.now} onClick={()=>changeTime(start+offset*minute)}>{label}</button>)}</div>
      <div className="sandbox-actions"><button onClick={()=>changeTime(event.now+minute)}>+1 minute</button><button onClick={()=>changeTime(event.now+30*minute)}>+30 minutes</button><button onClick={()=>reset(event.scenario)}>Reset scenario</button></div>
    </section>
    <nav className="event-management-tabs" aria-label="Sandbox navigation">
      {[...(v.leader?['My Club Events']:[]),...(organizer?['Event Management']:[]),...(v.admin?['Admin Controls']:[]),'Discovery','Event Details','Event Updates'].map(item=>
        <button key={item} aria-current={page===item?'page':undefined} onClick={()=>{setPage(item);setError('')}}>{item}</button>)}
    </nav>
    {error && <p role="alert">{error}</p>}
    <section className="sandbox-card">
      <h2>{page}</h2>
      {page==='Discovery' && (!v.live ? <p>No discoverable Events in this scenario.</p> : <button onClick={()=>setPage('Event Details')}>Lantern Workshop · {v.status}</button>)}
      {page==='My Club Events' && <p>{!v.live && v.status!=='Frozen'?'History': (event.reclaimed || (event.frozen!==null && event.venue==='Studio B'))?'Needs Attention':'Published'} · Lantern Workshop <button onClick={()=>setPage('Event Management')}>Manage Event</button></p>}
      {page==='Event Details' && <>
        {(v.status==='Frozen' || v.status==='Cancelled') && !organizer && !v.admin && !registration && !invitation ? <p>Event details are unavailable to this account.</p> : <>
          <h3>Lantern Workshop</h3><p>{v.status} · {malaysiaDate(event.starts)}–{malaysiaDate(event.ends)}</p>
          <p>{event.reclaimed?'Venue reclaimed · replacement required':event.venue} · {event.fee?'Informational fee RM '+event.fee:'Free'}</p>
          <p>Registration {v.registrationOpen?'open':'closed'}</p>{v.status==='Awaiting commencement' && <p>Registration will become available when the organizer starts the Event, if enabled.</p>}
          {[roles[5],roles[6]].includes(role) && <>
            {registration ? <><p>Your registration is confirmed.</p><p>Attendance: {registration.checked ? 'Attended' : registration.corrected ? 'Attendance record corrected' : event.tracked ? 'Not checked in · Tracking may be incomplete' : 'Attendance not tracked'}</p>{v.canWithdraw && <button onClick={()=>run('withdraw')}>Withdraw registration</button>}</> : <div className="sandbox-actions">
              {!event.invitationOnly && <button disabled={!v.registrationOpen || (v.occupied>=event.capacity && !invitation)} onClick={()=>run('register',{id:actor.id})}>Register</button>}
              {invitation && <><button disabled={!v.registrationOpen} onClick={()=>run('accept',{id:actor.id})}>Accept Invitation</button><button onClick={()=>run('decline')}>Decline Invitation</button></>}
            </div>}
            {!registration && historicRegistration && <p>Previous registration · Attendance: {historicRegistration.checked ? 'Attended' : historicRegistration.corrected ? 'Attendance record corrected' : event.tracked ? 'Not checked in' : 'Attendance not tracked'}</p>}
            {event.fee>0 && !event.invitationOnly && <p>Payment arrangements are handled by the Event organizers outside CampusLink. Registration does not confirm that payment has been received.</p>}
          </>}
        </>}
      </>}
      {page==='Event Updates' && (receipts.length
        ? <ol>{receipts.map((item,i)=><li key={i}>{timeLabel(item.at)} · {item.label}</li>)}</ol> : <p>No updates for this account.</p>)}
      {page==='Admin Controls' && v.admin && <>
        <h3>Lantern Workshop · {v.status}</h3>
        <p>{event.deadline!==null ? 'Fixed freeze deadline: '+timeLabel(event.deadline) : 'Venue: '+event.venue}</p>
        <label>Administrative reason<input value={reason} onChange={e=>setReason(e.target.value)} /></label>
        <div className="sandbox-actions">
          {v.live && <button disabled={!reason.trim()} onClick={()=>ask('Freeze Event',event.started===null?'The deadline is the original scheduled start.':'Registration and attendance close. The deadline is scheduled end.','freeze',{reason})}>Freeze Event</button>}
          {v.status==='Frozen' && event.started===null && !event.reclaimed && <button disabled={!reason.trim()} onClick={()=>ask('Reclaim Venue','Release the original booking while the Event stays frozen.','reclaim',{reason},true)}>Reclaim Venue</button>}
          {v.status==='Frozen' && !event.reclaimed && <button disabled={!reason.trim()} onClick={()=>ask('Resume Event','After commencement the Leader must reopen operations.','resume',{reason})}>Resume Event</button>}
          {!['Completed','Cancelled'].includes(v.status) && <button disabled={!reason.trim()} onClick={()=>ask('Cancel Event Immediately','This ends Event operations permanently.','cancel',{reason},true)}>Cancel Event Immediately</button>}
        </div>
        {event.proposal && v.status==='Frozen' && <div><p>Proposed replacement: {event.proposal}</p><label className="sandbox-check"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Simulate external venue verification</label>
          <button disabled={!verified} onClick={()=>ask('Approve Replacement','The Event stays frozen pending resumption.','approve',{verified})}>Approve Replacement</button></div>}
      </>}
      {page==='Event Management' && organizer && <>
        <p><strong>Lantern Workshop</strong> · {v.status}</p>
        <nav className="event-management-tabs" aria-label="Event Management sections">{(v.leader?['Overview','Arrangements','Participation','History']:['Participation']).map(item=>
          <button key={item} aria-current={tab===item?'page':undefined} onClick={()=>setTab(item)}>{item}</button>)}</nav>
        {tab==='Overview' && v.leader && <>
          <p>Scheduled: {malaysiaDate(event.starts)}–{malaysiaDate(event.ends)}</p>
          {event.started!==null && <p>Actual commencement: {timeLabel(event.started)}</p>}
          {!event.started && <button disabled={!v.canStart} onClick={()=>setStarting(true)}>Start Event</button>}
          {!event.started && !v.canStart && <p>Earliest start: {timeLabel(event.starts-Math.min(30,event.preparation)*minute)}, subject to operational state and venue access.</p>}
          {starting && v.canStart && <div>
            <label className="sandbox-check"><input type="checkbox" checked={initialRegistration} onChange={e=>setInitialRegistration(e.target.checked)}/> Keep registration open</label>
            <label className="sandbox-check"><input type="checkbox" checked={initialAttendance} onChange={e=>setInitialAttendance(e.target.checked)}/> Enable attendance taking</label>
            <button onClick={()=>ask('Confirm Start',event.revisionPending ? 'Starting uses currently approved arrangements. This pending revision will become ineligible for approval.' : 'Apply the selected registration and attendance settings.','start',{registration:initialRegistration,attendance:initialAttendance})}>Review Start</button>
          </div>}
          {v.canControl && <button onClick={()=>ask('Complete Event Early','Registration and attendance close. The venue allocation keeps its scheduled end.','complete',{},true)}>Complete Event Early</button>}
          {!['Completed','Cancelled'].includes(v.status) && <div><label>Cancellation reason<input value={reason} onChange={e=>setReason(e.target.value)}/></label><button disabled={!reason.trim()} onClick={()=>ask('Cancel Event','This ends Event operations permanently.','cancel',{reason},true)}>Cancel Event</button></div>}
        </>}
        {tab==='Arrangements' && v.leader && <>
          <p>{event.reclaimed ? 'Released venue: ' : 'Effective venue: '}{event.venue}</p>
          <p>{malaysiaDate(event.starts)}–{malaysiaDate(event.ends)}</p>
          {event.deadline!==null && <p>Fixed freeze deadline: {timeLabel(event.deadline)}</p>}
          {event.reclaimed && !event.proposal && v.status==='Frozen' && <button onClick={()=>run('propose')}>Submit Studio B as Replacement</button>}
          {event.proposal && <p>Awaiting university approval: {event.proposal}</p>}
          {v.canManageRoster && !event.reclaimed && !event.revisionPending && <button onClick={()=>run('submit_revision')}>Simulate a pending revision</button>}
          {event.revisionPending && <p>Pending revision. Effective arrangements are unchanged.</p>}
          {event.superseded && <p>Superseded by commencement.</p>}
        </>}
        {tab==='Participation' && <>
          <p>{event.participants.length} confirmed · {v.occupied}/{event.capacity} occupied</p>
          <p>Registration {v.registrationOpen?'open':'closed'} · {event.tracked ? (v.live && event.attendance?'Attendance open':'Attendance closed') : 'Attendance Not Tracked'}</p>
          {v.attendance && event.tracked && <p>{event.participants.filter(p=>p.checked).length} recorded check-ins. Records may be partial.</p>}
          {v.canControl && <div className="sandbox-actions"><button onClick={()=>run('settings',{registration:!event.registration})}>{event.registration?'Close Registration':'Reopen Registration'}</button>
            <button onClick={()=>run('settings',{attendance:!event.attendance})}>{event.attendance?'Pause Attendance':'Enable Attendance'}</button></div>}
          {event.invitationOnly && <p>Walk-ins must accept their own authorized invitation.</p>}
          {(v.invite || v.withdrawInvite) && <details><summary>Event invitations</summary>
            {event.invitations.filter(item=>v.invite || item.issuer===role).map(item=><p key={item.id}>{item.name} · {event.now<item.expires?'Pending':'Expired'}
              {v.withdrawInvite && v.canManageRoster && event.now<item.expires && (v.leader || item.issuer===role) && <button onClick={()=>run('withdraw_invitation',{id:item.id})}>Withdraw Invitation</button>}</p>)}
            {v.invite && v.registrationOpen && !event.invitations.some(item=>item.id===people[2].id && event.now<item.expires) && !event.participants.some(item=>item.id===people[2].id) &&
              <><label>Invitation expiry<select value={expiry} onChange={e=>setExpiry(e.target.value)}>{['12h','24h','48h','start','end','custom'].map(option=><option key={option}>{option}</option>)}</select></label>{expiry==='custom' && <label>Custom expiry (MYT)<input type="datetime-local" value={customExpiry} onChange={e=>setCustomExpiry(e.target.value)}/></label>}<button onClick={()=>ask('Send Invitation','Reserve a place for Casey Wong until the invitation expires.','invite',{id:people[2].id,expiry,custom:Date.parse(customExpiry+'+08:00')})}>Invite Casey Wong</button></>}
          </details>}
          {v.remove && <details><summary>Participants</summary>{event.participants.map(row=><p key={row.id}>{row.name}
            {v.canManageRoster && <button onClick={()=>{ if(reason.trim())run('remove',{id:row.id,reason}) }}>Remove Participant</button>}</p>)}
            {v.canManageRoster && <label>Removal reason<input value={reason} onChange={e=>setReason(e.target.value)}/></label>}</details>}
          {v.walkIn && v.registrationOpen && !event.invitationOnly && <PeopleSearch key={role+event.history.length+'walk'} {...{event,role,run,v}} walking />}
          {v.attendance && <PeopleSearch key={role+event.history.length+'check'} {...{event,role,run,v}} />}
          {!v.organizer && <p>This Officer has no operational permissions.</p>}
          {!v.leader && v.attendance && <details><summary>Attendance History</summary><History rows={event.history.filter(row=>row.label.includes('checked in')||row.label.startsWith('Corrected '))} /></details>}
        </>}
        {tab==='History' && v.leader && <History rows={event.history} />}
      </>}
    </section>
    {confirm.dialog}
  </main>
}
function History({rows}) {
  return rows.length ? <ol>{rows.map((item,i)=><li key={i}>{timeLabel(item.at)} · {item.role} · {item.label}</li>)}</ol> : <p>No history yet.</p>
}
function PeopleSearch({event,role,run,v,walking=false}) {
  const [query,setQuery]=useState('')
  const [exact,setExact]=useState(false)
  const [selected,setSelected]=useState('')
  const [consent,setConsent]=useState(false)
  const [immediate,setImmediate]=useState(false)
  const [reason,setReason]=useState('')
  const results=search(event,role,query,exact,walking)
  const person=results.find(p=>p.id===selected)
  return <details><summary>{walking?'Register Walk-in Participant':'Find Registered Participants'}</summary>
    <label>Search mode<select value={exact?'id':'name'} onChange={e=>{setExact(e.target.value==='id');setSelected('');setQuery('')}}><option value="name">Name</option><option value="id">Exact Student ID</option></select></label>
    <label>{exact?'Exact Student ID':'Name (at least 3 characters)'}<input value={query} onChange={e=>{setQuery(e.target.value);setSelected('');setConsent(false);setImmediate(false)}} /></label>
    <div className="sandbox-actions">{results.map(p=><button key={p.id} aria-pressed={selected===p.id} onClick={()=>{setSelected(p.id);setConsent(false);setImmediate(false)}}>{p.name}{p.checked?' · Checked in':''}</button>)}</div>
    {!!query.trim() && !results.length && <p>No matching eligible students.</p>}
    {person && (walking ? <>
      {!!event.fee && <p>Informational fee RM {event.fee}. Payment is outside CampusLink.</p>}
      <label className="sandbox-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> The student explicitly asked me to register them</label>
      {v.canCheck && <label className="sandbox-check"><input type="checkbox" checked={immediate} onChange={e=>setImmediate(e.target.checked)}/> Mark as attended immediately</label>}
      <button disabled={!consent} onClick={()=>run('walk',{id:selected,consent,check:immediate})}>{immediate?'Register & Mark Attended':'Register Participant'}</button>
    </> : person.checked ? v.leader && v.live && <><label>Correction reason<input value={reason} onChange={e=>setReason(e.target.value)}/></label><button disabled={!reason.trim()} onClick={()=>run('correct',{id:selected,reason})}>Correct Check-in</button></>
      : <button disabled={!v.canCheck} onClick={()=>run('check',{id:selected})}>Mark Attended</button>)}
  </details>
}
