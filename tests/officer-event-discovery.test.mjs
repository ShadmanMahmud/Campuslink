import assert from 'node:assert/strict'
import React, { act } from 'react'
import { Window } from 'happy-dom'
import { MemoryRouter } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({ url: 'http://localhost' })
for (const key of ['window', 'document', 'Node', 'HTMLElement', 'HTMLSelectElement', 'Event']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? window : window[key] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [club, account, otherClub] = [id(1), id(2), id(3)]
const start = '2026-12-10T02:00:00Z'
const end = '2026-12-10T06:00:00Z'
const now = '2026-12-10T03:00:00Z'
const waiting = id(11), ongoing = id(12)
const row = (event_id, effective_status = 'started') => ({
  event_id, effective_status, club_id: club, club_name: 'Test club',
  title: event_id === waiting ? 'Scheduled workshop' : event_id === ongoing ? 'Live workshop' : 'Other workshop ' + Number(event_id.slice(-4)),
  starts_at: start, ends_at: end, location: 'Workshop Hall', server_now: now,
  campus_kind: 'on_campus', audience: 'club', registration_mode: 'open', fee_myr: 0, capacity: 10, occupied: 2, available_places: 8,
})
let role = 'attendance', source = [row(waiting, 'active'), row(ongoing)], denied = new Set()
let failure
const calls = []
const operationalRoles = new Set(['invitations', 'withdrawal', 'removal', 'walk_ins', 'attendance', 'combined'])
globalThis.__officerDiscovery = {
  rpc(name, args) {
    calls.push([name, args])
    return {
      abortSignal() { return this },
      then(resolve, reject) {
        if (name === 'discover_club_events') {
          assert.equal(args.p_club_id, club)
          const data = args.p_period === 'started' ? source.slice(args.p_offset, args.p_offset + args.p_limit) : []
          return Promise.resolve({ data }).then(resolve, reject)
        }
        assert.equal(name, 'get_club_event_capabilities')
        const event = source.find(entry => entry.event_id === args.p_event_id)
        const error = failure || (denied.has(event.event_id) ? { code: '42501' } : null)
        return Promise.resolve({ error, data: {
          event_id: event.event_id, effective_status: event.effective_status, server_now: now,
          registration_id: null, registration_status: null, confirmed_registration_id: null, pending_invitation_id: null,
          pending_invitation_expires_at: null, invitation_milliseconds_remaining: null,
          is_current_leader: role === 'leader', is_current_organizer: operationalRoles.has(role),
          can_register: false, can_respond: false, can_withdraw: false, can_invite: role === 'invitations',
          can_view_invitations: ['invitations', 'withdrawal', 'combined'].includes(role),
          can_view_participants: role === 'removal', can_manage_participants: false, can_cancel_invitations: false,
          can_edit_arrangements: false, can_cancel_event: false,
        } }).then(resolve, reject)
      },
    }
  },
}
const compile = frontendLoader({ '/lib/supabase.ts': 'export const supabase = globalThis.__officerDiscovery' })
const { default: Events } = await import(await compile('src/clubs/ClubManagementEvents.tsx'))
const host = document.createElement('div')
document.body.append(host)
let root
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 290)) })
async function mount(proposals = false) {
  if (root) await act(async () => root.unmount())
  root = createRoot(host)
  await act(async () => root.render(React.createElement(MemoryRouter, null, React.createElement(Events, { clubId: club, userId: account, proposals }))))
  await act(async () => {
    const select = host.querySelector('select')
    select.value = 'started'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
}
const record = title => host.querySelector(`a[aria-label="Event tools for ${title}"]`)
const click = async label => {
  const button = host.querySelector(`button[aria-label="${label}"]`)
  assert.ok(button && !button.disabled, label)
  await act(async () => button.click())
  await settle()
}

for (role of ['proposal', 'invitations', 'withdrawal', 'removal', 'walk_ins', 'attendance', 'leader', 'combined', 'posting', 'former', 'member']) {
  await mount(['proposal', 'leader', 'combined'].includes(role))
  assert.equal(Boolean(record('Live workshop')), operationalRoles.has(role) || role === 'leader', role)
  assert.equal(host.textContent.includes('Create Event Proposal'), ['proposal', 'leader', 'combined'].includes(role), role)
}
role = 'attendance'
await mount()
assert.equal(record('Live workshop').getAttribute('href'), `/clubs/${club}/events/${ongoing}/manage?tab=participation`)
assert.ok(record('Live workshop').textContent.includes('Ongoing'))
assert.ok(record('Scheduled workshop').textContent.includes('Awaiting commencement'))
role = 'former'
await act(async () => window.dispatchEvent(new Event('focus')))
assert.equal(record('Live workshop'), null, 'A revalidation immediately hides the old view')
await settle()
assert.match(host.textContent, /No manageable Events match/)
role = 'attendance'
await click('Refresh Event tools')
assert.ok(record('Live workshop'), 'A new grant is reflected after refresh')

source = [...Array.from({ length: 8 }, (_, index) => row(id(20 + index))), row(ongoing)]
denied = new Set(source.slice(0, 8).map(entry => entry.event_id))
await mount()
assert.ok(record('Live workshop'), 'One denied page does not hide authorized Events farther into discovery')
assert.equal(host.querySelectorAll('.management-record').length, 1)
assert.ok(calls.some(([name, args]) => name === 'discover_club_events' && args.p_offset === 8))
source = Array.from({ length: 10 }, (_, index) => row(id(20 + index)))
denied.clear()
await mount()
assert.equal(host.querySelectorAll('.management-record').length, 8)
await click('Next')
assert.equal(host.querySelectorAll('.management-record').length, 2)
assert.ok(record('Other workshop 28'), 'The ninth authorized event is not skipped')
await click('Previous')
assert.ok(record('Other workshop 20'))
source = [...Array.from({ length: 32 }, (_, index) => row(id(20 + index))), row(ongoing)]
denied = new Set(source.slice(0, 32).map(entry => entry.event_id))
await mount()
assert.match(host.textContent, /Continue to check more Events/)
await click('Next')
assert.ok(record('Live workshop'))

source = [{ ...row(ongoing), club_id: otherClub }]
await mount()
assert.equal(record('Live workshop'), null)
assert.equal(host.querySelector('[role="alert"]').textContent, 'Could not verify available Event tools.')
source = [row(ongoing)]
failure = { code: 'PGRST301' }
await mount()
assert.ok(host.querySelector('[role="alert"]'), 'A session failure is not shown as an empty authorization result')
await act(async () => root.unmount())
console.log('PASS mixed Event statuses, independent Officer flags, focus revalidation, authorized pagination, and club identity checks (mocked RPCs)')
