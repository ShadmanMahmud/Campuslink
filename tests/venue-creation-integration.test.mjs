import assert from 'node:assert/strict'
import React,{act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const name of ['window','document','HTMLElement','HTMLInputElement','HTMLTextAreaElement','Event','MouseEvent','CustomEvent'])Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const uid='11111111-1111-4111-8111-111111111111',venueId='55555555-5555-4555-8555-555555555555'
const intervals=new Map(),listeners=new Set(),calls=[];let timer=0,allowed=true,fail='',venues=[],revokeOnConfirm=false,cleanup=0
window.setInterval=fn=>{intervals.set(++timer,fn);return timer};window.clearInterval=id=>intervals.delete(id)
// Native confirmation dialogs can return focus to the window. This triggers
// the REAL workspace, Clubs and page focus-refresh handlers simultaneously.
window.confirm=()=>{if(revokeOnConfirm)allowed=false;window.dispatchEvent(new Event('focus'));return true}
globalThis.__venueCreateClient={
 auth:{onAuthStateChange(fn){listeners.add(fn);queueMicrotask(()=>fn('INITIAL_SESSION',{user:{id:uid,email:'admin@sd.taylors.edu.my',email_confirmed_at:'2026-11-01T00:00:00Z'}}));return{data:{subscription:{unsubscribe(){listeners.delete(fn)}}}}}},
 rpc(name,args){calls.push({name,args});return{abortSignal(){return this},async then(a,b){
  try {
   if(name==='get_my_clubs_admin_status'){await new Promise(resolve=>setTimeout(resolve,15));return a({data:allowed,error:null})}
   if(name==='get_club_event_venues')return a({data:venues,error:null})
   if(name==='get_club_event_venue_buffers')return a({data:[{venue_id:venueId,venue_version:venues[0].version,configured:true,preparation_minutes:0,cleanup_minutes:cleanup}],error:null})
   if(name==='set_club_event_venue_buffers'){cleanup=args.p_cleanup_minutes;venues[0].version++;return a({data:venues[0].version,error:null})}
   if(name==='save_club_event_venue'){
    if(fail)return a({data:null,error:{code:fail,message:'SECRET database internals'}})
    venues=[{venue_id:venueId,name:args.p_name,capacity:args.p_capacity,enabled:args.p_enabled,version:1,availability_source:'manual',availability_reference:null}]
    return a({data:venueId,error:null})
   }
   if(['get_admin_university_venue','get_admin_venue_hours_conflicts'].includes(name))return a({data:null,error:{code:'PGRST202'}})
   throw Error('Unexpected '+name)
  }catch(error){return b?b(error):Promise.reject(error)}
 }}}
}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__venueCreateClient'})
const {default:App}=await import(await compile('src/App.tsx'))
const host=document.createElement('div');document.body.append(host);let root
async function settle(){for(let i=0;i<10;i++)await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20))})}
async function mount(){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:['/clubs/admin/event-venues']},React.createElement(App))));await settle()}
async function click(text){const el=[...host.querySelectorAll('button,a')].find(b=>(b.getAttribute('aria-label')||b.textContent)===text);assert.ok(el,text);await act(async()=>el.click());await settle()}
async function input(label,value){const el=[...host.querySelectorAll('label')].find(l=>l.textContent.startsWith(label))?.querySelector('input,textarea');assert.ok(el,label);await act(async()=>{Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))})}
async function create(){await click('Create Venue');await input('Venue name','LT20');await input('Maximum capacity','120');await input('Reason for adding venue','Facilities confirmed inventory entry');await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.equal(host.querySelector('.admin-venue-form input').value,'LT20','Routine refresh must not erase the entered venue draft');await act(async()=>host.querySelector('.admin-venue-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()}
await mount();await create()
assert.equal(calls.filter(c=>c.name==='save_club_event_venue').length,1,'Returning focus from confirmation must not abort creation before its RPC')
assert.equal(venues.length,1)
assert.ok(host.textContent.includes('LT20'));assert.ok(host.textContent.includes('Venue saved.'));assert.ok(!host.textContent.includes('No university venues yet'))
await click('Scheduling & Turnaround');await input('Cleanup time','60');await input('Reason for change','Facilities turnaround requirement');await act(async()=>host.querySelector('.venue-buffer-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();assert.equal(calls.filter(c=>c.name==='set_club_event_venue_buffers').length,1);assert.equal(cleanup,60);assert.ok(host.textContent.includes('settings saved.'))
// An actual server error must remain visible across the same focus/refresh
// sequence, retain its safe code and never display a success notice.
venues=[];fail='23514';await mount();await create();assert.equal(venues.length,0);assert.ok(host.textContent.includes('reference 23514'));assert.ok(!host.textContent.includes('SECRET database internals'));assert.ok(!host.textContent.includes('Venue saved.'))
// Retaining known access during a pending check does not bypass revocation:
// writes still recheck the administrator immediately before calling Supabase.
fail='';revokeOnConfirm=true;await mount();const writesBefore=calls.filter(c=>c.name==='save_club_event_venue').length;await create();assert.equal(calls.filter(c=>c.name==='save_club_event_venue').length,writesBefore);assert.ok(!host.querySelector('.admin-venue-form'));assert.ok(host.textContent.includes('administrator'))
await act(async()=>root.unmount());assert.equal(intervals.size,0);assert.equal(listeners.size,0);window.happyDOM.abort()
console.log('PASS full App + workspace + Clubs guards + venue creation across native-dialog focus refresh (mocked transport)')
