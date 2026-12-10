import assert from 'node:assert/strict'
import React,{act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter} from 'react-router-dom'
import {readFile} from 'node:fs/promises'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const name of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent'])Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`
const at='2026-11-28T00:00:00Z',club=id(100)
function record(n,decision='approved'){return{application_id:id(n),name:`Original application ${n}`,description:`Original description ${n}`,applicant_name:n===2?' ':'Applicant Name',submitted_at:at,decision,administrator_name:n===2?' ':'Reviewing Administrator',reviewed_at:at,rejection_reason:decision==='rejected'?'Clarify the club purpose':null,club_id:decision==='approved'?club:null,club_name:decision==='approved'?'Linked current club':null,email:'SECRET EMAIL',student_id:'SECRET STUDENT ID'}}
let rows=[record(2,'rejected'),record(1)],responseOverride,denied=false,failure='',hold=false
const pending=[],calls=[];let rechecks=0
const intervals=new Map();let timer=0;window.setInterval=fn=>{intervals.set(++timer,fn);return timer};window.clearInterval=id=>intervals.delete(id)
globalThis.__historyClient={from(){throw Error('Direct table/profile access is forbidden')},rpc(name,args){assert.equal(name,'get_admin_club_application_history');calls.push({name,args});const run=async()=>{
 if(hold)await new Promise(resolve=>pending.push(resolve))
 if(denied||failure)return{data:null,error:{code:denied?'42501':failure,message:'SECRET SQL DETAIL'}}
 if(responseOverride!==undefined)return{data:responseOverride,error:null}
 const matching=rows.filter(r=>(!args.p_decision||r.decision===args.p_decision)&&[r.name,r.description,r.applicant_name,r.administrator_name].join(' ').toLowerCase().includes(args.p_search.toLowerCase()))
 return{data:matching.slice(args.p_offset,args.p_offset+args.p_limit),error:null}
 };return{abortSignal(){return this},then(a,b){return run().then(a,b)}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__historyClient'})
const api=await import(await compile('src/clubs/clubApplicationHistoryApi.ts'))
const {default:Panel}=await import(await compile('src/clubs/ClubApplicationHistory.tsx'))
const controller=new AbortController()
const [parsed]=await api.getApplicationHistory('approved',' Original ',1,controller.signal)
assert.equal(parsed,undefined);assert.deepEqual(calls.at(-1).args,{p_decision:'approved',p_search:'Original',p_limit:21,p_offset:20})
const [safe]=await api.getApplicationHistory(null,'',0,controller.signal);assert.ok(!('email'in safe));assert.ok(!('student_id'in safe))
const sql=await readFile('supabase/migrations/20261128000200_club_application_history_reads.sql','utf8');for(const key of Object.keys(calls.at(-1).args))assert.ok(sql.includes(key))
responseOverride=[{...record(1),decision:'pending'}];await assert.rejects(api.getApplicationHistory(null,'',0,controller.signal),e=>e.code==='EVENT_CONTRACT')
responseOverride=[record(1),record(1)];await assert.rejects(api.getApplicationHistory(null,'',0,controller.signal),e=>e.code==='EVENT_CONTRACT')
responseOverride=undefined;controller.abort();const beforeAbort=calls.length;await assert.rejects(api.getApplicationHistory(null,'',0,controller.signal),e=>e.name==='AbortError');assert.equal(calls.length,beforeAbort)
const host=document.createElement('div');document.body.append(host);let root
async function settle(){await act(async()=>{await new Promise(resolve=>setTimeout(resolve,310))});for(let i=0;i<3;i++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))})}
async function mount(){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,null,React.createElement(Panel,{recheckAccess(){rechecks++}}))));await settle()}
async function click(label){const button=[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')??b.textContent)===label);assert.ok(button,label);assert.ok(!button.disabled,label+' enabled');await act(async()=>button.click());await settle()}
async function input(element,value){await act(async()=>{Object.getOwnPropertyDescriptor(element.tagName==='SELECT'?window.HTMLSelectElement.prototype:window.HTMLInputElement.prototype,'value').set.call(element,value);element.dispatchEvent(new Event(element.tagName==='SELECT'?'change':'input',{bubbles:true}))});await settle()}
async function link(label){const anchor=[...host.querySelectorAll('a')].find(a=>a.querySelector('h2')?.textContent===label||a.textContent===label);assert.ok(anchor,label);await act(async()=>anchor.click());await settle()}
await mount()
assert.deepEqual([...host.querySelectorAll('article h2')].map(h=>h.textContent),['Original application 2','Original application 1'])
assert.ok(host.textContent.includes('Approved'));assert.ok(host.textContent.includes('Rejected'))
assert.ok(!host.textContent.includes('Original description 1'));assert.ok(!host.textContent.includes('Applicant Name'))
await link('Original application 1')
assert.ok(host.textContent.includes('Original description 1'));assert.ok(host.textContent.includes('Applicant Name'));assert.ok(host.textContent.includes('Reviewing Administrator'))
assert.equal(host.querySelector('a[href*="/about"]').getAttribute('href'),`/clubs/${club}/about`)
assert.ok(!host.textContent.includes('SECRET'));assert.ok(!host.textContent.includes(id(1)))
assert.ok(![...host.querySelectorAll('button')].some(b=>['Approve','Reject','Suspend','Archive'].includes(b.textContent)),'History has no mutation actions')
await link('Back to Application History')
await link('Original application 2');assert.ok(host.textContent.includes('Clarify the club purpose'));assert.ok(host.textContent.includes('Name unavailable'));await link('Back to Application History')
await input(host.querySelector('select'),'approved');assert.equal(host.querySelectorAll('article').length,1);assert.equal(calls.at(-1).args.p_decision,'approved');assert.ok(!host.textContent.includes('Clarify the club purpose'))
await input(host.querySelector('select'),'rejected');assert.equal(host.querySelectorAll('article').length,1);assert.ok(!host.textContent.includes('Clarify the club purpose'))
await click('Search application history');await input(host.querySelector('input'),'No matching club');assert.equal(host.querySelectorAll('article').length,0);assert.ok(host.textContent.includes('No reviewed applications match'));assert.equal(calls.at(-1).args.p_search,'No matching club')
await click('Clear filters');assert.equal(calls.at(-1).args.p_decision,null);assert.equal(calls.at(-1).args.p_search,'')
rows=Array.from({length:22},(_,i)=>record(i+1));await click('Refresh History');assert.equal(host.querySelectorAll('article').length,20);await click('Next');assert.equal(calls.at(-1).args.p_offset,20);assert.equal(host.querySelectorAll('article').length,2);await input(host.querySelector('input'),'Original');assert.equal(calls.at(-1).args.p_offset,0);await click('Next');await input(host.querySelector('select'),'rejected');assert.equal(calls.at(-1).args.p_offset,0)
rows=[];await click('Clear filters');assert.ok(host.textContent.includes('No reviewed applications yet.'))
failure='PGRST202';await click('Refresh History');assert.ok(host.textContent.includes('temporarily unavailable'));assert.ok(!host.textContent.includes('SECRET SQL'));failure='NETWORK';await click('Refresh History');assert.ok(host.textContent.includes('Please try refreshing'))
failure='';rows=[record(1)];await click('Refresh History');assert.ok(host.textContent.includes('Original application 1'))
hold=true;await act(async()=>[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Refresh History').click());assert.ok(host.textContent.includes('Loading application history'));assert.equal(host.querySelectorAll('article').length,0,'Prior private rows disappear during revalidation');denied=true;hold=false;for(const resolve of pending.splice(0))resolve();await settle();assert.equal(host.querySelectorAll('article').length,0);assert.ok(host.textContent.includes('Administrator access could not be confirmed'));assert.equal(rechecks,1)
await act(async()=>root.unmount());assert.equal(intervals.size,0);await window.happyDOM.abort()
console.log('PASS application history exact RPC contracts, approved/rejected records, safe identities, read-only links, server filters/pagination, refresh, loading/errors and authorization-loss clearing (mocked APIs)')
