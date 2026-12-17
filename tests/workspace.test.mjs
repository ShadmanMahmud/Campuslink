import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import React, { act } from 'react'
import { Window } from 'happy-dom'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
const systemTheme=new window.EventTarget()
systemTheme.matches=false
window.matchMedia=()=>systemTheme
for(const name of ['window','document','HTMLElement','HTMLSelectElement','Event','MouseEvent','CustomEvent','KeyboardEvent','PointerEvent'])Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
globalThis.__workspaceReact=React
const {createRoot}=await import('react-dom/client')
const admin='11111111-1111-4111-8111-111111111111',student='22222222-2222-4222-8222-222222222222',otherAdmin='33333333-3333-4333-8333-333333333333'
const sessionFor=id=>({user:{id,email:'student@sd.taylors.edu.my',email_confirmed_at:'2026-11-28T00:00:00Z'}})
let session=sessionFor(admin),hold=false,error=false,roles=new Set([admin,otherAdmin]),path,go
const profileReads=[]
let incompleteProfile = false
const names=new Map([[admin,'Maya Chen'],[student,'Aisha Tan'],[otherAdmin,null]])
const pending=[],calls=[],listeners=new Set(),intervals=new Map();let timer=0
window.setInterval=fn=>{intervals.set(++timer,fn);return timer};window.clearInterval=id=>intervals.delete(id)
function auth(next,event='SIGNED_IN'){session=next;for(const listener of listeners)listener(event,next)}
globalThis.__workspaceClient={
 storage:{from(){return {}}},
 auth:{onAuthStateChange(fn){listeners.add(fn);queueMicrotask(()=>fn('INITIAL_SESSION',session));return{data:{subscription:{unsubscribe(){listeners.delete(fn)}}}}},async signOut(){calls.push('signOut');auth(null,'SIGNED_OUT');return{error:null}}},
 from(table){assert.equal(table,'profiles');return{
   select(fields){assert.ok(['full_name','full_name, course'].includes(fields));this.completion=fields.includes(',');return this},
   eq(field,id){assert.equal(field,'id');assert.equal(id,session?.user.id);profileReads.push(id);this.id=id;return this},
   abortSignal(signal){assert.ok(signal);return this},
   async maybeSingle(){return{data:{full_name:this.completion ? names.get(this.id) ?? 'Fixture Student' : names.get(this.id),course:incompleteProfile ? '   ' : 'Computer Science'},error:null}}
 }},
 rpc(name){calls.push(name);const owner=session?.user.id;const run=async()=>{if(hold)await new Promise(resolve=>pending.push(resolve));return{data:error?null:roles.has(owner),error:error?{code:'42501',message:'SECRET SQL DETAILS'}:null}};return{abortSignal(){return this},then(a,b){
   if(name==='campuslink_student_domains')return Promise.resolve({data:['sd.taylors.edu.my'],error:null}).then(a,b)
   if(name==='campuslink_message_inbox')return Promise.resolve({data:{threads:[],unread:false},error:null}).then(a,b)
   if(['list_academic_modules','list_academic_questions'].includes(name))return Promise.resolve({data:[],error:null}).then(a,b)
   if(name==='forum_safety_status')return Promise.resolve({data:{restricted:false,expires_at:null},error:null}).then(a,b)
   if(name==='get_admin_published_club_events'||name==='get_admin_club_event_review_queue')return Promise.resolve({data:roles.has(owner)?[]:null,error:roles.has(owner)?null:{code:'42501'}}).then(a,b)
   assert.equal(name,'get_my_clubs_admin_status');return run().then(a,b)
 }}}
}
const stub=title=>`export default function Page(){return globalThis.__workspaceReact.createElement('h2',null,${JSON.stringify(title)})}`
const compile=frontendLoader({
 '/lib/supabase.ts':'export const supabase=globalThis.__workspaceClient',
 '/auth/AuthPage.tsx':`export default function Auth({mode}){return globalThis.__workspaceReact.createElement('h2',null,mode==='login'?'Log in':'Sign up')}`,
 '/profile/StudentHome.tsx': stub('Student Home'), '/profile/ProfilePage.tsx':stub('Profile'),'/marketplace/Marketplace.tsx':stub('Marketplace'),
 '/profile/CompleteProfile.tsx':stub('Complete your profile'),
 '/clubs/events/ActivityHub.tsx':stub('Campus Activity'),
 '/clubs/ClubsAdmin.tsx':stub('Club Applications & Management'),
 '/clubs/events/AdminEventReviews.tsx':stub('Event Approval Reviews'),
 '/clubs/events/AdminEventInspection.tsx':stub('Event Inspection'),
 '/clubs/events/AdminEventVenues.tsx':stub('University Venues'),
 '/clubs/events/AdminAnnouncements.tsx':stub('Announcement Moderation'),
 '/clubs/events/EventLifecyclePage.tsx':stub('Event Lifecycle'),
 '/clubs/ClubStudentPages.tsx':['ExploreClubs','MyClubs','ClubApplications','ClubDetails'].map(name=>`export function ${name}(){return globalThis.__workspaceReact.createElement('h2',null,'${name}')}`).join('\n'),
 '/clubs/ClubInvitations.tsx':`export function MyInvitations(){return globalThis.__workspaceReact.createElement('h2',null,'My Invitations')}export function PendingInvitations(){return null}export function ManageInvitations(){return null}`,
 '/clubs/events/StudentEventLists.tsx':`export function MyEventsPage(){return globalThis.__workspaceReact.createElement('h2',null,'My Events')}export function EventUpdatesPage(){return null}`,
})
const {default:App}=await import(await compile('src/App.tsx'))
const preferences=await import(await compile('src/workspaces/workspacePreference.ts'))
const host=document.createElement('div');document.body.append(host);let root
function Location(){const location=useLocation(),navigate=useNavigate();React.useEffect(()=>{path=location.pathname;go=navigate},[location.pathname,navigate]);return null}
async function settle(){for(let i=0;i<7;i++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))})}
async function mount(url='/',next=sessionFor(admin)){
 if(root)await act(async()=>root.unmount());session=next;root=createRoot(host)
 await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[url]},React.createElement(Location),React.createElement(App))));await settle()
}
async function visit(url){await act(async()=>go(url));await settle()}
async function button(text){const el=[...host.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(el,text);await act(async()=>el.click());await settle()}
async function choose(value){if(!account().open)await openAccount();const select=host.querySelector('.workspace-selector select');assert.ok(select,'authorized workspace selector');await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set.call(select,value);select.dispatchEvent(new Event('change',{bubbles:true}))});await settle()}
const heading=text=>[...host.querySelectorAll('h1,h2')].some(el=>el.textContent===text)
const adminNav=()=>host.querySelector('nav[aria-label="Administrator tools"]')
const studentNav=()=>host.querySelector('nav[aria-label="Campus sections"]')
const overview=()=>host.querySelector('section[aria-label="Administration overview"]')

