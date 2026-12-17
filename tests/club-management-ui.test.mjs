import assert from 'node:assert/strict'
import React,{act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const n of ['window','document','Node','HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Event','MouseEvent','KeyboardEvent','FormData'])Object.defineProperty(globalThis,n,{value:n==='window'?window:window[n],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const club='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',member='33333333-3333-4333-8333-333333333333'
let role='leader',active=true,confirm=false,restricted=false,accepted=true,pending=true,mode='restricted',hasTerm=true
let joinPolicy,requestStatus,approvalPending=false
const calls=[];window.confirm=()=>confirm
const clubRead=()=>({id:club,name:'Example Club',description:'A club description.',status:active?'active':'suspended',leader_id:role==='leader'?user:'another-leader',leaderName:'Current Leader',created_at:'2026-01-01T00:00:00Z'})
const permission=()=>({manage_invitations:role==='leader'||role==='manager',manage_members:role==='leader'||role==='manager',can_post:role!=='member'})
const officerA='44444444-4444-4444-8444-444444444444',officerB='55555555-5555-4555-8555-555555555555',pendingId='66666666-6666-4666-8666-666666666666'
const clubFlags = new Map([[officerA, { manage_members: false, manage_invitations: false }], [officerB, { manage_members: true, manage_invitations: false }]])
const baseEvents = { attendance: false, walk_ins: false, proposal: false, invitations: false, withdrawal: false, removal: false }
const eventFlags = new Map([[officerA, {...baseEvents, attendance:true}], [officerB, {...baseEvents, proposal:true,invitations:true}]])
let rejectEventWrite=false
const officer=(status)=>({appointment_id:status==='accepted'?officerA:pendingId,student_uuid:member,full_name:'Officer Student',title:'Secretary',status,eligible_now:true,manage_invitations:false,manage_members:false,...(status==='accepted'?clubFlags.get(officerA):{}),appointed_at:'2026-12-01T00:00:00Z'})
globalThis.__managementClubs={clubsPageSize:20,getClub:async()=>clubRead(),getMyApplications:async()=>[{id:'application',name:'New Society',description:'Application description.',status:'rejected',submitted_at:'2026-11-01T00:00:00Z',reviewed_at:'2026-11-02T00:00:00Z',rejection_reason:'Clarify the purpose.'}],submitClubApplication:async(...args)=>calls.push(['application',...args]),withdrawClubApplication:async()=>null,dismissClubApplication:async()=>null,getActiveClubs:async(...args)=>{calls.push(['explore',args[0],args[2]]);return !args[2]||'example club'.includes(args[2].toLowerCase())?[clubRead()]:[]},getLedClubs:async()=>role==='leader'?[clubRead()]:[],getClubInactiveNotice:async()=>null}
globalThis.__managementMembership={getMembership:async()=>({settings:{mode,duration_months:12,fee_myr:0},term:role==='leader'||!hasTerm?null:{expires_at:'2027-12-01T00:00:00Z'},restricted}),getRestrictions:async()=>[{member_uuid:member,full_name:'Restricted Student',imposed_by_name:'Manager',can_lift:role==='leader'}],membershipAction:async(...args)=>calls.push(['membership',...args]),membershipError:()=> 'Permission denied.',saveSettings:async(...args)=>calls.push(['settings',...args]),getMyTerms:async()=>({terms:[],asOf:0}),searchClubMembers:async(...args)=>{calls.push(['search',...args.slice(0,3)]);return [{member_uuid:member,full_name:'Regular Student',position_label:'Member'}]}}
globalThis.__managementOfficers={getOfficerPermissions:async()=>permission(),permissionDescription:(invites,members)=>members?'Manage Members · Manage Invitations':invites?'Manage Invitations':'Posting permissions only',getManagedOfficers:async(id,status,page)=>{calls.push(['officers',status,page]);if(id!==club||role!=='leader')throw{code:'42501'};return status==='accepted'?[...(accepted?[officer(status)]:[]),{...officer(status),appointment_id:officerB,student_uuid:officerB,full_name:'Other Officer',title:'Coordinator',...clubFlags.get(officerB)}]:pending?[officer(status)]:[]},officerReadError:()=> 'Access denied.',getOfficerAppointments:async()=>[],respondToOfficer:async()=> 'accepted',getRoleDirectory:async(id,kind,latest,page,selected)=>{calls.push(['directory',kind,latest,page,selected]);return kind==='member'?[{member_uuid:member,full_name:'Regular Student',position_label:'Member',joined_at:'2026-11-01T00:00:00Z',role_kind:'member',can_remove:permission().manage_members}]:[]},requireOfficerPermission:async()=>{if(!permission().manage_members)throw{code:'42501'}},searchOfficerCandidates:async()=>[{member_uuid:member,full_name:'Regular Student',position_label:'Member',ambiguous_name:false}],appointOfficer:async(...args)=>calls.push(['appoint',...args]),updateOfficer:async(id,appointment,manage_invitations,manage_members)=>{if(id!==club||role!=='leader'||!clubFlags.has(appointment))throw{code:'42501'};calls.push(['permissions',id,appointment,manage_invitations,manage_members]);clubFlags.set(appointment,{manage_invitations,manage_members})},dismissOfficer:async(...args)=>{calls.push(['dismiss',...args]);if(args[1]===officerA)accepted=false;else if(args[1]===pendingId)pending=false}}
globalThis.__officerPermissionRpc={rpc(name,args){
  const respond=()=>{
    if (name==='get_club_event_capabilities') {
      const attendance=eventFlags.get(officerA).attendance
      return {data:{event_id:args.p_event_id,effective_status:'started',server_now:'2026-12-01T00:00:00Z',
        registration_id:null,registration_status:null,confirmed_registration_id:null,pending_invitation_id:null,
        pending_invitation_expires_at:null,invitation_milliseconds_remaining:null,is_current_leader:false,is_current_organizer:attendance,
        can_register:false,can_respond:false,can_withdraw:false,can_invite:false,can_view_participants:false,can_view_invitations:false,
        can_manage_participants:false,can_cancel_invitations:false,can_edit_arrangements:false,can_cancel_event:false}}
    }
    const {p_club_id,p_appointment_id}=args
    if (p_club_id!==club||role!=='leader'||!eventFlags.has(p_appointment_id)) return {error:{code:'42501'}}
    if (name==='get_club_event_officer_permissions') return {data:eventFlags.get(p_appointment_id)}
    assert.equal(name,'set_club_event_permission_flags')
    calls.push(['event-permissions',p_club_id,p_appointment_id])
    if (rejectEventWrite) return {error:{code:'PT409'}}
    eventFlags.set(p_appointment_id,Object.fromEntries(Object.keys(baseEvents).map(key=>[key,args['p_'+key]])))
    return {data:null}
  }
  return { abortSignal(){return this}, then(resolve,reject){return Promise.resolve(respond()).then(resolve,reject)} }
}}
const readLegacyMembership=globalThis.__managementMembership.getMembership
Object.assign(globalThis.__managementMembership,{
 getMembership:async()=>{const data=await readLegacyMembership();return {...data,settings:{...data.settings,policy:joinPolicy},requestStatus}},
 requestJoinApproval:async(...args)=>{calls.push(['join-request',...args]);requestStatus='pending'},
 getJoinApprovals:async()=>approvalPending?[{id:'fixture-request',recipient_name:'Requesting Student',created_at:'2026-12-01T00:00:00Z'}]:[],
 decideJoinApproval:async(...args)=>{calls.push(['join-decision',...args]);approvalPending=false},
})
const compile=frontendLoader({
 '/lib/supabase.ts':'export const supabase=globalThis.__officerPermissionRpc',
 '/clubs/clubsApi.ts':'export const {clubsPageSize,getClub,getMyApplications,submitClubApplication,withdrawClubApplication,dismissClubApplication,getActiveClubs,getLedClubs,getClubInactiveNotice}=globalThis.__managementClubs',
 '/clubs/membershipApi.ts':`export const {getMembership,getRestrictions,membershipAction,membershipError,saveSettings,getMyTerms,searchClubMembers,requestJoinApproval,getJoinApprovals,decideJoinApproval}=globalThis.__managementMembership;
 export const joinPoliciesEnabled=true, joinPolicyLabels={request_approval:'Membership request',officer_approval:'Officer invitation with Leader approval',leader_only:'Leader-only invitation'};`,
 '/clubs/officersApi.ts':'export const {getOfficerPermissions,permissionDescription,getManagedOfficers,officerReadError,getOfficerAppointments,respondToOfficer,getRoleDirectory,requireOfficerPermission,searchOfficerCandidates,appointOfficer,updateOfficer,dismissOfficer}=globalThis.__managementOfficers',
 '/clubs/ClubPosts.tsx':'export function PostsFeed(){return null}',
 '/clubs/events/EventDiscoveryPage.tsx':'export default function Discovery(){return null}',
 '/clubs/ClubInvitations.tsx':'export function ManageInvitations(){return null}',
})
const {default:Officers}=await import(await compile('src/clubs/ClubOfficers.tsx'))
const {getEventCapabilities}=await import(await compile('src/clubs/events/eventParticipationApi.ts'))
const {hasEventManagementAccess}=await import(await compile('src/clubs/events/eventActions.ts'))
const {getExecutionOfficerPermissions}=await import(await compile('src/clubs/events/eventExecutionApi.ts'))
const {default:Members}=await import(await compile('src/clubs/ClubMembers.tsx'))
const {default:ManagementPage}=await import(await compile('src/clubs/ClubManagementPages.tsx'))
const {ClubMembership,SettingsForm}=await import(await compile('src/clubs/ClubMembership.tsx'))
const {ClubApplications,ExploreClubs,MyClubs}=await import(await compile('src/clubs/ClubStudentPages.tsx'))
const host=document.createElement('div');document.body.append(host);let root
const button=label=>[...host.querySelectorAll('button')].find(el=>(el.getAttribute('aria-label')??el.textContent)===label)
async function settle(){for(let i=0;i<5;i++)await act(async()=>new Promise(r=>setImmediate(r)))}
async function mount(child){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[`/clubs/${club}/members`]},React.createElement(Routes,null,React.createElement(Route,{path:'/clubs/:clubId/*',element:React.createElement(Routes,null,React.createElement(Route,{path:'members/:memberId',element:child}),React.createElement(Route,{path:'*',element:child}))})))));await settle()}
async function click(el){assert.ok(el);await act(async()=>el.click());await settle()}
async function value(el,text){await act(async()=>{const proto=el.tagName==='SELECT'?window.HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,text);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))});await settle()}
await mount(React.createElement(Officers,{userId:user}));assert.ok(host.textContent.includes('Current Officers'));assert.ok(host.textContent.includes('Pending Officer Invitations'));const summary=host.querySelector('summary');await click(summary);await act(async()=>summary.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(host.querySelector('details').open,false);assert.equal(document.activeElement,summary)
await click(summary)
await act(async()=>document.body.dispatchEvent(new Event('pointerdown',{bubbles:true})))
assert.equal(host.querySelector('details').open,false)
const officerMenu = name => host.querySelector('summary[aria-label="Officer actions for '+name+'"]')
const editOfficer=async(name)=>{
  await click(officerMenu(name))
  const row=officerMenu(name).closest('.clubs-officer-item')
  await click([...row.querySelectorAll('button')].find(el=>el.textContent==='Edit permissions'))
  assert.match(host.querySelector('.officer-permission-editor h3').textContent,new RegExp(name))
}
const field = label => [...host.querySelectorAll('.officer-permission-editor label')].find(el=>el.textContent.trim()===label)?.querySelector('input')
const save=async()=>{await click(button('Save changes'));await click(button('Confirm changes'))}
await editOfficer('Officer Student')
assert.ok(field('Manage Attendance').checked)
assert.equal(field('Propose Events').checked,false)
assert.equal(hasEventManagementAccess(await getEventCapabilities(club)),true)
assert.match(host.querySelector('.officer-permission-editor').textContent,/Secretary/)
await click(button('Cancel'))
assert.equal(host.querySelector('.officer-permission-editor'),null)
assert.equal(document.activeElement,officerMenu('Officer Student'))
assert.ok(!calls.some(c=>c[0]==='permissions'||c[0]==='event-permissions'))
await editOfficer('Officer Student')
await click(field('Manage Members'))
assert.ok(field('Manage Invitations').checked && field('Manage Invitations').disabled)
await click(field('Manage Attendance'))
await click(button('Save changes'))
assert.ok(!calls.some(c=>c[0]==='permissions'||c[0]==='event-permissions'))
await click(button('Confirm changes'))
assert.deepEqual(calls.filter(c=>c[0].endsWith('permissions')).map(c=>c[2]),[officerA,officerA])
assert.equal(eventFlags.get(officerA).attendance,false)
assert.equal(hasEventManagementAccess(await getEventCapabilities(club)),false)
assert.equal(clubFlags.get(officerA).manage_members,true)
assert.deepEqual(eventFlags.get(officerB),{...baseEvents,proposal:true,invitations:true})
assert.deepEqual(clubFlags.get(officerB),{manage_members:true,manage_invitations:false})
await click(button('Refresh officers'))
await editOfficer('Other Officer')
assert.equal(field('Manage Attendance').checked,false)
assert.ok(field('Propose Events').checked && field('Invite Event Participants').checked)
await click(button('Cancel'))
await editOfficer('Officer Student')
assert.equal(field('Manage Attendance').checked,false)
assert.equal(field('Propose Events').checked,false)
assert.ok(field('Manage Members').checked)
await click(field('Manage Members'))
await click(field('Manage Attendance'))
rejectEventWrite=true
await save()
assert.match(host.querySelector('.officer-permission-editor [role=alert]').textContent,/Club permissions were saved. Event changes could not be confirmed./)
assert.equal(field('Manage Members').checked,false)
assert.equal(field('Manage Attendance').checked,false)
rejectEventWrite=false
await click(field('Manage Attendance'))
eventFlags.set(officerA,{...eventFlags.get(officerA),walk_ins:true})
const writesBeforeStale=calls.filter(c=>c[0]==='event-permissions').length
await save()
assert.match(host.querySelector('.officer-permission-editor [role=alert]').textContent,/changed while you were editing/)
assert.equal(calls.filter(c=>c[0]==='event-permissions').length,writesBeforeStale)
assert.equal(field('Register Walk-in Participants').checked,true)
assert.equal(field('Manage Attendance').checked,false)
await click(button('Cancel'))
await click(button('Dismiss Officer'));assert.ok(host.querySelector('dialog[open]').textContent.includes('Officer Student'));assert.ok(!calls.some(c=>c[0]==='dismiss'));await click(button('Cancel'));confirm=true;await click(button('Cancel Appointment'));assert.ok(!calls.some(c=>c[0]==='dismiss'));await click(button('Confirm Cancel Appointment'));assert.ok(calls.some(c=>c[0]==='dismiss'));assert.ok(host.textContent.includes('No pending officer invitations.'));await click(button('Dismiss Officer'));assert.ok(host.querySelector('dialog[open]').textContent.includes('Club membership will continue'));await click(button('Confirm Remove Officer'));assert.ok(calls.some(c=>c[0]==='dismiss'&&c[2]===officerA));assert.ok(!calls.some(c=>c[0]==='membership'))
await click(button('Appoint Officer'));await value(host.querySelector('input[type=search]'),'Reg');await act(async()=>new Promise(r=>setTimeout(r,290)));await settle();await click([...host.querySelectorAll('button')].find(el=>el.textContent==='Regular Student · Member'));await value(host.querySelector('input[name=title]'),'Treasurer');await click(button('Send appointment invitation'));assert.ok(calls.some(c=>c[0]==='appoint'));assert.equal(host.querySelector('input[name=title]'),null)
role='officer';await mount(React.createElement(Officers,{userId:user}));assert.equal(host.querySelector('summary'),null)
await assert.rejects(getExecutionOfficerPermissions(club,officerA,new AbortController().signal),{code:'42501'})
role='member';await mount(React.createElement(Officers,{userId:user}));assert.ok(host.querySelector('[role=alert]'));assert.equal(host.querySelector('summary'),null)
role='leader'
await assert.rejects(getExecutionOfficerPermissions(officerB,officerA,new AbortController().signal),{code:'42501'})
role='member'
await mount(React.createElement(Members,{userId:user}));assert.ok(host.textContent.includes('Regular Student'));assert.equal(button('Remove Regular Student'),undefined);assert.equal(button('Rejoin Restrictions'),undefined);assert.ok(!host.textContent.includes(member));await click(button('Search members'));assert.equal(document.activeElement,host.querySelector('input[type=search]'));await value(host.querySelector('input[type=search]'),'Reg');await act(async()=>new Promise(r=>setTimeout(r,290)));await settle();assert.ok(calls.some(c=>c[0]==='search'));await act(async()=>host.querySelector('input[type=search]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(document.activeElement,button('Search members'));assert.equal(button('Search members').getAttribute('aria-expanded'),'false');await click(host.querySelector('summary[aria-label="Sort members"]'));await click(button('Earliest Joined First'));assert.ok(calls.some(c=>c[0]==='directory'&&c[2]===false))
assert.equal(host.querySelector('.clubs-member-list time'),null);const openMemberMenu=()=>click(host.querySelector('summary[aria-label="Actions for Regular Student"]'));await openMemberMenu();await click([...host.querySelectorAll('a')].find(a=>a.textContent==='View Details'));assert.ok(host.querySelector('[aria-label="Member details"]').textContent.includes('Joined'));assert.ok(calls.some(c=>c[0]==='directory'&&c[4]===member));assert.equal(button('Remove Regular Student'),undefined)
role='leader';await mount(React.createElement(Members,{userId:user}));confirm=false;await openMemberMenu();await click(button('Remove Regular Student'));assert.ok(host.querySelector('dialog[open]').textContent.includes('Regular Student'));assert.equal(document.activeElement,button('Cancel'));assert.ok(!calls.some(c=>c[0]==='membership'));await click(button('Cancel'));assert.ok(!calls.some(c=>c[0]==='membership'));confirm=true;await openMemberMenu();await click(button('Remove Regular Student'));await click(button('Confirm Remove Member'));assert.ok(calls.some(c=>c[1]==='remove_club_member'));await click(button('Rejoin Restrictions'));await click(button('Lift restriction'));assert.ok(!calls.some(c=>c[1]==='lift_club_rejoin_restriction'));assert.ok(host.querySelector('dialog[open]').textContent.includes('Restricted Student'));await click(button('Cancel'));assert.ok(!calls.some(c=>c[1]==='lift_club_rejoin_restriction'));await click(button('Lift restriction'));await click(button('Confirm Lift Restriction'));assert.ok(calls.some(c=>c[1]==='lift_club_rejoin_restriction'))
role='member';await mount(React.createElement(ClubMembership,{club:clubRead(),userId:user,isLeader:false}));assert.ok(host.querySelector(`a[href="/clubs/${club}/members"]`));assert.equal(host.querySelector(`a[href="/clubs/${club}/officers"]`),null);assert.equal(host.querySelector('.club-management-link-group'),null)
mode='open';hasTerm=false;await mount(React.createElement(ClubMembership,{club:clubRead(),userId:user,isLeader:false}));await click(button('Join Club'));assert.ok(calls.some(c=>c[1]==='join_open_club'));hasTerm=true;await mount(React.createElement(ClubMembership,{club:clubRead(),userId:user,isLeader:false}));await click(button('Leave Club'));assert.ok(calls.some(c=>c[1]==='leave_club'));mode='restricted'
role='leader';await mount(React.createElement(ClubMembership,{club:clubRead(),userId:user,isLeader:true}));assert.ok(host.querySelector(`a[href="/clubs/${club}/members"]`));assert.equal(host.querySelector('.club-management-link-group'),null)
let saved;await mount(React.createElement(SettingsForm,{settings:{mode:'restricted',duration_months:12,fee_myr:0},busy:false,save:value=>saved=value,cancel(){}}));await value(host.querySelector('[name=duration]'),'6');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(saved.duration_months,6)
await mount(React.createElement(ManagementPage,{userId:user,kind:'settings'}));await value(host.querySelector('[name=duration]'),'8');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();assert.ok(!calls.some(c=>c[0]==='settings'));await click(button('Cancel'));assert.ok(!calls.some(c=>c[0]==='settings'));await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();await click(button('Save Membership Settings'));assert.ok(calls.some(c=>c[0]==='settings'))
await mount(React.createElement(ClubApplications,{userId:user}));assert.ok(host.textContent.includes('Clarify the purpose.'));await value(host.querySelector('[name=name]'),'A');await value(host.querySelector('[name=description]'),'short');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(host.querySelector('[name=name]').getAttribute('aria-invalid'),'true');await value(host.querySelector('[name=name]'),'New Society');await value(host.querySelector('[name=description]'),'A clear application description.');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();assert.ok(calls.some(c=>c[0]==='application'))
await mount(React.createElement(ExploreClubs));await act(async()=>new Promise(r=>setTimeout(r,290)));await settle();assert.ok(host.textContent.includes('Example Club'));assert.equal(host.querySelector('input[type=search]'),null);await click(button('Search clubs by name'));await value(host.querySelector('input[type=search]'),'Example');await act(async()=>new Promise(r=>setTimeout(r,290)));await settle();assert.ok(calls.some(c=>c[0]==='explore'&&c[2]==='Example'));assert.equal(host.querySelector('nav[aria-label="Page navigation"]'),null)
await mount(React.createElement(MyClubs,{userId:user}));await act(async()=>new Promise(r=>setTimeout(r,290)));await settle();assert.ok(host.textContent.includes('Club Leader'));assert.ok(host.querySelector(`a[href="/clubs/${club}"]`))
const {useConfirmation}=await import(await compile('src/ui/useConfirmation.tsx'))
let writes=0,release
function Probe(){const c=useConfirmation();const[show,setShow]=React.useState(true);return React.createElement('section',{'aria-label':'Confirmation test'},show&&React.createElement('button',{onClick:()=>void c.confirm({title:'Remove member',description:'Target Student loses membership.',confirmLabel:'Confirm Remove Member',destructive:true},()=>{setShow(false);writes++;return new Promise(resolve=>{release=resolve})})},'Open confirmation'),c.dialog)}
await mount(React.createElement(Probe));button('Open confirmation').focus();await click(button('Open confirmation'));assert.equal(document.activeElement,button('Cancel'));await act(async()=>button('Cancel').dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true})));assert.equal(document.activeElement,button('Confirm Remove Member'));await act(async()=>button('Confirm Remove Member').dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true})));assert.equal(document.activeElement,button('Cancel'));await act(async()=>button('Cancel').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await settle();assert.equal(writes,0);assert.equal(host.querySelector('dialog'),null);assert.equal(document.activeElement,button('Open confirmation'))
await click(button('Open confirmation'));await click(host.querySelector('dialog'));assert.equal(writes,0);assert.equal(host.querySelector('dialog'),null)
await click(button('Open confirmation'));await click(button('Confirm Remove Member'));assert.equal(writes,1);assert.equal(button('Cancel').disabled,true);assert.equal(button('Processing…').disabled,true);await act(async()=>button('Processing…').dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(writes,1);await act(async()=>host.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.ok(host.querySelector('dialog'));await act(async()=>release());await settle();assert.equal(host.querySelector('dialog'),null);assert.equal(document.activeElement,host.querySelector('section[aria-label="Confirmation test"]'))
role='leader';await mount(React.createElement(Members,{userId:user}));await openMemberMenu();await click(button('Remove Regular Student'));const beforeDenied=calls.filter(c=>c[1]==='remove_club_member').length;role='member';await click(button('Confirm Remove Member'));assert.equal(calls.filter(c=>c[1]==='remove_club_member').length,beforeDenied);assert.ok(host.querySelector('[role=alert]').textContent.includes('Permission denied'))
active=false;await mount(React.createElement(Members,{userId:user}));assert.equal(host.querySelector('.clubs-member-list'),null)
active=true;joinPolicy='request_approval';hasTerm=false;role='member'
await mount(React.createElement(ClubMembership,{club:clubRead(),userId:user,isLeader:false}))
await click(button('Request membership'))
assert.deepEqual(calls.find(c=>c[0]==='join-request'),['join-request',club])
assert.match(host.textContent,/Awaiting Leader approval/)
assert.equal(button('Request membership'),undefined)
role='manager';approvalPending=true
await mount(React.createElement(ManagementPage,{userId:user,kind:'invitations'}))
assert.equal(host.querySelector('[aria-label="Membership approvals"]'),null)
role='leader'
const originalError = console.error
const duplicateKeys = []
try {
  console.error = (...args) => {
    if (String(args[0]).includes('same key')) duplicateKeys.push(args[1])
    originalError(...args)
  }
  await mount(React.createElement(ManagementPage,{userId:user,kind:'invitations'}))
} finally { console.error = originalError }
assert.deepEqual(duplicateKeys, [], 'Approval and invitation sections have distinct identities for the same policy')
assert.match(host.querySelector('[aria-label="Membership approvals"]').textContent,/Requesting Student/)
await click(button('Decline'));await click(button('Cancel'))
assert.ok(!calls.some(c=>c[0]==='join-decision'))
await click(button('Approve and invite'))
assert.deepEqual(calls.find(c=>c[0]==='join-decision'),['join-decision',club,'fixture-request',true])
assert.match(host.textContent,/Invitation sent/)
await act(async()=>root.unmount());await window.happyDOM.abort()
console.log('PASS club management menu/focus, officer permissions/appointment/cancellation, member search/sort/removal/restrictions, role navigation, settings, application validation/history and inactive denial (mocked APIs)')
