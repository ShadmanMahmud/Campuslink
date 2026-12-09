import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import React, { act } from 'react'
import { Window } from 'happy-dom'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({url:'http://localhost'})
for (const name of ['window','document','HTMLElement','HTMLInputElement','HTMLTextAreaElement','Event','MouseEvent','CustomEvent']) Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const {createRoot} = await import('react-dom/client')
const intervals = new Map(); let timer = 0
window.setInterval = callback => { intervals.set(++timer,callback); return timer }; window.clearInterval = id => intervals.delete(id)
let confirmed = true; window.confirm = () => confirmed
const uid='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222', venue='33333333-3333-4333-8333-333333333333'
const calls=[]
let account, allowed, installed, writeInstalled, version, preparation, cleanup, readError, writeError, holdRead, holdWrite, releaseRead, releaseWrite, commitThenFail, responseOverride
function reset() { account=uid;allowed=true;installed=true;writeInstalled=true;version=4;preparation=0;cleanup=0;readError='';writeError='';holdRead=false;holdWrite=false;commitThenFail=false;responseOverride=undefined;confirmed=true }
reset()
async function payload(name,args) {
  if (!allowed || account!==uid) return {data:null,error:{code:'42501',message:'SECRET SQL'}}
  if (name==='get_club_event_venues') return {data:[{venue_id:venue,name:'University Hall',capacity:null,enabled:true,version,availability_source:'manual',availability_reference:null}],error:null}
  if (name==='get_club_event_venue_buffers') {
    assert.deepEqual(args,{p_venue_id:venue})
    if (!installed) return {data:null,error:{code:'PGRST202',message:'SECRET SQL'}}
    if (readError) return {data:null,error:{code:readError,message:'SECRET SQL'}}
    const data=responseOverride??[{venue_id:venue,venue_version:version,configured:true,preparation_minutes:preparation,cleanup_minutes:cleanup,private_field:'NEVER COPY'}]
    if (holdRead) await new Promise(resolve=>releaseRead=resolve)
    return {data,error:null}
  }
  if (name==='set_club_event_venue_buffers') {
    if (holdWrite) await new Promise(resolve=>releaseWrite=resolve)
    if (!writeInstalled) return {data:null,error:{code:'PGRST202'}}
    if (writeError) return {data:null,error:{code:writeError,message:'SECRET SQL'}}
    if (args.p_expected_version!==version) return {data:null,error:{code:'PT409',message:'SECRET SQL'}}
    assert.equal(args.p_venue_id,venue)
    preparation=args.p_preparation_minutes;cleanup=args.p_cleanup_minutes;version++
    return commitThenFail?{data:null,error:{code:'NETWORK'}}:{data:version,error:null}
  }
  if(['get_admin_university_venue','get_admin_venue_hours_conflicts'].includes(name))return{data:null,error:{code:'PGRST202'}}
  throw Error(name)
}
globalThis.__bufferAllowed=()=>allowed&&account===uid
globalThis.__bufferClient={rpc(name,args){calls.push({name,args});return {abortSignal(){return this},then(a,b){return payload(name,args).then(a,b)}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__bufferClient','/clubs/clubsApi.ts':'export const clubsPageSize=20;export async function getClubsAdminStatus(){return globalThis.__bufferAllowed()}'})
const api=await import(await compile('src/clubs/events/venueBuffersApi.ts'))
const {default:Page}=await import(await compile('src/clubs/events/AdminEventVenues.tsx'))
const host=document.createElement('div');document.body.append(host);let root
const base='/clubs/admin/event-venues';let path=base+'/'+venue;const tree=()=>React.createElement(MemoryRouter,{initialEntries:[path]},React.createElement(Routes,null,...['','/new','/:venueId','/:venueId/scheduling'].map(suffix=>React.createElement(Route,{key:suffix,path:base+suffix,element:React.createElement(Page,{userId:account})}))))
async function settle(){for(let i=0;i<6;i++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))})}
async function mount(where=base+'/'+venue){path=where;if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(tree()));await settle()}
async function click(label){const button=[...host.querySelectorAll('button,a')].find(b=>(b.getAttribute('aria-label')||b.textContent)===label);assert.ok(button,label);assert.ok(!button.disabled,label);await act(async()=>button.click());await settle()}
async function input(label,value){const field=[...host.querySelectorAll('label')].find(l=>l.textContent.startsWith(label))?.querySelector('input,textarea');assert.ok(field,label);await act(async()=>{Object.getOwnPropertyDescriptor(field.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype,'value').set.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}))});await settle()}
async function submit(){await act(async()=>host.querySelector('.venue-buffer-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()}
const writes=()=>calls.filter(c=>c.name==='set_club_event_venue_buffers')

// Exact proposed SQL contract and runtime response validation, including zero.
const migration=await readFile('supabase/migrations/20261128000400_club_event_venue_buffers.sql','utf8')
const parsed=await api.getVenueBuffers(venue);assert.equal(parsed.preparation_minutes,0);assert.ok(!('private_field' in parsed))
for(const value of [-1,1441,1.5,NaN]) await assert.rejects(async()=>api.setVenueBuffers(venue,4,value,0,'Reason'),e=>e.code==='EVENT_INPUT')
await assert.rejects(async()=>api.setVenueBuffers(venue,4,0,1,'   '),e=>e.code==='EVENT_INPUT')
for(const override of [[],[{...parsed,venue_id:other}],[{...parsed,preparation_minutes:1441}]]) { responseOverride=override;await assert.rejects(api.getVenueBuffers(venue),e=>e.code==='EVENT_CONTRACT') }
responseOverride=undefined
for(const code of ['PGRST202','42883']){readError=code;assert.equal(await api.getVenueBuffers(venue),null)}
readError='42501';await assert.rejects(api.getVenueBuffers(venue),e=>e.code==='42501');reset()

// Create remains independent of buffer reads, and the section is keyboard-native.
await mount(base);const readsBefore=calls.filter(c=>c.name==='get_club_event_venue_buffers').length
await click('Create Venue');assert.ok(!host.querySelector('.venue-buffer-form'));assert.equal(calls.filter(c=>c.name==='get_club_event_venue_buffers').length,readsBefore);await click('Cancel');await mount()
holdRead=true;await click('Scheduling & Turnaround');assert.ok(host.textContent.includes('Loading scheduling settings'));assert.ok(!host.querySelector('.venue-buffer-form'))
holdRead=false;await act(async()=>releaseRead());await settle();assert.ok(host.textContent.includes('0 minutes preparation'));assert.ok(host.textContent.includes('0 minutes cleanup'));assert.ok(host.querySelector('.venue-buffer-settings'))
assert.equal(host.querySelectorAll('.venue-buffer-fields input[type="number"]').length,2)
for(const field of host.querySelectorAll('.venue-buffer-fields input')){assert.equal(field.min,'0');assert.equal(field.max,'1440');assert.equal(field.step,'1');assert.ok(field.closest('label'))}
assert.ok(host.textContent.includes('independent external availability verification'))
await input('Preparation time','00');await input('Reason for change','No semantic change');const unchangedBefore=writes().length;await submit();assert.equal(writes().length,unchangedBefore)

// Both UI validation and API boundaries prevent invalid requests.
const beforeValidation=writes().length
for(const value of ['-1','1441','1.5','']){await input('Preparation time',value);await input('Reason for change','Audit reason');await submit();assert.equal(writes().length,beforeValidation);assert.ok(host.textContent.includes('whole minutes from 0 to 1440'))}
await input('Preparation time','1440');await input('Cleanup time','0');await input('Reason for change','');await submit();assert.equal(writes().length,beforeValidation);assert.ok(host.textContent.includes('Provide a reason'))
await input('Reason for change','  Facilities preparation requirement  ');confirmed=false;await submit();assert.equal(writes().length,beforeValidation)
confirmed=true;holdWrite=true;await submit();await submit();assert.equal(writes().length,beforeValidation+1);assert.ok(host.querySelector('.venue-buffer-fields').disabled)
holdWrite=false;await act(async()=>releaseWrite());await settle();assert.ok(host.textContent.includes('settings saved'));assert.ok(host.textContent.includes('1440 minutes preparation'))
assert.deepEqual(writes().at(-1).args,{p_venue_id:venue,p_expected_version:4,p_preparation_minutes:1440,p_cleanup_minutes:0,p_reason:'Facilities preparation requirement'})
for(const key of Object.keys(writes().at(-1).args))assert.ok(migration.includes(key),key+' exists in proposed SQL')

// PT409 reloads authoritative values and blocks retries until explicit refresh.
await input('Cleanup time','30');await input('Reason for change','Turnaround change');version++
await submit();assert.ok(host.textContent.includes('venue or its bookings have changed'));assert.ok(host.textContent.includes('No automatic retry'));assert.ok(host.querySelector('.venue-buffer-fields').disabled)
const afterConflict=writes().length;await submit();assert.equal(writes().length,afterConflict)
await click('Refresh settings');await input('Cleanup time','30');await input('Reason for change','Reviewed updated venue');await submit();assert.equal(writes().at(-1).args.p_expected_version,6);assert.ok(host.textContent.includes('30 minutes cleanup'))

// A lost response may have committed. Never automatically retry it.
await input('Cleanup time','45');await input('Reason for change','Updated turnaround');commitThenFail=true
const uncertainBefore=writes().length;await submit();assert.equal(writes().length,uncertainBefore+1);assert.ok(host.textContent.includes('45 minutes cleanup'));assert.ok(host.textContent.includes('uncertain outcome'));assert.ok(!host.textContent.includes('settings saved'));assert.ok(host.querySelector('.venue-buffer-fields').disabled)
commitThenFail=false;await click('Refresh settings');assert.equal(writes().length,uncertainBefore+1)

// Migration absent or only partially visible to PostgREST must not fake a save.
reset();installed=false;await mount();await click('Scheduling & Turnaround');assert.ok(host.textContent.includes('unavailable'));assert.ok(!host.querySelector('.venue-buffer-form'));assert.ok(!host.textContent.includes('saved'))
installed=true;await click('Refresh settings');assert.ok(host.querySelector('.venue-buffer-form'))
writeInstalled=false;await input('Cleanup time','10');await input('Reason for change','Actual change');await submit();assert.ok(host.textContent.includes('unavailable'));assert.ok(!host.querySelector('.venue-buffer-form'));assert.ok(!host.textContent.includes('saved'))

// Read and write authorization errors clear protected state and sibling panels.
reset();allowed=false;await mount();assert.ok(!host.textContent.includes('University Hall'));assert.ok(!host.querySelector('.venue-buffer-form'))
reset();readError='NETWORK';await mount();await click('Scheduling & Turnaround');assert.ok(host.querySelector('[role="alert"]'));assert.ok(!host.querySelector('.venue-buffer-form'));assert.ok(!host.textContent.includes('SECRET SQL'))
reset();readError='42501';await mount();await click('Scheduling & Turnaround');assert.ok(!host.querySelector('.venue-buffer-form'));assert.ok(!host.textContent.includes('SECRET SQL'))
reset();await mount();await click('Scheduling & Turnaround');await input('Cleanup time','20');await input('Reason for change','Attempt change');writeError='42501';await submit();assert.ok(host.querySelector('.venue-buffer-fields').disabled);assert.ok(host.textContent.includes('denied for this record')&&host.textContent.includes('reference 42501'));assert.ok(!host.textContent.includes('SECRET SQL'));assert.ok(!host.textContent.includes('settings saved'))

// A late read cannot restore the previous account's settings.
reset();await mount();holdRead=true;await click('Scheduling & Turnaround');account=other;await act(async()=>root.render(tree()));await settle();holdRead=false;await act(async()=>releaseRead());await settle();assert.ok(!host.querySelector('.venue-buffer-form'));assert.ok(!host.textContent.includes('University Hall'));assert.ok(!host.textContent.includes('0 minutes preparation'))
// Likewise, a late successful mutation cannot show a notice in a new account.
reset();await mount();await click('Scheduling & Turnaround');await input('Cleanup time','60');await input('Reason for change','Delayed save');holdWrite=true;await submit();account=other;await act(async()=>root.render(tree()));await settle();holdWrite=false;await act(async()=>releaseWrite());await settle();assert.ok(!host.querySelector('.venue-buffer-form'));assert.ok(!host.textContent.includes('settings saved'))
await act(async()=>root.unmount());assert.equal(intervals.size,0);window.happyDOM.abort()
console.log('PASS venue buffer contracts, defaults, validation, save, conflicts, unavailable RPCs, uncertain outcomes, authorization and account isolation (mocked RPCs)')