await mount('/clubs');assert.ok(studentNav());assert.equal(adminNav(),null);assert.ok(!host.querySelector('a[href="/clubs/admin"]'),'Student navigation has no administration links');assert.equal(host.querySelector('.workspace-selector select').value,'student');assert.equal(host.querySelector('.workspace-avatar').textContent,'MC')
assert.ok(host.querySelector('.workspace-selector').textContent.includes('Workspace'));assert.deepEqual([...host.querySelectorAll('.workspace-selector option')].map(x=>x.textContent),['Student Mode','Administrator Mode'])
await choose('administrator');assert.equal(path,'/clubs/admin');assert.ok(overview());assert.ok(heading('University Administration'));assert.equal(studentNav(),null);assert.equal(host.querySelector('nav[aria-label="Clubs and Societies"]'),null);assert.equal(host.querySelectorAll('nav[aria-label="Administrator tools"]').length,1);assert.equal(adminNav().querySelectorAll('a').length,12);assert.equal(preferences.readWorkspacePreference(admin),'administrator');assert.equal(host.querySelectorAll('.workspace-selector select').length,1);assert.ok(![...host.querySelectorAll('button')].some(b=>b.textContent.includes('Student Mode')));assert.ok(overview().querySelector('.admin-quick'));assert.ok(host.querySelector('.workspace-admin-identity'));assert.equal(adminNav().querySelectorAll('[aria-disabled=true]').length,0);assert.equal(host.querySelectorAll('h1').length,1);assert.deepEqual([...adminNav().querySelectorAll('a')].map(a=>a.textContent),['Overview','Students','Clubs & Societies','Events','Venues','Marketplace','Academic Forums','Messages','Reports & Moderation','Club Post Moderation','Announcements','Audit Logs'])
for(const [url,title]of [['/clubs/admin/clubs','Club Applications & Management'],['/clubs/admin/events/reviews','Event Approval Reviews'],['/clubs/admin/events','Event Inspection'],['/clubs/admin/event-venues','University Venues'],['/clubs/admin/announcements','Announcement Moderation']]){
 await visit(url);assert.ok(heading(title),url);assert.equal(studentNav(),null);assert.equal(adminNav().querySelectorAll('a[aria-current="page"]').length,1)
}
for(const url of ['/CLUBS/ADMIN/EVENTS','/clubs/%61dmin/events/']){await visit(url);assert.ok(adminNav());assert.equal(studentNav(),null);assert.ok(heading('Event Inspection'));assert.equal(adminNav().querySelectorAll('a[aria-current="page"]').length,1)}
await visit('/clubs/admin/announcements');
await visit('/clubs/admin#manage-clubs');assert.equal(path,'/clubs/admin/clubs');assert.ok(heading('Club Applications & Management'),'Legacy management anchor preserves the existing management route');await visit('/clubs/admin/announcements');
await choose('student');assert.equal(path,'/');assert.ok(studentNav());assert.equal(adminNav(),null);assert.equal(preferences.readWorkspacePreference(admin),'student')
await act(async()=>go(-1));await settle();assert.equal(path,'/clubs/admin/announcements');assert.ok(adminNav());await act(async()=>go(1));await settle();assert.equal(path,'/');assert.ok(studentNav())

