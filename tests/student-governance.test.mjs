import assert from 'node:assert/strict'
import React, {act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter, useLocation, useNavigate} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'

const window = new Window({url:'http://localhost'})
for (const name of ['window','document','Element','HTMLElement','Event','CustomEvent','MouseEvent','KeyboardEvent','FormData']) {
  Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
}
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot} = await import('react-dom/client')
const compile = frontendLoader({
  '/lib/supabase.ts':'export const supabase=globalThis.__governanceClient',
  '/profile/StudentHome.tsx':'export default function StudentHome(){return "Student Home Fixture"}',
}, {VITE_GOVERNANCE_ACCOUNTS:'true'})
const {createStudentGovernanceFixture,governancePreviewPath,governanceStudent} = await import(await compile('dev/component-preview/studentGovernanceFixture.ts'))
const calls = []
let fixture, injected, navigate, pathname
globalThis.__governanceClient = {
  get auth(){return fixture.auth},
  storage:{from(){return {}}},
  from(table){assert.equal(table,'profiles');return {select(){return this},eq(){return this},abortSignal(){return this},
    async maybeSingle(){return {data:fixture.profile(),error:null}}}},
  rpc(name,args={}) {
    calls.push([name,args])
    return {abortSignal(){return this},then(resolve){return Promise.resolve(injected?.(name,args)??fixture.rpc(name,args)??{data:[],error:null}).then(resolve)}}
  },
}
const {default: App} = await import(await compile('src/App.tsx'))
const {governanceFetch} = await import(await compile('src/auth/studentSuspension.ts'))
const mountPoint = document.createElement('div')
document.body.append(mountPoint)
let root
function RouterControl(){const go=useNavigate(),location=useLocation();React.useEffect(()=>{navigate=go;pathname=location.pathname},[go,location]);return null}
async function settle(){for(let i=0;i<8;i++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))})}
async function mount(surface,role='',path=governancePreviewPath(surface),short=false) {
  if (root) await act(async()=>root.unmount())
  calls.length=0; injected=undefined
  fixture=createStudentGovernanceFixture(new URLSearchParams(short ? {surface,role,short:'1'} : {surface,role}))
  root=createRoot(mountPoint)
  await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[path]},React.createElement(RouterControl),React.createElement(App))))
  await settle()
}
const content=()=>mountPoint.textContent
const check=pattern=>assert.match(content(),pattern)
const no=pattern=>assert.doesNotMatch(content(),pattern)
const last=name=>calls.filter(call=>call[0]===name).at(-1)?.[1]
async function go(path){await act(async()=>navigate(path));await settle()}
async function click(label,select='button,a,summary'){
  const el=[...mountPoint.querySelectorAll(select)].find(node=>node.textContent.trim()===label||node.getAttribute('aria-label')===label)
  assert.ok(el,`Missing control ${label}`)
  await act(async()=>el.click());await settle()
}
async function save({reason,explanation}) {
  const form=mountPoint.querySelector('form.sg-form');assert.ok(form,'governance form')
  if(reason) form.elements.namedItem('reason').value=reason
  if(explanation) form.elements.namedItem('explanation').value=explanation
  await act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()
}
async function replyFromRest(message) {
  const originalFetch=globalThis.fetch
  globalThis.fetch=async()=>new Response(JSON.stringify({code:'42501',message}),{status:403})
  try {
    await act(async()=>{
      const response=await governanceFetch('http://fixture.invalid/rest/v1/profiles')
      assert.deepEqual(await response.json(),{code:'42501',message})
    })
    await settle()
  } finally {globalThis.fetch=originalFetch}
}

