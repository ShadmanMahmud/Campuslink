import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { apply, fixture, minute, people, roles, search, start, view } from '../dev/event-sandbox/model.mjs'

const [leader, attendance, walking, both, unprivileged, student] = roles
const admin = roles[7]
test('sandbox runs the complete operational flow across roles', () => {
  let e = {...fixture(), now:start-30*minute-1000}
  assert.equal(view(e,leader).canStart,false)
  e.now += 1000
  assert.equal(view(e,leader).canStart,true)
  assert.equal(view({...e,preparation:15},leader).canStart,false)
  assert.throws(()=>apply(e,walking,'start'),/unavailable/)
  e = apply(e,leader,'start',{registration:true,attendance:true})
  assert.equal(search(e,attendance,'DEMO-101',true,false)[0].name,'Avery Lim')
  assert.deepEqual(search(e,unprivileged,'Avery',false,false),[])
  e = apply(e,attendance,'check',{id:people[0].id})
  assert.throws(()=>apply(e,attendance,'check',{id:people[0].id}),/already/)
  assert.throws(()=>apply(e,walking,'walk',{id:people[1].id,consent:true,check:true}),/Attendance/)
  e = apply(e,both,'walk',{id:people[1].id,consent:true,check:true})
  e = apply(e,student,'register',{id:people[2].id})
  assert.equal(e.participants.at(-1).checked,false)
  e.now = start+30*minute
  e = apply(e,admin,'freeze',{reason:'Facility check'})
  assert.equal(e.deadline,e.ends)
  assert.throws(()=>apply(e,admin,'reclaim',{reason:'Facility check'}))
  assert.throws(()=>apply(e,both,'check',{id:people[2].id}))
  assert.equal(view({...e,now:e.ends},admin).status,'Cancelled')
  assert.throws(()=>apply({...e,now:e.ends},admin,'resume'))
  e = apply(e,admin,'resume')
  assert.equal(view(e,both).canCheck,false)
  assert.equal(view(e,both).registrationOpen,false)
  e = apply(e,leader,'settings',{registration:true,attendance:true})
  e = apply(e,leader,'correct',{id:people[1].id,reason:'Wrong participant'})
  e = apply(e,leader,'complete')
  assert.equal(view(e,leader).status,'Completed')
  assert.equal(e.participants.length,3)
  assert.ok(e.history.some(x=>x.label.startsWith('Corrected')))
})
test('paid admission, capacity and pre-start reclamation', () => {
  const paid = fixture('Paid open registration')
  assert.throws(()=>apply(paid,student,'register',{id:people[3].id}))
  assert.equal(apply(paid,student,'register',{id:people[2].id}).participants.length,2)
  assert.throws(()=>apply(paid,walking,'walk',{id:people[1].id,consent:false}))
  assert.equal(apply(paid,walking,'walk',{id:people[1].id,consent:true}).participants.length,2)
  assert.throws(()=>apply(fixture('Invitation-only'),walking,'walk',{id:people[1].id,consent:true}))
  assert.equal(apply(apply({...fixture('Invitation-only'),now:start-600*minute},leader,'invite',{id:people[2].id,expiry:'end'}),student,'accept',{id:people[2].id}).participants.length,2)
  assert.throws(()=>apply(fixture('Full capacity'),walking,'walk',{id:people[1].id,consent:true}),/full/)
  let e=apply(fixture(),admin,'freeze',{reason:'Room unavailable'})
  assert.equal(e.deadline,e.starts)
  e=apply(e,admin,'reclaim',{reason:'Room unavailable'})
  assert.throws(()=>apply(e,admin,'resume'))
  e=apply(e,leader,'propose')
  assert.throws(()=>apply(e,admin,'approve',{verified:false}))
  e=apply(e,admin,'approve',{verified:true})
  assert.equal(view(e,leader).status,'Frozen')
  e=apply(e,admin,'resume')
  assert.equal(e.venue,'Studio B')
})
test('sandbox has no auth, transport or RPC dependency and production output omits it', () => {
  const ui=readFileSync('dev/event-sandbox/Sandbox.jsx','utf8')
  const model=readFileSync('dev/event-sandbox/model.mjs','utf8')
  assert.doesNotMatch(ui+model,/supabase|eventRpc|fetch\(|XMLHttpRequest|localStorage/i)
  assert.deepEqual([...ui.matchAll(/from '([^']+)'/g)].map(x=>x[1]),[
    'react','../../src/ui/useConfirmation','../../src/clubs/events/studentEventPresentation','./model.mjs'])
  assert.match(readFileSync('dev/event-sandbox/main.jsx','utf8'),/import\.meta\.env\.MODE === 'event-sandbox'/)
  assert.doesNotMatch(readFileSync('src/main.tsx','utf8'),/event-sandbox/)
  for (const file of readdirSync('dist/assets').filter(file=>file.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync('dist/assets/'+file,'utf8'),/Development Sandbox|DEMO-101|Lantern Workshop/)
  }
})