// Preference restoration is account-scoped, authorization-gated and only for /.
preferences.saveWorkspacePreference(admin,'administrator');await mount('/');assert.equal(path,'/clubs/admin');assert.ok(adminNav())
preferences.saveWorkspacePreference(admin,'administrator');await mount('/marketplace');assert.equal(path,'/marketplace');assert.ok(heading('Marketplace'));assert.ok(studentNav())
preferences.saveWorkspacePreference(student,'administrator');await mount('/',sessionFor(student));assert.equal(path,'/');assert.equal(host.querySelector('.workspace-selector'),null);assert.equal(adminNav(),null)
await visit('/clubs/admin/events');assert.ok(host.textContent.includes('only to CampusLink administrators'));assert.ok(!heading('Event Inspection'));assert.equal(adminNav(),null)
// Refresh/deep-link enters the administration layout only after verification.
hold=true;await mount('/clubs/admin/events/plans/44444444-4444-4444-8444-444444444444');assert.ok(host.textContent.includes('Checking administrator access'));assert.equal(adminNav(),null);assert.ok(!heading('Event Inspection'))
hold=false;for(const resolve of pending.splice(0))resolve();await settle();assert.ok(heading('Event Inspection'));assert.ok(adminNav());assert.equal(studentNav(),null)

// Real auth event, not a local workspace mode, clears the old account tree.
await act(async()=>auth(sessionFor(student)));await settle();assert.ok(!heading('Event Inspection'));assert.equal(adminNav(),null);assert.equal(host.querySelector('.workspace-selector'),null)
await visit('/profile');assert.ok(heading('Profile'));await visit('/clubs/my-events');assert.ok(heading('My Events'));await visit('/clubs/invitations');assert.ok(heading('My Invitations'));assert.ok(studentNav())
await mount('/clubs/admin',sessionFor(otherAdmin));assert.ok(adminNav());assert.equal(preferences.readWorkspacePreference(otherAdmin),'administrator');assert.ok(host.querySelector('.workspace-avatar svg'));await act(async()=>host.querySelector('.workspace-account summary').click());await button('Log out');assert.equal(path,'/login');assert.equal(adminNav(),null);assert.equal(host.querySelector('.workspace-selector'),null);assert.equal(preferences.readWorkspacePreference(otherAdmin),'student');assert.equal(host.querySelector('.cl-toast [role=status]').textContent.trim(),'Signed out.');await act(async()=>host.querySelector('[aria-label="Dismiss notification"]').click());assert.equal(host.querySelector('.cl-toast'),null)