try {
  await mount('notices')
  check(/Design Studio study group/); no(/Synthetic confidential/)
  await click('Submit an appeal')
  await save({reason:'I corrected the duplicate post.',explanation:'I withdrew an extra copy.'})
  assert.equal(last('submit_student_appeal').p_evidence_note,'I withdrew an extra copy.')
  check(/Appeal submitted/)
  await click('View appeals'); check(/I corrected the duplicate post/)
  await click('My Reports'); check(/Spam/);check(/Awaiting review/);no(/Synthetic confidential|Jamie Demo.*Morgan Demo/)
  assert.deepEqual(last('list_my_governance_reports'),{p_offset:0})
  injected=(name,args)=>name==='list_my_governance_reports' ? {error:null,data:Array.from({length:args.p_offset?1:31},(_,index)=>({
    id:`page-fixture-${index}`,reason:args.p_offset?'Second page fixture':'First page fixture',content_type:'question',
    status:'pending',submitted_at:'2026-12-15T02:10:00Z',reporter:'confidential extra field',
  }))} : undefined
  await click('Refresh my reports');await click('Next');check(/Second page fixture/);no(/confidential extra field/)
  assert.equal(last('list_my_governance_reports').p_offset,30)
  injected=undefined

  // A stale response cannot send an ordinary user into the restricted route.
  await replyFromRest('A different permission is required.')
  assert.equal(pathname,'/events/my-reports')
  window.dispatchEvent(new CustomEvent('campuslink:preview-student-status',{detail:'suspended'}))
  await replyFromRest('Student account participation is suspended.')
  assert.equal(pathname,'/account/restricted');check(/Account suspended/)
  assert.equal(mountPoint.querySelector('nav[aria-label="Campus sections"]'),null)
  const reportReads=calls.filter(([name])=>name==='list_my_governance_reports').length
  for (const route of ['/events/my-reports','/clubs/mine','/clubs/admin/reports/appeals','/messages']) {
    await go(route);assert.equal(pathname,'/account/restricted')
  }
  assert.equal(calls.filter(([name])=>name==='list_my_governance_reports').length,reportReads)
  await click('Submit an appeal')
  await save({reason:'Please review my temporary suspension.'})
  check(/Appeal submitted/)
  await click('View appeals');check(/Please review my temporary suspension/)
  window.dispatchEvent(new CustomEvent('campuslink:preview-student-status',{detail:'active'}))
  await click('Refresh account status');assert.equal(pathname,'/');check(/Student Home Fixture/)
  window.dispatchEvent(new CustomEvent('campuslink:preview-student-status',{detail:'unavailable'}))
  await act(async()=>window.dispatchEvent(new Event('focus')));await settle()
  check(/Could not verify your CampusLink account/);no(/Student Home Fixture/)
  await mount('restricted','','/academic-forums')
  assert.equal(pathname,'/account/restricted');assert.ok(!last('list_my_governance_reports'))
  await click('Log out','main button'); assert.equal(pathname,'/login')
  await mount('restricted','','/account/restricted',true)
  check(/Account suspended/)
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,3200))});await settle()
  assert.equal(pathname,'/');check(/Student Home Fixture/)

  await mount('student-record');check(/Allegation/);check(/Dismissed/)
  await click('Decisions & warnings');check(/Synthetic confidential note/)
  await click('Student governance actions');await click('Reinstate account')
  await save({reason:'Internal restoration reason',explanation:'Your access has been restored.'})
  assert.deepEqual(last('decide_student_account'),{p_student:governanceStudent,p_action:'reinstate',
    p_expected:'11770000-0000-4000-8000-000000000010',p_reason:'Internal restoration reason',
    p_student_reason:'Your access has been restored.',p_expires:null})
  check(/Decision recorded/)
  await click('Student governance actions');await click('Restrict Marketplace selling')
  await save({reason:'Internal selling reason',explanation:'Selling is restricted while we review your listing.'})
  assert.equal(last('marketplace_selling_decision').p_expected,null)
  assert.equal(last('marketplace_selling_decision').p_student_reason,'Selling is restricted while we review your listing.')
  await click('Student governance actions');await click('Lift Forum restriction')
  await save({reason:'Internal Forum reason',explanation:'Forum posting was restored.'})
  assert.equal(last('decide_forum_participation').p_action,'lift')
  assert.ok(last('decide_forum_participation').p_revision)

  await mount('case');await click('Actions');await click('Record confirmed violation')
  await save({reason:'Internal finding',explanation:'The investigation confirmed the duplicate posts.'})
  assert.equal(last('confirm_student_case_violation').p_student_reason,'The investigation confirmed the duplicate posts.')
  check(/A policy violation was confirmed/)

  await mount('review');check(/Super Administrator adjudication required/)
  await click('Original decision details');check(/Forum posting was limited after repeated duplicate posts/)
  assert.match(mountPoint.querySelector('a[href*="academic-forums/question/"]').getAttribute('href'),/^\/clubs\/admin\//)
  await click('Actions for Jamie Demo appeal');no(/Accept appeal|Deny appeal/)
  await click('Start preliminary review');await save({reason:'Preliminary check'})
  assert.equal(last('decide_student_appeal').p_student_outcome,null)
  check(/Appeal decision recorded/)
  await mount('review','super');await click('Actions for Jamie Demo appeal');await click('Accept appeal')
  injected=(name)=>name==='decide_student_appeal'?{data:null,error:{code:'PT409',message:'Confidential stale details'}}:undefined
  await save({reason:'Independent review',explanation:'Your appeal was accepted.'});check(/The decision changed/);no(/Confidential stale details/)
  assert.equal(mountPoint.querySelector('form button[type=submit]').disabled,true)
  await click('Refresh record');injected=undefined
  await click('Actions for Jamie Demo appeal');await click('Accept appeal')
  await save({reason:'Independent review',explanation:'Your appeal was accepted.'})
  assert.equal(last('decide_student_appeal').p_action,'accept');check(/Your appeal was accepted/)
  await click('Filter appeal status');await click('Denied');check(/No appeals match these filters/)
  assert.equal(last('campuslink_admin_student_appeals').p_status,'denied')

  const settleAudit = async () => {
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,175))})
    await settle()
  }
  await mount('audit','super');await settleAudit();check(/Warning issued/)
  await click('Protected Decisions','nav a')
  await settleAudit()
  assert.equal(last('campuslink_administrative_decisions').p_protected,true)
  check(/Account reinstated/);no(/Warning issued/)
  await act(async()=>mountPoint.querySelector('.ai-audit .management-record-summary').click());await settleAudit()
  check(/Entity history/);check(/Before.*Suspended.*After.*Active/)
  await click('Original decision','a');await settleAudit();check(/Entity history/)
  await click('Protected Decisions','main a');await settleAudit()
  assert.equal(last('campuslink_administrative_decisions').p_protected,true);no(/Warning issued/)
  await mount('audit')
  assert.equal(mountPoint.querySelector('a[href*="protected=true"]'),null)
  assert.equal(last('campuslink_administrative_decisions'),undefined)
  console.log('PASS student governance routes, suspension, self-service, decision payloads, investigation findings, protected and stale appeals')
} finally {
  if(root) await act(async()=>root.unmount())
  await window.happyDOM.close()
}
