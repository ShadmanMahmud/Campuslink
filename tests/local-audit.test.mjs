import assert from 'node:assert/strict'
import test from 'node:test'
import { Window } from 'happy-dom'
import React, { act } from 'react'
import { frontendLoader } from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const name of ['window','document','HTMLElement','Event','MouseEvent','CustomEvent'])Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase={rpc(){throw Error("Unexpected request in offline loader audit")}}'})
const {default:useEventRead}=await import(await compile('src/clubs/events/useEventRead.ts'))
const dates=await import(await compile('src/clubs/events/arrangementPresentation.ts'))
const {default:Discovery}=await import(await compile('src/clubs/events/EventDiscoveryPage.tsx'))
const {MemoryRouter,Routes,Route}=await import('react-router-dom')
const uid='11111111-1111-4111-8111-111111111111'
const settle=async()=>{for(let i=0;i<4;i++)await act(async()=>{await new Promise(r=>setImmediate(r))})}
function Probe({load}){const read=useEventRead(uid,load);return React.createElement('p',{role:read?.error?'alert':'status'},read?.error??read?.data??'Loading')}
test('synchronous read validation errors are contained without crashing React',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host)
 try{await assert.doesNotReject(async()=>{await act(async()=>root.render(React.createElement(Probe,{load:()=>{throw{code:'EVENT_CONTRACT'}}})));await settle()});assert.match(host.textContent,/unexpected response/)}finally{await act(async()=>root.unmount());host.remove()}
})
test('Malaysia form conversion preserves seconds and fractional seconds',()=>{
 for(const original of ['2027-01-02T02:30:37.000Z','2027-01-02T02:30:37.125Z'])assert.equal(dates.malaysiaTimestamp(dates.malaysiaInput(original)),original)
 assert.equal(dates.malaysiaTimestamp('2027-02-30T10:30:00'),null)
 assert.equal(dates.malaysiaTimestamp('2027-01-02T10:30:00'),'2027-01-02T02:30:00.000Z')
 assert.equal(dates.malaysiaTimestamp('2027-01-02T10:30'),'2027-01-02T02:30:00.000Z')
})
test('malformed club discovery route is a safe error, without RPCs',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host)
 try{await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:['/clubs/invalid/events']},React.createElement(Routes,null,React.createElement(Route,{path:'/clubs/:clubId/events',element:React.createElement(Discovery,{userId:uid})})))));await act(async()=>{await new Promise(r=>setTimeout(r,300))});await settle();assert.ok(host.querySelector('[role="alert"]'));assert.ok(host.textContent.includes('Club Events'))}finally{await act(async()=>root.unmount());host.remove()}
})

test('unchanged published timestamps keep exact original microseconds',()=>{
 const start='2027-01-02T02:30:37.123456Z',end='2027-01-02T04:30:37.654321Z'
 const input=dates.arrangementInput({title:'Body edit',description:'Edited description',audience:'public',campusKind:'off_campus',registrationMode:'open',feeMyr:0,startsLocal:dates.malaysiaInput(start),endsLocal:dates.malaysiaInput(end),originalStartsAt:start,originalEndsAt:end,venue:'',location:'External hall',attendance:'10',capacity:'20'})
 assert.equal(input.startsAt,start);assert.equal(input.endsAt,end)
})

test('announcement cross-tab invalidation carries no private data and closes channels',async()=>{
 const original=window.BroadcastChannel,channels=new Set(),messages=[]
 class Channel{constructor(name){this.name=name;channels.add(this)}postMessage(data){messages.push(data);for(const peer of channels)if(peer!==this&&peer.name===this.name)peer.onmessage?.({data})}close(){channels.delete(this)}}
 window.BroadcastChannel=Channel
 const {watchAnnouncementModeration,notifyAnnouncementModeration}=await import(await compile('src/clubs/usePostRefresh.ts'))
 let first=0,second=0
 const stopFirst=watchAnnouncementModeration(()=>first++),stopSecond=watchAnnouncementModeration(()=>second++)
 try{notifyAnnouncementModeration();assert.ok(first>0&&second>0);assert.deepEqual(messages,['invalidate'])}finally{stopFirst();stopSecond();window.BroadcastChannel=original}
 assert.equal(channels.size,0)
})
