import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import React, { act } from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const key of ['window','document','HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Event','MouseEvent','CustomEvent'])Object.defineProperty(globalThis,key,{value:key==='window'?window:window[key],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const timers=new Map();let timer=0;window.setInterval=fn=>{timers.set(++timer,fn);return timer};window.clearInterval=id=>timers.delete(id)
let focusOnConfirm=false,media=false,photoReadFailure=false;
let executionEnabled=false,actualStart=null,executionRegistration=true,executionAttendance=false,executionTracked=false,checkedIn=false,awaitingStart=false;
let rosterInstalled=false;
let reclamationEnabled=false,reclaimed=false;
let confirm=true;window.confirm=()=>{if(focusOnConfirm)window.dispatchEvent(new Event('focus'));return confirm}
const user='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',club='33333333-3333-4333-8333-333333333333',event='44444444-4444-4444-8444-444444444444',planId='55555555-5555-4555-8555-555555555555',venueId='66666666-6666-4666-8666-666666666666',revId='77777777-7777-4777-8777-777777777777',request='88888888-8888-4888-8888-888888888888',nextId='99999999-9999-4999-8999-999999999999'
const at='2026-11-26T00:00:00Z',starts='2027-01-02T02:00:00Z',ends='2027-01-02T04:00:00Z'
let account=user,role='leader',isAdmin=false,clubStatus='active',status='active',version=1,freezeAt=null,deadline=null,revision,history=[],statuses=[],fail='',commitFail=false,activity=false,denied=false,hold=false,release
const calls=[]
function reset(){executionEnabled=false;actualStart=null;executionRegistration=true;executionAttendance=false;executionTracked=false;checkedIn=false;reclamationEnabled=false;reclaimed=false;focusOnConfirm=false;media=false;photoReadFailure=false;account=user;role='leader';isAdmin=false;clubStatus='active';status='active';version=1;freezeAt=null;deadline=null;history=[];statuses=[];fail='';commitFail=false;activity=false;denied=false;hold=false;confirm=true;revision={id:revId,plan_id:planId,revision_number:1,base_revision_id:null,title:'Effective Event',description:'PRIVATE EFFECTIVE BODY',audience:'club',campus_kind:'off_campus',registration_mode:'invitation_only',fee_myr:5,starts_at:starts,ends_at:ends,venue_id:null,external_location:'Outside Hall',expected_attendance:20,capacity:30,submitted_at:at}}
reset()
const leader=()=>account===user&&role==='leader'&&!denied
const admin=()=>account===user&&isAdmin&&!denied
const canEdit=()=>leader()&&clubStatus==='active'&&['active','frozen'].includes(status)
const canCancel=()=>leader()&&clubStatus==='active'&&['active','frozen','started'].includes(status)
function lifecycle(){return{event_id:event,version,club_status:clubStatus,status,frozen_at:freezeAt,freeze_deadline:deadline,inactive_club_deadline:clubStatus==='active'?null:starts,effective_cancelled_at:status==='cancelled'?deadline??at:null,...(reclamationEnabled ? {
 venue_reclaimed:reclaimed, can_reclaim_venue:admin() && status==='frozen' && !reclaimed,
 can_admin_cancel:admin() && ['active','started','frozen'].includes(status), can_resume:admin() && status==='frozen' && !reclaimed,
 freeze_reason:'University maintenance', reclamation:reclaimed?{reason:'Hall needed',reclaimed_at:at,venue_name:'University Hall',freeze_deadline:starts,freeze_reason:'University maintenance'}:null,
 }:{}),arrangements:admin()||clubStatus==='active'?{...revision}:null}}
function caps(){return{event_id:event,effective_status:status,server_now:at,registration_id:null,registration_status:null,confirmed_registration_id:null,pending_invitation_id:null,pending_invitation_expires_at:null,invitation_milliseconds_remaining:null,is_current_leader:leader(),is_current_organizer:(leader()||['attendance','walk-in'].includes(role))&&clubStatus==='active',waiting_to_start:awaitingStart,can_register:false,can_respond:false,can_withdraw:false,can_invite:false,can_view_participants:leader()&&clubStatus==='active',can_view_invitations:leader()&&clubStatus==='active',can_manage_participants:false,can_cancel_invitations:false,can_edit_arrangements:canEdit(),can_cancel_event:canCancel()}}
function detail(){return{event_id:event,club_id:club,club_name:'Organizing Club',title:revision.title,description:revision.description,status,essential_only:false,starts_at:revision.starts_at,ends_at:revision.ends_at,location:'Outside Hall',fee_myr:revision.fee_myr,club_status:clubStatus,frozen_at:freezeAt,effective_cancelled_at:null,audience:revision.audience,registration_mode:revision.registration_mode,capacity:revision.capacity,occupied:10}}
function plan(){return{id:planId,club_id:club,title:revision.title,description:revision.description,audience:revision.audience,campus_kind:revision.campus_kind,registration_mode:revision.registration_mode,fee_myr:revision.fee_myr,status:'published',origin:'leader',version:1,created_at:at,updated_at:at,closed_at:at,proposer_name_snapshot:'Leader',concept_decision:'accepted',concept_leader_name_snapshot:'Leader',concept_decided_at:at,concept_rejection_reason:null}}
function published(){return{id:event,plan_id:planId,club_id:club,effective_revision_id:revision.id,version,status:status==='completed'?'completed':status==='cancelled'?'cancelled':'published',published_at:at,frozen_at:freezeAt,freeze_cancellation_at:deadline,cancelled_at:status==='cancelled'?at:null,cancelled_by_system:false,cancellation_reason:null,inactive_club_deadline:null}}
async function payload(name,args){
 if(name==='get_club_event_media_features')return media?{data:true,error:null}:{data:null,error:{code:'PGRST202'}};
 if(name==='get_club_event_images'&&photoReadFailure)return{data:null,error:{code:'42501'}};
 if(name==='get_club_event_images')return{data:[{image_id:revId,path:planId+'/saved.png',mime_type:'image/png',position:0}],error:null};
 if(denied||account!==user)return{error:{code:'42501',message:'PRIVATE INTERNAL ERROR'},data:null}
 if(name==='get_club_event_execution')return executionEnabled?{data:{
  version,started_at:actualStart,completed_at:null,start_available_at:starts,registration_open:executionRegistration,
  attendance_open:executionAttendance,attendance_tracked:executionTracked,can_start:leader()&&!actualStart,
  can_control:leader()&&!!actualStart,can_check_in:executionAttendance&&role!=='walk-in',can_correct:leader()&&!!actualStart,
  can_search_attendance:role!=='walk-in',can_walk_in:executionRegistration,invitation_only:false,fee_myr:0,confirmed:10,occupied:11,walk_ins:leader()?1:null,checked_in:role!=='walk-in'?Number(checkedIn):null,historical_attendees:role!=='walk-in'?Number(checkedIn):null
 },error:null}:{data:null,error:{code:'PGRST202'}}
 if(name==='search_club_event_execution_people')return {data:[{person_id:other,display_name:'Fixture Student',checked_in:checkedIn}],error:null}
 if(name==='get_club_event_attendance_roster'){
  if(!rosterInstalled)return {data:null,error:{code:'PGRST202'}}
  const records=Array.from({length:21},(_,index)=>({registration_id:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(index).padStart(12,'0'),
   display_name:'Roster student '+index,checked_in:index===0,checked_in_at:index===0?at:null,walk_in:index===0}))
  return {data:records.filter(row=>(!args.p_after||row.registration_id>args.p_after)&&
   (!args.p_search||row.display_name.toLowerCase().includes(args.p_search.toLowerCase()))&&
   (args.p_filter==='all'||row.checked_in===(args.p_filter==='checked_in'))),error:null}
 }
 if(name==='get_club_event_execution_history')return {data:[{action:'check_in',recorded_at:at,participant:'Fixture Student',actor:'Fixture Officer',reason:null,settings:null}],error:null}
 if(name==='record_club_event_attendance'){
  assert.equal(args.p_registration_id,other);assert.equal(status,'started')
  if(args.p_correction_reason){assert.ok(leader());checkedIn=false}else{assert.ok(executionAttendance);checkedIn=true}
  return {data:null,error:null}
 }
 if(name==='register_club_event_walk_in'){
  assert.equal(args.p_student_id,other);assert.equal(args.p_consent,true);assert.equal(args.p_check_in,true)
  return {data:null,error:null}
 }
 if(name==='control_club_event_execution'){
  assert.ok(leader());assert.equal(args.p_expected_version,version)
  if(args.p_action==='start'){assert.equal(args.p_registration_open,true);assert.equal(args.p_attendance_open,false);actualStart=at;status='started'}
  if(args.p_registration_open!==null)executionRegistration=args.p_registration_open
  if(args.p_attendance_open!==null){executionAttendance=args.p_attendance_open;executionTracked ||= executionAttendance}
  version++;return{data:null,error:null}
 }
 if(name==='get_club_event_participants'||name==='get_club_event_invitations')return{data:[],error:null}
 if(name==='get_club_event_lifecycle'){if(focusOnConfirm)await new Promise(r=>setImmediate(r));if(!leader()&&!admin())return{error:{code:'42501'},data:null};if(hold)await new Promise(r=>release=r);return{data:lifecycle(),error:null}}
 if(name==='get_club_event_capabilities')return admin() ? {data:null,error:{code:'42501'}} : {data:caps(),error:null}
 if(name==='get_admin_event_administration_version')return{data:1,error:null}
 if(name==='get_club_event_cancellation_requests')return{data:[],error:null}
 if(name==='get_admin_club_event_revisions')return{data:[{revision,review:null,is_effective:true,booking:null}],error:null}
 if(name==='get_admin_club_event_audit'||name==='get_admin_club_event_revision_images')return{data:[],error:null}
 if(name==='get_admin_published_club_events')return{data:status==='cancelled'?[]:[{event_id:event,plan_id:planId,club_id:club,club_name:'Organizing Club',club_status:clubStatus,...revision,location:'Outside Hall',effective_status:status,published_at:at,event_version:version,effective_revision_id:revision.id,occupied:0,available_places:30}],error:null}
 if(name==='get_admin_published_club_event')return{data:{plan:plan(),club_name:'Organizing Club',club_status:clubStatus,draft:null,event:published(),effective_status:status},error:null}
 if(name==='get_club_event_participation_details')return{data:detail(),error:null}
 if(name==='get_club_event_revision_requests')return{data:history.slice(args.p_offset,args.p_offset+args.p_limit),error:null}
 if(name==='get_club_event_status_history')return{data:statuses,error:null}
 if(name==='get_club_event_cancellation_snapshot')return{data:[{category:'confirmed_participant',effective_at:at,name:'Confirmed Student',issuer_name:null,invitation_issued_at:null,invitation_expires_at:null},{category:'pending_invitee',effective_at:at,name:'Invited Student',issuer_name:'Issuing Officer',invitation_issued_at:at,invitation_expires_at:starts}],error:null}
 if(name==='get_club_event_venues')return{data:[{venue_id:venueId,name:'University Hall',capacity:50,enabled:true,version:1,availability_source:'manual',availability_reference:null}],error:null}
 if(name==='get_admin_club_event_plan')return{data:{plan:plan(),club_name:'Organizing Club',club_status:clubStatus,draft:null,event:published(),effective_status:status},error:null}
 if(name==='get_admin_club_events')return{data:[{plan_id:planId,event_id:event,club_id:club,club_name:'Organizing Club',club_status:clubStatus,title:revision.title,audience:revision.audience,origin:'leader',proposer_name:'Leader',plan_status:'published',event_status:'published',effective_status:status,plan_version:1,event_version:version,created_at:at}],error:null}
 assert.equal(args.p_expected_version,version,'exact Event optimistic version')
 if(name===fail&&!commitFail)return{data:null,error:{code:'PT422',message:'Private SQL details'}}
 if(name==='revise_published_club_event'){
  if(activity&&(args.p_fee_myr!==revision.fee_myr||args.p_audience!==revision.audience||args.p_registration_mode!==revision.registration_mode))return{data:null,error:{code:'PT422'}}
  const next={id:nextId,plan_id:planId,revision_number:2,base_revision_id:revision.id,title:args.p_title,description:args.p_description,audience:args.p_audience,campus_kind:args.p_campus_kind,registration_mode:args.p_registration_mode,fee_myr:args.p_fee_myr,starts_at:args.p_starts_at,ends_at:args.p_ends_at,venue_id:args.p_venue_id,external_location:args.p_external_location,expected_attendance:args.p_expected_attendance,capacity:args.p_capacity,submitted_at:at}
  const needs=revision.campus_kind==='on_campus'||next.campus_kind==='on_campus'||(freezeAt&&next.starts_at!==revision.starts_at)
  version++;history=[{request_id:request,event_id:event,expected_event_version:version,current_event_version:version,reason:args.p_reason,requires_administrator:!!needs,revision:next,review:null,applied:!needs,current:!!needs}];if(!needs)revision=next
  return{data:commitFail?null:{status:needs?'awaiting_administrator':'applied',request_id:request,version},error:commitFail?{code:'NETWORK'}:null}
 }
 if(name==='cancel_published_club_event'){assert.ok(leader());status='cancelled';version++;statuses=[{status:'cancelled',effective_at:at,notice:args.p_student_notice}];return{data:{event_id:event,status},error:null}}
 if(name==='freeze_club_event'){assert.ok(admin());freezeAt=at;deadline=revision.starts_at;status=status==='started'?'cancelled':'frozen';version++;statuses=[{status:'frozen',effective_at:at,notice:args.p_student_notice}];return{data:{event_id:event,status},error:null}}
 if(name==='reclaim_club_event_venue'){assert.ok(admin());assert.equal(args.p_reason,'Hall needed');assert.equal(status,'frozen');reclaimed=true;version++;return{data:{event_id:event,status},error:null}}
 if(name==='admin_cancel_published_club_event'){assert.ok(admin());assert.equal(args.p_reason,'University cancellation');status='cancelled';version++;return{data:{event_id:event,status},error:null}}
 if(name==='unfreeze_club_event'){assert.ok(admin());assert.equal(status,'frozen');freezeAt=null;deadline=null;status='active';version++;return{data:{event_id:event,status},error:null}}
 throw Error(name)
}
globalThis.__lifecycleAdmin=admin
globalThis.__lifecycleClient={rpc(name,args){calls.push({name,args});return{abortSignal(){return this},then(a,b){return payload(name,args).then(a,b)}}},from(table){assert.equal(table,'clubs');return{select(){return this},order(){return this},range(){return this},abortSignal(){return this},then(a,b){return Promise.resolve({data:[],error:null}).then(a,b)}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__lifecycleClient','/clubs/clubsApi.ts':'export const clubsPageSize=20;export async function getClubsAdminStatus(){return globalThis.__lifecycleAdmin()}'})
const {default:ManagePage}=await import(await compile('src/clubs/events/EventManagementPage.tsx'))
const {default:Page}=await import(await compile('src/clubs/events/EventLifecyclePage.tsx'))
const {default:Index}=await import(await compile('src/clubs/events/AdminEventLifecycleIndex.tsx'))
const {default:Inspection}=await import(await compile('src/clubs/events/AdminEventInspection.tsx'))
const host=document.createElement('div');document.body.append(host);let root,adminRoute=false,indexRoute=false,entry=null
const tree=()=>React.createElement(MemoryRouter,{initialEntries:[entry??(indexRoute?'/admin':adminRoute?`/admin/${event}/lifecycle?plan=${planId}`:`/clubs/${club}/events/${event}/lifecycle`)]},React.createElement(Routes,null,React.createElement(Route,{path:'/clubs/:clubId/events/:eventId/lifecycle',element:React.createElement(Page,{userId:account})}),React.createElement(Route,{path:'/clubs/:clubId/events/:eventId/manage',element:React.createElement(ManagePage,{userId:account})}),React.createElement(Route,{path:'/admin/:eventId/lifecycle',element:React.createElement(Page,{userId:account,administrator:true})}),React.createElement(Route,{path:'/admin',element:React.createElement(Index,{userId:account})}),React.createElement(Route,{path:'/clubs/admin/events',element:React.createElement(Inspection,{userId:account})}),React.createElement(Route,{path:'/clubs/admin/events/plans/:planId',element:React.createElement(Inspection,{userId:account})}),React.createElement(Route,{path:'/clubs/admin/events/:eventId/lifecycle',element:React.createElement(Page,{userId:account,administrator:true})})))
async function settle(){for(let i=0;i<5;i++)await act(async()=>{await new Promise(r=>setImmediate(r))})}
async function mount(adminMode=false,index=false){if(root)await act(async()=>root.unmount());adminRoute=adminMode;indexRoute=index;root=createRoot(host);await act(async()=>root.render(tree()));await settle()}
async function click(text){const button=[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')??b.textContent)===text);assert.ok(button,text);assert.ok(!button.disabled,text);await act(async()=>button.click());await settle()}
async function tab(label){
 const link=[...host.querySelectorAll('nav[aria-label="Event Management sections"] a')].find(a=>a.textContent===label)
 assert.ok(link,label);await act(async()=>link.click());await settle();assert.equal(host.querySelector('nav[aria-label="Event Management sections"] [aria-current="page"]').textContent,label)
}
async function input(label,value){const l=[...host.querySelectorAll('label')].find(l=>l.textContent.startsWith(label));assert.ok(l,label);const el=l.querySelector('input,textarea,select');const proto=el.tagName==='SELECT'?window.HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))});await settle()}
async function submit(){await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()}
for(const kind of ['student','officer','member','administrator']){reset();role=kind;await mount();assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));assert.ok(!host.querySelector('form'));assert.ok(!host.textContent.includes('Revise Published'))}
reset();await mount();for(const disclosure of host.querySelectorAll('.event-management-disclosure'))assert.equal(disclosure.open,false,'History starts collapsed');assert.ok(!host.querySelector('form'),'Revision editor starts closed');await act(async()=>host.querySelector('.event-management-disclosure summary').click());assert.equal(host.querySelector('.event-management-disclosure').open,true);
// Native confirmation focus refresh must not turn a valid photo snapshot into PHOTO_REVALIDATING.
reset();media=true;await mount();await click('Revise Published Arrangements');await input('Start date','2027-01-03T10:00');await input('End date','2027-01-03T12:00');await input('Revision reason','Time-only unchanged photos');focusOnConfirm=true;const beforeFocusRevision=calls.filter(c=>c.name==='revise_published_club_event').length;await submit();assert.equal(calls.filter(c=>c.name==='revise_published_club_event').length,beforeFocusRevision+1);assert.ok(!host.textContent.includes('PHOTO_REVALIDATING'));assert.ok(!calls.some(c=>c.name==='reserve_club_event_image'));
reset();media=true;photoReadFailure=true;await mount();await click('Revise Published Arrangements');await input('Revision reason','Denied photo snapshot');const beforePhotoFailure=calls.filter(c=>c.name==='revise_published_club_event').length;await submit();assert.equal(calls.filter(c=>c.name==='revise_published_club_event').length,beforePhotoFailure);const visibleAlerts=[...host.querySelectorAll('[role=alert]')].filter(n=>!n.closest('[hidden]'));assert.equal(visibleAlerts.length,1);assert.ok(visibleAlerts[0].textContent.includes('Event photos could not be verified'));assert.equal(visibleAlerts[0].textContent.split('No automatic retry was made.').length-1,1);assert.ok(visibleAlerts[0].querySelector('details').textContent.includes('PHOTO_NOT_READY'));photoReadFailure=false;await click('Reload Event State');assert.ok(!host.querySelector('form'));
reset();revision.starts_at='2027-01-02T02:00:37.123456Z';revision.ends_at='2027-01-02T04:00:38.654321Z';await mount();await click('Revise Published Arrangements');await input('Title','Precise schedule body edit');await input('Revision reason','Preserve original timestamps');await submit();const precise=calls.filter(c=>c.name==='revise_published_club_event').at(-1);assert.equal(precise.args.p_starts_at,'2027-01-02T02:00:37.123456Z');assert.equal(precise.args.p_ends_at,'2027-01-02T04:00:38.654321Z');
reset();await mount();await click('Revise Published Arrangements');await input('Title','Direct off-campus revision');await input('Revision reason','Improve description');await submit();assert.equal(revision.title,'Direct off-campus revision');assert.ok(host.textContent.includes('Supabase confirmed activation'));assert.ok(host.textContent.includes('Currently effective'))
reset();revision.campus_kind='on_campus';revision.venue_id=venueId;revision.external_location=null;await mount();await click('Revise Published Arrangements');await input('Title','Proposed on-campus title');await input('Revision reason','Revised title request');await submit();assert.equal(revision.title,'Effective Event');assert.ok(host.textContent.includes('Pending administrator review — not effective'));assert.ok(host.textContent.includes('Current arrangements and reservation remain effective'));assert.equal(history[0].revision.title,'Proposed on-campus title')
reset();status='frozen';freezeAt=at;deadline=starts;await mount();await click('Revise Published Arrangements');await input('Start date','2027-01-03T10:00');await input('End date','2027-01-03T12:00');await input('Revision reason','Request frozen reschedule');await submit();assert.equal(deadline,starts);assert.equal(revision.starts_at,starts);assert.equal(history[0].requires_administrator,true);assert.ok(!calls.filter(c=>c.name==='revise_published_club_event').at(-1).args.p_freeze_deadline)
reset();activity=true;await mount();await click('Revise Published Arrangements');await input('Informational MYR fee','20');await input('Revision reason','Try changing fixed fee');await submit();assert.equal(revision.fee_myr,5);assert.ok(host.textContent.includes('No automatic retry'))
reset();await mount();await click('Revise Published Arrangements');await input('Revision reason','Stale version');version++;const edits=calls.filter(c=>c.name==='revise_published_club_event').length;await submit();assert.equal(calls.filter(c=>c.name==='revise_published_club_event').length,edits);assert.ok(host.textContent.includes('changed'))
reset();status='started';await mount();assert.ok(!host.textContent.includes('Revise Published Arrangements'));await tab('Overview');await click('Cancel Published Event');await input('Cancellation reason','Cannot continue safely');await input('Student-facing notice','Event cancelled; contact organizers for external arrangements');confirm=false;const cancellations=calls.filter(c=>c.name==='cancel_published_club_event').length;await submit();assert.equal(calls.filter(c=>c.name==='cancel_published_club_event').length,cancellations);confirm=true;await submit();assert.equal(status,'cancelled');await tab('History');assert.ok(host.textContent.includes('Confirmed participants at cancellation'));assert.ok(host.textContent.includes('Pending invitees at cancellation'));assert.ok(host.textContent.includes('Confirmed Student'));assert.ok(host.textContent.includes('Invited Student'));assert.ok(host.textContent.includes('does not establish attendance or payment'))
for(const value of ['suspended','archived']){reset();clubStatus=value;await mount();assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));assert.ok(!host.querySelector('form'));assert.ok(!host.textContent.includes('Revise Published Arrangements'))}
reset();await mount(true);assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));isAdmin=true;role='member';await mount(true);assert.ok(!host.textContent.includes('Revise Published Arrangements'));await click('Freeze Event');await input('Private moderation reason','Review required');await input('Student-facing notice','Temporarily frozen');await submit();assert.equal(status,'frozen');assert.equal(deadline,starts);assert.ok(host.textContent.includes('Fixed freeze cancellation deadline'));assert.ok(host.textContent.includes('even if maintenance'));await click('Unfreeze Event');await input('Private moderation reason','Review cleared');await input('Student-facing notice','Event resumed');await submit();assert.equal(status,'active');assert.equal(deadline,null)
reset();isAdmin=true;status='frozen';freezeAt=at;deadline=starts;await mount(true);await click('Unfreeze Event');await input('Private moderation reason','Deadline race');await input('Student-facing notice','Attempt to resume');status='cancelled';const unfreezes=calls.filter(c=>c.name==='unfreeze_club_event').length;await submit();assert.equal(calls.filter(c=>c.name==='unfreeze_club_event').length,unfreezes);assert.ok(host.textContent.includes('No automatic retry'));assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent==='Unfreeze Event'));
reset();isAdmin=true;status='cancelled';freezeAt=at;deadline=starts;await mount(true);assert.ok(![...host.querySelectorAll('button')].some(b=>['Freeze Event','Unfreeze Event'].includes(b.textContent)));assert.ok(host.textContent.includes('Cancellation Snapshot'))
reset();isAdmin=true;await mount(true,true);assert.ok(host.querySelector(`a[href$="/lifecycle?plan=${planId}"]`));assert.equal(calls.filter(c=>c.name==='get_admin_club_events').at(-1).args.p_status,'published')
// Administrator status alone is required for this workspace, independently of club role.
for(const viewer of ['student','member','officer','leader']){reset();role=viewer;await mount(true);assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));assert.equal(host.querySelectorAll('#administrative-actions').length,0)}
reset();isAdmin=true;status='completed';entry='/clubs/admin/events';await mount(true);await act(async()=>new Promise(r=>setTimeout(r,310)));await settle();await input('Show Events','completed');await act(async()=>new Promise(r=>setTimeout(r,310)));await settle();assert.equal(calls.filter(c=>c.name==='get_admin_published_club_events').at(-1).args.p_category,'completed');assert.ok(host.textContent.includes('Completed'));assert.ok(host.textContent.includes('All non-cancelled Events'));assert.ok(host.querySelector('a[href$="reviews?tab=review-history"]'));entry=null;
// Native confirmation focus revalidation must preserve the mounted admin operation controller.
reset();isAdmin=true;role='member';entry=`/clubs/admin/events/plans/${planId}`;const beforeInspection=calls.length;await mount(true);assert.ok(host.textContent.includes('Lifecycle History'));assert.ok(host.textContent.includes('Event Revisions'));assert.ok(host.textContent.includes('Event Audit History'));await click('Freeze Event');await input('Private moderation reason','Confirmed fixture freeze');await input('Student-facing notice','Fixture frozen notice');focusOnConfirm=true;const freezeBeforeFocus=calls.filter(c=>c.name==='freeze_club_event').length;await submit();assert.equal(calls.filter(c=>c.name==='freeze_club_event').length,freezeBeforeFocus+1);assert.equal(status,'frozen');assert.equal(host.querySelectorAll('#administrative-actions').length,1);assert.ok(!calls.slice(beforeInspection).some(c=>c.name==='get_club_event_capabilities'));entry=null;
// Listing and legacy lifecycle URLs share a single management workspace and action anchor.
reset();isAdmin=true;role='member';status='frozen';freezeAt=at;deadline=starts;entry='/clubs/admin/events';await mount(true);await act(async()=>new Promise(r=>setTimeout(r,310)));await settle();
const titleLink=host.querySelector('a[aria-label="Event Details: Effective Event"]');assert.ok(titleLink);assert.equal(titleLink.getAttribute('href'),`/clubs/admin/events/plans/${planId}`);assert.ok(!host.textContent.includes('Manage Freeze/Unfreeze'));
await act(async()=>titleLink.click());await settle();const actions=host.querySelector('#administrative-actions');assert.ok(actions);assert.equal(actions.querySelectorAll('h3').length,1);assert.equal(actions.querySelectorAll('h4').length,2);assert.ok(actions.textContent.includes('Frozen'));assert.ok(actions.textContent.includes('Event Status'));assert.ok(actions.textContent.includes('Cancellation Request'));assert.equal(host.querySelectorAll('a[href*="/lifecycle?"]').length,0);assert.equal(host.querySelectorAll('h2').length,1);
const revisionSection=[...host.querySelectorAll('details')].find(s=>s.querySelector('summary')?.textContent==='Event Revisions');assert.ok(revisionSection);assert.equal(revisionSection.open,false);assert.ok(actions.compareDocumentPosition(revisionSection)&window.Node.DOCUMENT_POSITION_FOLLOWING);
await click('Unfreeze Event');assert.equal(host.querySelectorAll('form').length,1);await click('Close');assert.equal(host.querySelectorAll('form').length,0);assert.equal(status,'frozen');await click('Request Cancellation');assert.equal(host.querySelectorAll('form').length,1);await click('Cancel');assert.equal(host.querySelectorAll('form').length,0);
entry=`/admin/${event}/lifecycle?plan=${planId}#administrative-actions`;await mount(true);assert.equal(document.activeElement?.id,'administrative-actions');assert.equal(host.querySelectorAll('#administrative-actions').length,1);assert.ok(host.querySelector('button')&&host.textContent.includes('Unfreeze Event'));assert.equal(host.querySelectorAll('nav[aria-label="Event record sections"] a[href="#administrative-actions"]').length,1);entry=null;
reset();isAdmin=true;entry=`/admin/${event}/lifecycle#administrative-actions`;await mount(true);assert.equal(host.querySelectorAll('#administrative-actions').length,1);assert.equal(document.activeElement?.id,'administrative-actions');entry=null;
reset();isAdmin=true;entry=`/admin/${other}/lifecycle?plan=${planId}`;await mount(true);assert.equal(host.querySelectorAll('#administrative-actions').length,0);assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));entry=null;
reset();isAdmin=true;role='member';entry=`/clubs/admin/events/plans/${planId}`;await mount(true);await click('Freeze Event');const beforeRevoke=calls.filter(c=>c.name==='freeze_club_event').length;await input('Private moderation reason','Fixture revocation');await input('Student-facing notice','Fixture notice');isAdmin=false;await submit();assert.equal(calls.filter(c=>c.name==='freeze_club_event').length,beforeRevoke);assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));assert.equal(host.querySelector('.admin-event-summary'),null);assert.equal(host.querySelectorAll('form').length,0);entry=null;
reset();commitFail=true;await mount();await click('Revise Published Arrangements');await input('Title','Committed but response lost');await input('Revision reason','Network outcome');await submit();assert.equal(revision.title,'Committed but response lost');assert.equal(host.textContent.split('No automatic retry was made.').length-1,1);await click('Reload Event State');assert.ok(!host.querySelector('form'))
reset();await mount();await click('Revise Published Arrangements');hold=true;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));account=other;await act(async()=>root.render(tree()));await settle();hold=false;if(release)await act(async()=>release());await settle();assert.ok(!host.textContent.includes('PRIVATE EFFECTIVE'));assert.ok(!host.querySelector('form'))
reset();reclamationEnabled=true;isAdmin=true;role='member';status='frozen';freezeAt=at;deadline=starts;await mount(true)
await click('Reclaim Venue');assert.equal(host.querySelectorAll('form').length,1);assert.ok(!host.textContent.includes('Student-facing notice'))
await input('Private moderation reason','Hall needed');confirm=false;await submit();assert.ok(!calls.some(c=>c.name==='reclaim_club_event_venue'))
confirm=true;await submit();assert.equal(calls.filter(c=>c.name==='reclaim_club_event_venue').length,1)
assert.ok(host.textContent.includes('Venue Reassignment Required'));assert.ok(!host.textContent.includes('Unfreeze Event'))
await click('Cancel Event Immediately');assert.ok(host.textContent.includes('permanently cancels'));await input('Private moderation reason','University cancellation')
await submit();assert.equal(calls.filter(c=>c.name==='admin_cancel_published_club_event').length,1);assert.equal(status,'cancelled');assert.ok(!host.querySelector('form'))
reset();reclamationEnabled=true;reclaimed=true;status='frozen';freezeAt=at;deadline=starts;await mount()
assert.ok(host.textContent.includes('Hall needed'));assert.ok(host.textContent.includes('Reschedule Event'));await tab('Overview');assert.ok(host.textContent.includes('Cancel Published Event'))
assert.ok(![...host.querySelectorAll('button')].some(b=>['Reclaim Venue','Cancel Event Immediately'].includes(b.textContent)))
reset();entry=`/clubs/${club}/events/${event}/manage?from=needs_attention`;await mount()
assert.equal(host.querySelector('nav[aria-label="Event Management sections"] [aria-current="page"]').textContent,'Overview')
assert.ok(host.textContent.includes('PRIVATE EFFECTIVE BODY'));assert.ok(host.textContent.includes('Expected attendance'))
assert.equal([...host.querySelectorAll('a')].find(a=>a.textContent==='Back to My Club Events').getAttribute('href'),`/clubs/${club}/my-events?tab=needs_attention`)
await tab('Arrangements');assert.ok(host.textContent.includes('Currently effective arrangements'))
status='completed';entry=`/clubs/${club}/events/${event}/manage?from=history&tab=history`;await mount()
assert.equal(host.querySelector('nav[aria-label="Event Management sections"] [aria-current="page"]').textContent,'History')
assert.ok(host.textContent.includes('Revision History'));assert.ok(host.textContent.includes('Lifecycle History'))
assert.ok(!host.textContent.includes('Cancel Published Event'));assert.ok(!host.textContent.includes('Revise Published Arrangements'))
reset();executionEnabled=true;entry=`/clubs/${club}/events/${event}/manage`;await mount()
await click('Start Event');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()
assert.ok(host.querySelector('dialog'));assert.equal(calls.filter(c=>c.name==='control_club_event_execution').length,0)
await act(async()=>[...host.querySelectorAll('dialog button')].find(b=>b.textContent==='Start Event').click());await settle()
assert.ok(host.textContent.includes('Actual commencement'));assert.ok(host.textContent.includes('Attendance Not Tracked'))
await tab('Participation');await click('Close Registration');assert.ok(host.textContent.includes('Registration closed'))
assert.equal(calls.filter(c=>c.name==='control_club_event_execution').length,2)
await click('Reopen Registration');await tab('Attendance');await click('Enable Attendance');await tab('Participation')
const walkIn=[...host.querySelectorAll('details')].find(details=>details.querySelector('summary')?.textContent==='Register Walk-in Participant')
assert.ok(walkIn)
await act(async()=>walkIn.querySelector('summary').click())
await input('Find an eligible walk-in','Fixture')
await act(async()=>walkIn.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()
await click('Fixture Student')
assert.equal([...walkIn.querySelectorAll('button')].find(b=>b.textContent==='Register Participant').disabled,true)
const consent=[...walkIn.querySelectorAll('label')].find(label=>label.textContent.includes('explicitly asked')).querySelector('input')
const immediate=[...walkIn.querySelectorAll('label')].find(label=>label.textContent.includes('Mark as attended')).querySelector('input')
await act(async()=>consent.click());await act(async()=>immediate.click());await click('Register & Mark Attended')
assert.equal(calls.filter(call=>call.name==='register_club_event_walk_in').length,1)
await tab('Attendance')
assert.ok(host.textContent.includes('The full attendance roster is unavailable'))
assert.ok(host.textContent.includes('Attendance records may be partial'))
assert.ok(host.textContent.includes('Confirmed (includes walk-ins)'))
assert.ok(host.textContent.includes('Fixture Student'))
assert.equal(host.querySelector('form[aria-label="Walk-in search"]'),null)
assert.ok(!calls.some(c=>c.name==='search_club_event_execution_people' && !c.args.p_search))
await input('Find a registered participant','Fixture')
await act(async()=>host.querySelector('form[role=search]').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()
await click('Fixture StudentNo current check-in')
await click('Mark Attended')
assert.equal(checkedIn,true)
await click('Pause Attendance')
assert.ok(host.textContent.includes('Attendance paused'))
await input('Find a registered participant','Fixture')
await act(async()=>host.querySelector('form[role=search]').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()
await click('Fixture StudentChecked in')
await input('Correction reason','Recorded in error')
await click('Correct Check-in')
assert.equal(checkedIn,false)
await click('Enable Attendance')
assert.ok(host.textContent.includes('Attendance open'))
const attendanceRoute=`/clubs/${club}/events/${event}/manage?tab=attendance`
entry=attendanceRoute
status='active';awaitingStart=true;await mount()
assert.match(host.querySelector('.organizer-event-header').textContent,/Awaiting commencement/)
assert.match(host.querySelector('.event-attendance-state').textContent,/Available after commencement/)
assert.equal([...host.querySelectorAll('button')].some(b=>['Pause Attendance','Enable Attendance','Start Event'].includes(b.textContent)),false)
awaitingStart=false
for (const stage of ['active','frozen','completed','cancelled']) {
  status=stage;await mount()
  assert.ok(host.querySelector('.event-attendance'),stage)
  assert.ok(host.textContent.includes('Fixture Student'),stage)
  assert.ok(![...host.querySelectorAll('button')].some(b=>['Enable Attendance','Pause Attendance','Mark Attended','Start Event'].includes(b.textContent)),stage)
}
status='started';role='attendance';await mount()
assert.ok(host.querySelector('form[aria-label="Attendance search"]'))
assert.ok(!host.textContent.includes('Pause Attendance'))
rosterInstalled=true;await mount()
const roster=()=>host.querySelector('.event-attendance-roster-rows')
assert.equal(roster().children.length,20)
assert.match(roster().firstElementChild.textContent,/Walk-in.*Checked in/)
await act(async()=>host.querySelector('nav[aria-label="Attendance roster pages"] [aria-label="Next"]').click());await settle()
assert.equal(roster().children.length,1)
assert.match(roster().textContent,/Roster student 20/)
assert.ok(calls.findLast(c=>c.name==='get_club_event_attendance_roster').args.p_after)
await act(async()=>host.querySelector('[aria-label="Roster filters: All"]').click());await settle()
await click('Checked in')
assert.equal(roster().children.length,1)
assert.equal(calls.findLast(c=>c.name==='get_club_event_attendance_roster').args.p_after,null)
assert.ok(!roster().querySelector('button'),'Attendance-only Officers cannot correct existing check-ins')
role='walk-in';await act(async()=>window.dispatchEvent(new Event('focus')));await settle()
assert.equal(host.querySelector('form[aria-label="Attendance search"]'),null)
assert.match(host.textContent,/Attendance tools are unavailable/)
assert.equal(roster(),null)
assert.ok(!host.textContent.includes('Fixture Student'))
role='attendance';entry=`/clubs/${other}/events/${event}/manage?tab=attendance`;await mount()
assert.equal(host.querySelector('form[aria-label="Attendance search"]'),null)
assert.ok(!host.textContent.includes('Fixture Student'))

entry=null;
assert.ok(!calls.some(c=>c.name==='reconcile_club_event_lifecycles'),'Never invoke maintenance from the interface')
await act(async()=>root.unmount());assert.equal(timers.size,0)
console.log('PASS lifecycle roles, immutable pending/effective revisions, participation restrictions, ongoing cancellation/cohorts, freeze/unfreeze/deadlines, stale and uncertain writes, inactive clubs and private state (mocked RPCs)')
