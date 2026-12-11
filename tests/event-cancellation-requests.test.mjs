import assert from 'node:assert/strict'
import React,{act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const key of ['window','document','HTMLElement','HTMLTextAreaElement','Event','CustomEvent','Node','KeyboardEvent'])Object.defineProperty(globalThis,key,{value:key==='window'?window:window[key],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const user='11111111-1111-4111-8111-111111111111',event='22222222-2222-4222-8222-222222222222',club='33333333-3333-4333-8333-333333333333',request='44444444-4444-4444-8444-444444444444'
const at='2026-11-30T02:00:00Z'
let contextEnabled=false,contextPhase='unchanged'
let administrator=true,role='admin',status='active',account=user,rows=[],writeError=null,readError=null,delay=false,release,formVersion=7,emptyResponse=false
const calls=[]
const notice=()=>({request_id:request,event_id:event,club_id:club,event_title:'Approved Event',administrator_name:'University Reviewer',reason:'Private university cancellation reason',requested_at:at,status:'pending',requested_by:'MUST NOT COPY'})
globalThis.__cancellationAdmin=()=>administrator
globalThis.__cancellationClient={rpc(name,args){calls.push({name,args});return{abortSignal(){return this},then(a,b){return (async()=>{
 if(name==='get_club_event_cancellation_requests'){
  if(delay)await new Promise(r=>release=r)
  if(readError)return{data:null,error:{code:readError,message:'PRIVATE SQL DETAILS'}}
  if(role==='student')return{data:null,error:{code:'42501'}}
  return{data:rows,error:null}
 }
 if(name==='get_club_event_lifecycle')return contextEnabled?{data:{event_id:event,version:formVersion,status,club_status:'active',frozen_at:status==='frozen'?at:null,freeze_deadline:status==='frozen'?'2027-01-05T00:30:00Z':null,inactive_club_deadline:null,effective_cancelled_at:null,arrangements:{id:request,plan_id:club,revision_number:contextPhase==='approved'?2:1,base_revision_id:null,title:'Effective Event',description:'Private context description',audience:'club',campus_kind:'off_campus',registration_mode:'open',fee_myr:0,starts_at:contextPhase==='approved'?'2027-01-05T00:30:00Z':'2027-01-04T00:30:00Z',ends_at:contextPhase==='approved'?'2027-01-05T03:30:00Z':'2027-01-04T03:30:00Z',venue_id:null,external_location:'Venue',expected_attendance:20,capacity:30,submitted_at:at}},error:null}:{data:null,error:{code:'PGRST202'}}
 if(name==='get_club_event_review_display'){
  assert.deepEqual(args.p_revision_ids,[request],'Only the exact effective revision is read')
  return{data:[{revision:{id:request,plan_id:club,revision_number:1,base_revision_id:null,title:'Effective Event',description:'Private context description',audience:'club',campus_kind:'off_campus',registration_mode:'open',fee_myr:0,starts_at:'2027-01-05T00:30:00Z',ends_at:'2027-01-05T03:30:00Z',venue_id:null,external_location:'Venue',expected_attendance:20,capacity:30,submitted_at:at},club_name:'Club',original_venue_name:null,alternative_venue_name:null,reviewer_name:'University Reviewer',review:{revision_id:request,decision:'approved',reason:'Local fixture approval',reviewer_name_snapshot:'University Reviewer',reviewed_at:contextPhase==='approved'?'2026-12-03T10:00:00Z':'2026-11-29T02:00:00Z',alternative_venue_id:null,alternative_starts_at:null,alternative_ends_at:null}}],error:null}
 }
 if(name==='withdraw_club_event_cancellation_request'){
  assert.ok(administrator);assert.equal(args.p_request_id,request);assert.equal(args.p_expected_event_version,formVersion);assert.ok(args.p_reason.trim())
  if(writeError)return{data:null,error:{code:writeError}}
  rows=rows.map(row=>({...row,status:'withdrawn',can_withdraw:false,resolution_at:at,resolution_reason:args.p_reason,resolution_actor:'University Reviewer'}))
  return{data:{request_id:request,event_id:event,status:'withdrawn'},error:null}
 }
 if(name==='request_club_event_cancellation'){
  assert.ok(administrator);assert.equal(args.p_event_id,event);assert.equal(args.p_expected_version,formVersion);assert.ok(args.p_reason.trim())
  if(writeError==='PT409')return{data:null,error:{code:'PT409'}}
  if(writeError==='42501')return{data:null,error:{code:'42501'}}
  rows=[notice()]
  if(writeError==='NETWORK')return{data:null,error:{code:'NETWORK'}}
  return{data:emptyResponse?null:request,error:null}
 }
 throw Error(name)
 })().then(a,b)}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__cancellationClient','/clubs/clubsApi.ts':'export async function getClubsAdminStatus(){return globalThis.__cancellationAdmin()}'} )
const {AdminCancellationRequests:Admin,LeaderCancellationNotice:Leader}=await import(await compile('src/clubs/events/EventCancellationRequests.tsx'))
const api=await import(await compile('src/clubs/events/eventCancellationRequestsApi.ts'))
const host=document.createElement('div');document.body.append(host);let root,adminMode=true
const tree=()=>React.createElement(MemoryRouter,null,adminMode?React.createElement(Admin,{userId:account,event,version:formVersion,title:'Approved Event',status}):React.createElement(Leader,{userId:account,event,club,canCancel:status==='active'||status==='frozen'}))
async function settle(){for(let i=0;i<6;i++)await act(async()=>{await new Promise(r=>setImmediate(r))})}
async function mount(){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(tree()));await settle()}
async function click(text){const b=[...host.querySelectorAll('button')].find(b=>b.textContent===text||b.getAttribute('aria-label')===text);assert.ok(b,text);assert.equal(b.disabled,false);await act(async()=>b.click());await settle()}
async function reason(value){const el=host.querySelector('textarea');assert.ok(el);await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))});await settle()}
async function submit(){const form=host.querySelector('form');assert.ok(form);await act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()}
function reset(){contextEnabled=false;contextPhase='unchanged';administrator=true;role='admin';status='active';account=user;rows=[];writeError=null;readError=null;delay=false;adminMode=true;emptyResponse=false}
// Actual wrapper contracts, scoping, status validation and field allowlist.
await api.getCancellationRequests(null,club,true,{limit:1,offset:0});assert.deepEqual(calls.at(-1).args,{p_event_id:null,p_club_id:club,p_pending_only:true,p_limit:1,p_offset:0})
rows=[notice()];assert.ok(!('requested_by' in (await api.getCancellationRequests(event))[0]));rows=[{...notice(),event_id:club}];await assert.rejects(api.getCancellationRequests(event),e=>e.code==='EVENT_CONTRACT');rows=[{...notice(),status:'event_cancelled'}];await assert.rejects(api.getCancellationRequests(event,null,true),e=>e.code==='EVENT_CONTRACT');rows=[notice(),notice()];await assert.rejects(api.getCancellationRequests(event),e=>e.code==='EVENT_CONTRACT')
reset();await mount();await click('Request Cancellation');assert.ok(host.textContent.includes('Approved Event'));let n=calls.filter(c=>c.name==='request_club_event_cancellation').length;await reason('   ');await submit();assert.equal(calls.filter(c=>c.name==='request_club_event_cancellation').length,n);assert.ok(host.textContent.includes('Enter a reason'));assert.equal(host.querySelector('textarea').getAttribute('aria-invalid'),'true');await reason('Private university cancellation reason');await submit();assert.equal(calls.filter(c=>c.name==='request_club_event_cancellation').length,n+1);assert.ok(host.textContent.includes('booking remain unchanged'));assert.ok(host.textContent.includes('University Reviewer'));assert.ok(!host.querySelector('form'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Request Cancellation'));assert.ok(!calls.some(c=>/cancel_published|freeze_|revise_|reservation/.test(c.name)))
reset();status='frozen';await mount();await click('Request Cancellation');await click('Cancel');assert.equal(host.querySelector('textarea'),null);await click('Request Cancellation');n=calls.filter(c=>c.name==='request_club_event_cancellation').length;await reason('x'.repeat(2001));await submit();assert.equal(calls.filter(c=>c.name==='request_club_event_cancellation').length,n);assert.ok(host.textContent.includes('Enter a reason'));await reason('Frozen safety concern');await submit();assert.ok(host.textContent.includes('Awaiting the Club Leader'))
reset();status='completed';await mount();assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Request Cancellation'))
reset();rows=[notice()];adminMode=false;role='leader';await mount();assert.ok(host.textContent.includes('Private university cancellation reason'));assert.ok(host.textContent.includes('University Reviewer'));assert.ok(host.textContent.includes('10:00'));assert.equal(host.querySelector('a').getAttribute('href'),`/clubs/${club}/events/${event}/manage`);assert.ok(!host.querySelector('button'));assert.ok(host.textContent.includes('without cancelling'))
rows=[{...notice(),status:'event_cancelled'}];status='cancelled';await act(async()=>window.dispatchEvent(new CustomEvent('campuslink:student-event-change',{detail:{userId:account}})));await settle();assert.ok(host.textContent.includes('new Event request'));assert.equal(host.querySelector('a'),null)
// Context is explanatory only; no request is withdrawn/reissued/resolved after an approval.
for(const mode of [true,false])for(const phase of ['unchanged','pending','rejected','approved']){reset();contextEnabled=true;contextPhase=phase;adminMode=mode;role=mode?'admin':'leader';rows=[notice()];const beforeContextWrites=calls.filter(c=>c.name==='request_club_event_cancellation').length;await mount();assert.ok(host.textContent.includes('Private university cancellation reason'));assert.equal(host.textContent.includes('before approval of the currently effective Event arrangements'),phase==='approved');assert.ok(host.textContent.includes('Current Event version'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Request Cancellation'));assert.equal(calls.filter(c=>c.name==='request_club_event_cancellation').length,beforeContextWrites);assert.equal(rows[0].status,'pending');assert.equal(rows.length,1)}
for(const currentStatus of ['frozen','active']){reset();contextEnabled=true;contextPhase='approved';adminMode=false;role='leader';status=currentStatus;rows=[notice()];await mount();assert.ok(host.textContent.includes('before approval of the currently effective'));assert.equal(host.querySelectorAll('a').length,1)}
reset();role='student';adminMode=false;await mount();assert.ok(!host.textContent.includes('Private university'));assert.ok(host.querySelector('[role="alert"]'))
reset();readError='PGRST202';await mount();assert.ok(host.textContent.includes('This Event feature is unavailable'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Request Cancellation'));assert.ok(!host.querySelector('form'))
reset();administrator=false;const before=calls.length;await mount();assert.equal(calls.length,before);assert.ok(!host.textContent.includes('Private university'));assert.ok(!host.querySelector('form'))
reset();writeError='PT409';await mount();await click('Request Cancellation');await reason('Stale request');await submit();assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent==='Send Request')?.disabled,true);assert.ok(!host.textContent.includes('Sending…'));assert.equal(host.querySelectorAll('[role="alert"]').length,1);await click('Refresh requests');assert.ok(!host.querySelector('[role="alert"]'))
reset();writeError='NETWORK';await mount();await click('Request Cancellation');await reason('Uncertain request');await submit();assert.ok(host.textContent.includes('University cancellation request pending'));assert.ok(host.querySelector('[role="alert"]'));assert.ok(!host.textContent.includes('Sending…'));n=calls.filter(c=>c.name==='request_club_event_cancellation').length;await click('Refresh requests');assert.equal(calls.filter(c=>c.name==='request_club_event_cancellation').length,n);assert.ok(!host.querySelector('form'))
reset();writeError='42501';await mount();await click('Request Cancellation');await reason('Denied');await submit();assert.ok(!host.textContent.includes('Sending…'));assert.ok(host.querySelector('[role="alert"]'));assert.ok(!host.textContent.includes('PRIVATE SQL DETAILS'))
reset();await mount();await click('Request Cancellation');await reason('IN PROGRESS PRIVATE REASON');account=club;administrator=false;await act(async()=>root.render(tree()));await settle();assert.ok(!host.querySelector('textarea'));assert.ok(!host.textContent.includes('IN PROGRESS PRIVATE REASON'))
reset();rows=[notice()];await mount();assert.ok(host.textContent.includes('Private university'));administrator=false;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.ok(!host.textContent.includes('Private university'));assert.ok(!host.querySelector('form'))
reset();delay=true;await mount();assert.ok(host.textContent.includes('Loading cancellation'));assert.ok(!host.querySelector('form'));account=club;administrator=false;await act(async()=>root.render(tree()));await settle();release?.();await settle();assert.ok(!host.textContent.includes('Private university'))
// Server-owned withdrawal visibility and explicit confirmation; no Event mutation.
reset();rows=[{...notice(),can_withdraw:true,current_event_version:formVersion}];await mount();await click('Withdraw Request');
n=calls.filter(c=>c.name==='withdraw_club_event_cancellation_request').length;await reason(' ');await submit();assert.ok(host.textContent.includes('withdrawal reason'));assert.equal(calls.filter(c=>c.name==='withdraw_club_event_cancellation_request').length,n);
await reason('University issue resolved');await submit();assert.ok(host.querySelector('dialog'));assert.ok(host.textContent.includes('Event will remain published'));assert.equal(calls.filter(c=>c.name==='withdraw_club_event_cancellation_request').length,n);
await act(async()=>host.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));await settle();assert.equal(calls.filter(c=>c.name==='withdraw_club_event_cancellation_request').length,n);
await submit();await click('Confirm Withdrawal');assert.equal(calls.filter(c=>c.name==='withdraw_club_event_cancellation_request').length,n+1);assert.ok(host.textContent.includes('Request withdrawn'));assert.ok(host.textContent.includes('University issue resolved'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Withdraw Request'));assert.ok([...host.querySelectorAll('button')].some(b=>b.textContent==='Request Cancellation'));
reset();rows=[{...notice(),status:'resolved_by_reschedule',can_withdraw:false,resolution_at:at,resolution_reason:'Effective schedule changed',resolution_actor:'University Reviewer',resolution_revision_number:3}];await mount();assert.ok(host.textContent.includes('Resolved after an effective schedule change'));assert.ok(!host.textContent.includes('Awaiting the Club Leader'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Withdraw Request'));
reset();rows=[{...notice(),can_withdraw:false,current_event_version:formVersion}];await mount();assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Withdraw Request'));
reset();rows=[{...notice(),can_withdraw:true,current_event_version:formVersion}];writeError='PT409';await mount();await click('Withdraw Request');await reason('Conflict fixture');await submit();await click('Confirm Withdrawal');assert.equal(host.querySelectorAll('[role="alert"]').length,1);assert.ok(!host.textContent.includes('Submitting…'));assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent==='Review Withdrawal')?.disabled,true);
reset();rows=[{...notice(),can_withdraw:true,current_event_version:formVersion}];await mount();await click('Withdraw Request');await reason('PRIVATE WITHDRAWAL');await submit();administrator=false;account=club;await act(async()=>root.render(tree()));await settle();assert.ok(!host.querySelector('dialog'));assert.ok(!host.textContent.includes('PRIVATE WITHDRAWAL'));
await act(async()=>root.unmount());window.happyDOM.abort()
console.log('PASS cancellation request RPC contracts, focused admin form, frozen Events, unchanged-booking intent, Leader notice/flow, duplicate prevention, failures, revocation and account privacy (mocked APIs)')