await mount('/clubs/admin',sessionFor(admin));roles.delete(admin);await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.equal(adminNav(),null);assert.ok(!overview());assert.equal(preferences.readWorkspacePreference(admin),'student')
roles.add(admin);await button('Recheck access');assert.ok(overview());roles.delete(admin);await act(async()=>auth(sessionFor(admin),'TOKEN_REFRESHED'));await settle();assert.equal(adminNav(),null,'A same-account authentication refresh rechecks platform privileges');roles.add(admin);await button('Recheck access');assert.ok(adminNav())
// Existing administrator readers broadcast confirmed access loss. It is latched
// until retry, so a missing/inaccessible record cannot cause remount loops.
const before=calls.length;await act(async()=>window.dispatchEvent(new CustomEvent('campuslink:admin-event-access-lost',{detail:admin})));await settle();assert.equal(adminNav(),null);assert.ok(!overview());await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.equal(adminNav(),null);assert.ok(calls.length-before<8);await button('Recheck access');assert.ok(adminNav())
error=true;await visit('/clubs/admin/events');assert.equal(adminNav(),null);assert.ok(host.textContent.includes('Could not verify administrator access'));assert.ok(!host.textContent.includes('SECRET SQL'));error=false;await button('Retry access check');assert.ok(adminNav())
hold=true;await visit('/clubs/admin/event-venues');assert.ok(!heading('University Venues'));await act(async()=>auth(sessionFor(student),'TOKEN_REFRESHED'));await settle();hold=false;for(const resolve of pending.splice(0))resolve();await settle();assert.equal(adminNav(),null);assert.ok(!heading('University Venues'),'An old account response cannot restore protected content')
// Background revalidation keeps a known authorized workspace mounted, while
// a confirmed error still clears it. This prevents dialog focus from aborting
// writes without allowing last-known access to survive a failed check.
await mount('/clubs/admin',sessionFor(admin));hold=true;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.ok(overview());assert.ok(adminNav());error=true;hold=false;for(const resolve of pending.splice(0))resolve();await settle();assert.ok(!overview());assert.equal(adminNav(),null);error=false;await button('Retry access check');assert.ok(adminNav())
const storage=window.localStorage;Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}}});assert.equal(preferences.readWorkspacePreference(admin),'student');assert.doesNotThrow(()=>preferences.saveWorkspacePreference(admin,'administrator'));assert.doesNotThrow(()=>preferences.clearWorkspacePreference(admin));Object.defineProperty(window,'localStorage',{configurable:true,value:storage})
// Shared responsive navigation is one semantic tree in both layouts.
await mount('/events/announcements',sessionFor(student))
assert.deepEqual([...studentNav().querySelectorAll('a')].map(link=>link.getAttribute('href')),['/','/marketplace','/clubs','/events','/academic-forums'])
assert.equal(studentNav().querySelector('[aria-current=page]').getAttribute('href'),'/events')
const toggle=host.querySelector('[aria-controls=workspace-navigation]')
await act(async()=>toggle.click())
assert.equal(host.querySelector('.workspace-shell').dataset.sidebar,'compact')
assert.equal(toggle.getAttribute('aria-expanded'),'false')
assert.ok([...studentNav().querySelectorAll('a')].every(link=>link.getAttribute('aria-label')))
assert.equal(host.querySelectorAll('#workspace-navigation').length,1)
assert.deepEqual([...studentNav().querySelectorAll('a')].map(link=>link.dataset.short),['Home','Marketplace','Clubs','Activity','Forums'])
assert.equal(host.querySelector('.workspace-avatar').textContent,'AT')
await openAccount()
assert.equal(account().querySelector('.workspace-account-identity strong').textContent,'Aisha Tan')
assert.match(account().querySelector('.workspace-account-profile').textContent,/Verified student/)
assert.equal(account().querySelector('a[href="/profile"]').textContent,'My Profile')
assert.equal(account().querySelector('a[href="/academic-forums"]'),null)
assert.equal(host.querySelector('.workspace-header > .workspace-controls > .workspace-selector'),null)
await act(async()=>account().querySelector('a[href="/profile"]').click());await settle()
assert.equal(path,'/profile');assert.ok(heading('Profile'));assert.equal(account().open,false)
await openAccount()
assert.equal(account().querySelector('a[href="/profile"]').getAttribute('aria-current'),'page')
await act(async()=>account().querySelector('a[href="/profile"]').click());await settle()
assert.equal(account().open,false)
assert.equal(document.activeElement,account().querySelector('summary'))
await visit('/academic-forums');assert.ok(heading('Academic Forums'))
assert.ok(host.querySelector('a[href="/academic-forums/new"]'))
assert.doesNotMatch(document.querySelector('main').textContent,/Coming soon|Design preview/)
assert.equal(studentNav().querySelector('[aria-current=page]').getAttribute('href'),'/academic-forums')
await openAccount()
assert.equal(account().querySelector('a[href="/messages"]'),null)
await act(async()=>host.querySelector('.workspace-messages').click());await settle()
assert.equal(path,'/messages');assert.ok(heading('Messages'));assert.equal(account().open,false)
assert.doesNotMatch(host.textContent,/Coming soon/)
assert.doesNotMatch(host.textContent,/University messages|Fictional data/)
const shellCss=readFileSync('src/workspaces/workspace.css','utf8')
const mobile=shellCss.split('@media (max-width: 48rem)')[1]
assert.match(mobile,/\.workspace-navigation\s*\{[^}]*position:\s*fixed/)
assert.match(mobile,/padding-bottom:\s*calc\(var\(--cl-mobile-nav-height\)\s*\+\s*env\(safe-area-inset-bottom\)\)/)
assert.match(mobile,/\.workspace-sidebar-toggle\s*\{\s*display:\s*none/)

// Initial paint and the account control agree with explicit and system settings.
const boot=readFileSync('index.html','utf8').match(/<script>([\s\S]*?)<\/script>/)[1]
for(const [saved,dark,expected] of [[null,true,'dark'],['dark',false,'dark'],['light',true,'light'],['invalid',false,'light']]){
 const document={documentElement:{dataset:{}},querySelector:()=>({})}
 runInNewContext(boot,{document,localStorage:{getItem:()=>saved},matchMedia:()=>({matches:dark})})
 assert.equal(document.documentElement.dataset.theme,expected)
}
function account(){return host.querySelector('.workspace-account')}
async function openAccount(){await act(async()=>account().querySelector('summary').click())}
async function appearance(value){
 const select=account().querySelector('.workspace-appearance select')
 await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set.call(select,value);select.dispatchEvent(new Event('change',{bubbles:true}))})
 await settle()
}
await openAccount();assert.equal(account().open,true)
assert.equal(account().querySelector('a[href="/messages"]'),null)
await appearance('dark');assert.equal(document.documentElement.dataset.theme,'dark')
assert.equal(window.localStorage.getItem('campuslink.appearance.v1'),'dark')
await act(async()=>account().querySelector('select').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
assert.equal(account().open,false)
assert.equal(document.activeElement,account().querySelector('summary'))
const readsBeforeGuest=profileReads.length
await mount('/signup',null);assert.equal(document.documentElement.dataset.theme,'dark')
assert.equal(profileReads.length,readsBeforeGuest);assert.equal(account().querySelector('a[href="/profile"]'),null)
assert.equal(studentNav(),null)
await openAccount();await appearance('light');assert.equal(document.documentElement.dataset.theme,'light')
await appearance('system')
await act(async()=>{systemTheme.matches=true;systemTheme.dispatchEvent(new globalThis.Event('change'))})
assert.equal(document.documentElement.dataset.theme,'dark')
await act(async()=>document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})))
assert.equal(account().open,false)

incompleteProfile=true
await mount('/marketplace',sessionFor(student))
assert.equal(path,'/complete-profile')
assert.ok(heading('Complete your profile'))
assert.equal(studentNav(),null)
assert.equal(host.querySelector('.workspace-messages'),null)
assert.ok(calls.every(name=>['get_my_clubs_admin_status','get_admin_published_club_events','get_admin_club_event_review_queue','list_academic_modules','list_academic_questions','forum_safety_status','campuslink_message_inbox','campuslink_student_domains','signOut'].includes(name)),'Mode switching performs no role/database mutations')
await act(async()=>root.unmount());assert.equal(intervals.size,0);assert.equal(listeners.size,0);await window.happyDOM.abort()
console.log('PASS workspace selection, account-scoped preference, deep links/history, backend guards, logout/revocation, private-state clearing and existing routes (mounted mocked APIs)')