test('mounted sandbox opens Start at the exact preset and preserves state on role change', async () => {
  const { Window }=await import('happy-dom')
  const win=new Window({url:'http://localhost:5173/dev/event-sandbox'})
  for (const key of ['window','document','HTMLElement','Node','Event','KeyboardEvent']) {
    Object.defineProperty(globalThis,key,{value:key==='window'?win:win[key],configurable:true})
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  const { createRoot }=await import('react-dom/client')
  const { act, createElement }=await import('react')
  const { frontendLoader }=await import('./helpers/frontendLoader.mjs')
  const { default: Sandbox }=await import(await frontendLoader()('dev/event-sandbox/Sandbox.jsx'))
  const root=createRoot(win.document.body)
  const find=label=>[...win.document.querySelectorAll('button')].find(b=>b.textContent===label)
  const click=label=>act(async()=>find(label).click())
  try {
    await act(async()=>root.render(createElement(Sandbox)))
    await click('Manage Event')
    await click('3:29:59 PM')
    assert.equal(find('Start Event').disabled,true)
    await click('3:30:00 PM')
    assert.equal(find('Start Event').disabled,false)
    await click('Start Event')
    await click('Review Start')
    assert.ok(win.document.querySelector('dialog[open]'))
    await click('Confirm Start')
    assert.match(win.document.body.textContent,/Actual commencement/)
    const role=[...win.document.querySelectorAll('select')].find(select=>select.value==='Club Leader')
    await act(async()=>{role.value='University Administrator';role.dispatchEvent(new win.Event('change',{bubbles:true}))})
    assert.match(win.document.body.textContent,/Lantern Workshop · Ongoing/)
    assert.ok(find('Freeze Event'))
    assert.equal(find('Reclaim Venue'),undefined)
  } finally {
    await act(async()=>root.unmount())
    win.happyDOM.abort()
  }
})

test('sandbox pause, expiry, withdrawal and supersession follow execution settings', () => {
  let e = {...fixture(), now:start}
  assert.equal(view(e,leader).registrationOpen,false)
  assert.throws(()=>apply(e,student,'register',{id:people[2].id}),/closed/)
  e = {...e,now:start-15*minute}
  assert.throws(()=>apply(e,attendance,'invite',{id:people[2].id}),/unavailable/)
  assert.throws(()=>apply(e,leader,'invite',{id:people[2].id,expiry:'custom',custom:e.ends+1}),/expiry/)
  e = apply(e,leader,'invite',{id:people[2].id,expiry:'end'})
  e = apply(e,leader,'submit_revision')
  e = apply(e,leader,'start',{registration:true,attendance:true})
  assert.equal(e.superseded,true)
  e = apply(e,admin,'freeze',{reason:'Fixture'})
  assert.equal(view(e,student).canWithdraw,false)
  assert.ok(e.notices.at(0).recipients.includes(people[2].id))
  e = apply(e,student,'decline')
  assert.ok(e.notices.at(0).recipients.includes(people[2].id))
})
