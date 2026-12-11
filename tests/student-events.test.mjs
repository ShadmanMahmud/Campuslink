import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import React, { act } from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({ url: 'http://localhost' })
for (const name of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'MouseEvent', 'CustomEvent']) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const intervals = new Map(); let timer = 0
window.setInterval = callback => { intervals.set(++timer, callback); return timer }
window.clearInterval = key => intervals.delete(key)
const user = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222'
const event = '33333333-3333-4333-8333-333333333333', club = '44444444-4444-4444-8444-444444444444'
const invitation = '55555555-5555-4555-8555-555555555555', registration = '66666666-6666-4666-8666-666666666666'
const issued = '2026-11-26T08:30:00Z', starts = '2026-11-26T20:30:00Z', ends = '2026-11-26T21:30:00Z'
const calls = [], confirmations = []
let viewerRole='student'
let notificationRecords=null
let updateStatus='arrangements_changed'
let account = user, registered = false, recordStatus = null, pending = false, inviteStatus = 'pending', essential = false, unavailableHistory = false
let deny = false, invalidDiscovery = false, many = false, failMutation = false, commitThenFail = false, permit = true, confirmAnswer = true
let hold = null, release, slowSearch = null, releaseSearch
window.confirm = message => { confirmations.push(message); return confirmAnswer }
function detail() {
  const result = { event_id: event, club_id: club, club_name: 'Science Club', title: 'Calculator Workshop', status: 'active', essential_only: essential,
    starts_at: starts, ends_at: ends, location: 'Hall A', fee_myr: pending ? 20 : 0, club_status: 'active', frozen_at: null, effective_cancelled_at: null,
    description: essential ? 'SECRET-RESTRICTED-BODY' : 'Authorized description https://taylors.edu.my', audience: 'public', registration_mode: 'open', capacity: 10, occupied: registered ? 1 : 0 }
  return unavailableHistory ? { event_id: event, club_id: club, club_name: 'Science Club', title: 'Your previous event', status: 'cancelled', essential_only: true, historical_details_unavailable: true, description: 'SECRET-MUST-NOT-RENDER' } : result
}
function caps() { return { event_id: event, effective_status: unavailableHistory ? 'cancelled' : 'active', server_now: issued, registration_id: recordStatus ? registration : null,
  registration_status: recordStatus, confirmed_registration_id: registered ? registration : null, pending_invitation_id: pending ? invitation : null,
  pending_invitation_expires_at: pending ? starts : null, invitation_milliseconds_remaining: pending ? 43200000 : null,
  is_current_leader: viewerRole==='leader', is_current_organizer: ['officer','leader'].includes(viewerRole), can_register: permit && !registered && !pending && !unavailableHistory,
  can_respond: pending && permit, can_withdraw: registered && permit, can_invite: false, can_view_participants: ['officer','leader'].includes(viewerRole),
  can_view_invitations: ['officer','leader'].includes(viewerRole), can_manage_participants: false, can_cancel_invitations: false, can_edit_arrangements: false, can_cancel_event: false } }
const mutators = ['register_for_club_event', 'respond_to_club_event_invitation', 'cancel_club_event_registration']
function payload(name, args, owner) {
  if (name === 'discover_club_events') {
    if (args.p_search === 'none') return []
    const state = invalidDiscovery ? 'frozen' : args.p_period === 'upcoming' ? 'active' : args.p_period
    return Array.from({ length: many ? 11 : 1 }, (_, index) => ({ event_id: index ? `77777777-7777-4777-8777-${String(index).padStart(12, '0')}` : event,
      club_id: args.p_club_id ?? club, club_name: 'Science Club', title: `Calculator Workshop ${args.p_offset + index}`, starts_at: starts, ends_at: ends,
      campus_kind: 'off_campus', location: 'Hall A', audience: 'public', registration_mode: 'open', fee_myr: 0,
      capacity: 10, occupied: 2, available_places: 8, effective_status: state, server_now: issued }))
  }
  if (name === 'get_club_event_participation_details') return detail()
  if (name === 'get_club_event_capabilities') return caps()
  if (name === 'get_my_club_events') return owner === user && recordStatus ? [{ registration_id: registration, registration_status: recordStatus,
    confirmed_at: issued, ended_at: registered ? null : ends, event: detail(), can_withdraw: registered && permit }] : []
  if (name === 'get_my_club_event_invitations') return owner === user ? [{ invitation_id: invitation, event: detail(), issuer_name: 'Officer', issued_at: issued,
    expires_at: starts, offered_fee_myr: 20, status: inviteStatus, can_respond: pending && permit }] : []
  if (name === 'get_my_club_event_notifications') return owner!==user?[]:notificationRecords?notificationRecords.slice(args.p_offset,args.p_offset+args.p_limit):[{ notification_id: invitation, event_id: event, status: updateStatus, notice: updateStatus==='arrangements_changed'?'Approved venue changed. Your registration remains valid.':'Fixture notice: '+updateStatus, effective_at: issued, event: detail() }]
  if (name === 'register_for_club_event') { registered = true; recordStatus = 'confirmed'; return { status: 'confirmed', registration_id: registration } }
  if (name === 'respond_to_club_event_invitation') {
    pending = false
    if (args.p_response === 'decline') { inviteStatus = 'declined'; return { status: 'declined' } }
    registered = true; recordStatus = 'confirmed'; inviteStatus = 'accepted'; return { status: 'confirmed', registration_id: registration }
  }
  if (name === 'cancel_club_event_registration') { registered = false; recordStatus = 'cancelled'; return { status: 'cancelled' } }
  throw Error('Unexpected RPC: ' + name)
}
globalThis.__studentEventsClient = { rpc(name, args) {
  const owner = account
  calls.push({ name, args, owner })
  async function run() {
    if (deny && !mutators.includes(name)) return { data: null, error: { code: '42501', message: 'PRIVATE SQL DETAILS' } }
    if (mutators.includes(name) && failMutation) {
      if (commitThenFail) payload(name, args, owner)
      return { data: null, error: { code: 'FETCH_ERROR' } }
    }
    const data = payload(name, args, owner) // snapshot before any test delay
    if (hold && !mutators.includes(name)) await hold
    if (name === 'discover_club_events' && args.p_search === 'slow' && slowSearch) await slowSearch
    return { data, error: null }
  }
  return { abortSignal() { return this }, then(resolve, reject) { return run().then(resolve, reject) } }
} }
const compile = frontendLoader({ '/lib/supabase.ts': 'export const supabase=globalThis.__studentEventsClient' })
const { default: Discovery } = await import(await compile('src/clubs/events/EventDiscoveryPage.tsx'))
const { default: Details } = await import(await compile('src/clubs/events/EventDetailsPage.tsx'))
const { default: Inbox, MyEventsPage, EventUpdatesPage } = await import(await compile('src/clubs/events/StudentEventLists.tsx'))
const { malaysiaDate } = await import(await compile('src/clubs/events/studentEventPresentation.ts'))
const { performStudentEventAction } = await import(await compile('src/clubs/events/studentEventActions.ts'))
assert.ok(malaysiaDate(starts).includes('27 Nov 2026')); assert.ok(malaysiaDate(starts).includes('4:30'))
const host = document.createElement('div'); document.body.append(host)
let root
async function settle() { for (let i = 0; i < 4; i++) await act(async () => { await new Promise(resolve => setImmediate(resolve)) }) }
async function waitSearch() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) }); await settle() }
async function unmount() { if (root) { await act(async () => root.unmount()); root = null } }
async function mount(Component, path = `/clubs/${club}/events/${event}`, owner = user, sibling = null) {
  await unmount(); account = owner; root = createRoot(host)
  const element = React.createElement(React.Fragment, null, React.createElement(Component, { userId: owner }), sibling && React.createElement(sibling, { userId: owner }))
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: [path] },
    React.createElement(Routes, null, React.createElement(Route, { path: path.includes('/events/') ? '/clubs/:clubId/events/:eventId' : path.startsWith('/clubs/' + club) ? '/clubs/:clubId/events' : '*', element })))))
  await settle()
}
const button = label => [...host.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent) === label)
async function click(target) { assert.ok(target, 'Expected button'); await act(async () => target.click()); await settle() }
async function input(target, value) {
  assert.ok(target)
  const prototype = target.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(target, value)
  await act(async () => target.dispatchEvent(new Event(target.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })))
  await waitSearch()
}
function mutationCount() { return calls.filter(call => mutators.includes(call.name)).length }

// Discovery uses full-dataset server filters and ten-row pages with one lookahead.
many = true; await mount(Discovery, '/clubs/events'); await waitSearch()
assert.ok(!host.querySelector('nav[aria-label="Your Event activity"]'), 'Discovery uses primary Clubs navigation')
assert.ok(host.textContent.includes('Calculator Workshop 0'))
assert.ok(!host.textContent.includes('Calculator Workshop 10'))
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_period, 'upcoming')
assert.equal(host.querySelectorAll('.student-event-card').length,10)
assert.ok(!host.textContent.includes('Unreserved places: 8'))
assert.ok(host.querySelector('.student-event-date'))
assert.ok(host.querySelector('.student-event-art'))
assert.equal(host.querySelector('.student-event-card [data-status="active"]'),null)
await click(button('Next')); await waitSearch()
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_offset, 10)
await click(button('Search Event titles')); const search = host.querySelector('input[type=search]')
await input(search, 'CAL')
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_search, 'CAL')
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_offset, 0)
await input(host.querySelectorAll('select')[0], 'completed')
await input(host.querySelectorAll('select')[1], 'latest')
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_period, 'completed')
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_sort, 'latest')
assert.ok(host.querySelector('.student-event-card [data-status="completed"]'))
await input(search, 'none'); assert.ok(host.textContent.includes('No accessible Events match your search.'))
await click(button('Clear filters')); await waitSearch()
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_period, 'upcoming')
slowSearch = new Promise(resolve => { releaseSearch = resolve })
await input(search, 'slow'); await input(search, 'new')
await act(async () => releaseSearch()); await settle()
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_search, 'new')
invalidDiscovery = true; await click(button('Refresh Events')); await waitSearch()
assert.ok(!host.textContent.includes('Calculator Workshop')); assert.ok(host.textContent.includes('unexpected response'))
invalidDiscovery = false; many = false
await mount(Discovery, `/clubs/${club}/events`); await waitSearch()
assert.equal(calls.findLast(call => call.name === 'discover_club_events').args.p_club_id, club)

// No confirmation => no writes. Successful registration refreshes mounted lists.
await mount(Details, undefined, user, MyEventsPage)
assert.ok(host.textContent.includes('Authorized description')); assert.ok(host.textContent.includes('27 Nov 2026'))
assert.ok(!host.textContent.includes('Event Management'))
const initial = mutationCount(); confirmAnswer = false
await click(button('Register for Event')); assert.equal(mutationCount(), initial)
confirmAnswer = true; const listsBefore = calls.filter(call => call.name === 'get_my_club_events').length
await click(button('Register for Event'))
assert.equal(mutationCount(), initial + 1)
assert.ok(host.textContent.includes('Registration confirmed'))
assert.ok(calls.filter(call => call.name === 'get_my_club_events').length > listsBefore)
assert.ok(button('Withdraw registration'))
await click(button('Withdraw registration'))
assert.equal(recordStatus, 'cancelled'); assert.ok(host.textContent.includes('Registration cancelled'))
assert.ok(confirmations.at(-1).includes('refunds'))

// Double click/preflight: one write only while the first action is pending.
await mount(Details); const beforeDouble = mutationCount()
hold = new Promise(resolve => { release = resolve })
await act(async () => { button('Register for Event').click(); button('Register for Event')?.click() })
assert.equal(mutationCount(), beforeDouble)
await act(async () => { hold = null; release() }); await settle()
assert.equal(mutationCount(), beforeDouble + 1)

// Essential-only fields are not recovered from malicious extra JSON or cache.
const photoReads = calls.filter(call => call.name === 'get_club_event_images').length
essential = true; await mount(Details)
assert.ok(host.textContent.includes('Only essential attendance')); assert.ok(!host.textContent.includes('SECRET-RESTRICTED-BODY'))
assert.ok(!host.textContent.includes('Capacity:')); assert.ok(!host.textContent.includes('Audience:'))
assert.equal(calls.filter(call => call.name === 'get_club_event_images').length,photoReads)
unavailableHistory = true; await mount(Details)
assert.ok(host.textContent.includes('Historical arrangements are unavailable')); assert.ok(!host.textContent.includes('SECRET-MUST-NOT-RENDER'))
unavailableHistory = false; essential = false; deny = true
await mount(Details); assert.ok(host.textContent.includes('access has changed')); assert.ok(!host.textContent.includes('PRIVATE SQL DETAILS'))
assert.ok(!host.textContent.includes('Authorized description')); deny = false

// A server commit with a lost response must not be retried automatically.
registered = false; recordStatus = null; failMutation = true; commitThenFail = true
await mount(Details); const beforeFailure = mutationCount()
await click(button('Register for Event'))
assert.equal(mutationCount(), beforeFailure + 1)
assert.ok(host.textContent.includes('No action will be retried automatically'))
assert.equal(button('Withdraw registration').disabled, true)
failMutation = false; commitThenFail = false
await click(button('Withdraw registration')); assert.equal(mutationCount(), beforeFailure + 1)
await click(button('Reload current state')); assert.equal(button('Withdraw registration').disabled, false)
assert.equal(mutationCount(), beforeFailure + 1)

// Server expiry, not the browser clock, controls invitation response availability.
registered = false; recordStatus = null; pending = true; inviteStatus = 'pending'
const beforeWrongRecipient = mutationCount()
await assert.rejects(performStudentEventAction(event, { kind: 'accept', invitation: other }, new AbortController().signal, () => true), error => error.code === 'PT409')
assert.equal(mutationCount(), beforeWrongRecipient, 'A forwarded/stale invitation ID must not be submitted')
await mount(Inbox); assert.ok(host.textContent.includes('Expires')); assert.ok(button('Accept Event Invitation'))
assert.ok(host.textContent.includes('RM')); assert.ok(host.textContent.includes('not verified here'))
pending = false; inviteStatus = 'expired'; const beforeExpiry = mutationCount()
await click(button('Accept Event Invitation'))
assert.equal(mutationCount(), beforeExpiry); assert.ok(host.textContent.includes('expired'))
assert.ok(!button('Accept Event Invitation'))
pending = true; inviteStatus = 'pending'; await mount(Inbox)
await click(button('Decline Event Invitation')); assert.equal(inviteStatus, 'declined')
assert.ok(host.textContent.includes('Event invitation declined'))
pending = true; inviteStatus = 'pending'; await mount(Inbox)
await click(button('Accept Event Invitation')); assert.equal(inviteStatus, 'accepted')
assert.ok(host.textContent.includes('Registration confirmed')); assert.ok(confirmations.at(-1).includes('does not verify payment'))
const beforeWrongRegistration = mutationCount()
await assert.rejects(performStudentEventAction(event, { kind: 'withdraw', registration: other }, new AbortController().signal, () => true), error => error.code === 'PT409')
assert.equal(mutationCount(), beforeWrongRegistration)
inviteStatus = 'invalidated'; pending = false; await mount(Inbox)
assert.ok(host.textContent.includes('invalidated')); assert.ok(!button('Accept Event Invitation'))

// Independent server capability fixtures: platform administration grants no student-page organizer controls.
for(const role of ['student','member','officer','leader','administrator']){viewerRole=role;await mount(Details);assert.equal(host.textContent.includes('Manage Event'),['officer','leader'].includes(role));assert.equal(host.textContent.includes('Leader Lifecycle Controls and History'),false)}
viewerRole='student';registered=true;recordStatus='confirmed';unavailableHistory=true;permit=false;await mount(Details);assert.ok(host.textContent.includes('This Event is cancelled'));assert.ok(host.textContent.includes('confirmed'));const personalRecord=host.querySelector('details.event-personal-record');assert.equal(personalRecord?.open,false);assert.equal(personalRecord.querySelector('summary').textContent,'My participation record');assert.ok(!button('Register for Event'));assert.ok(!button('Accept Event Invitation'));unavailableHistory=false;permit=true;
// Updates use backend notices without unread counts or delivery claims.
await mount(EventUpdatesPage)
assert.ok(!host.querySelector('nav[aria-label="Your Event activity"]'), 'Updates use primary Clubs navigation')
assert.ok(host.textContent.includes('Approved venue changed. Your registration remains valid.'))
assert.ok(!host.textContent.includes('unread'))
for(const noticeStatus of ['frozen','resumed','cancelled','arrangements_changed','completed','club_paused','club_resumed']){updateStatus=noticeStatus;await mount(EventUpdatesPage);assert.ok(host.textContent.includes(noticeStatus==='arrangements_changed'?'Approved venue changed. Your registration remains valid.':'Fixture notice: '+noticeStatus));assert.equal(calls.filter(c=>c.name==='get_my_club_event_notifications').at(-1).args.p_offset,0)}
updateStatus='arrangements_changed'
notificationRecords=[{notification_id:invitation,event_id:event,status:'venue_reclaimed',notice:'Historical reclamation notice',effective_at:issued,
  event:{title:'University venue update',club_name:'University Event',current_status_unavailable:true}}]
await mount(EventUpdatesPage)
assert.ok(host.textContent.includes('Historical reclamation notice'))
assert.ok(!host.textContent.includes('Current Event status'))
assert.ok(!host.querySelector('.event-update-card a'))
const noticeId = n => '88888888-8888-4888-8888-' + String(n).padStart(12,'0')
const otherEventId = n => '99999999-9999-4999-8999-' + String(n).padStart(12,'0')
const notice = (notification_id,event_id,status,effective_at,body) => ({notification_id,event_id,status,notice:body,effective_at,event:{...detail(),event_id}})
notificationRecords=[
  ...Array.from({length:51},(_,i)=>notice(noticeId(100+i),event,'frozen',issued,'Old freeze '+i)),
  notice(noticeId(1),event,'arrangements_changed','2026-11-26T08:30:01.000001Z','Rescheduled notice'),
  notice(noticeId(2),event,'cancelled','2026-11-26T08:30:01.000002Z','Latest cancellation'),
  ...Array.from({length:11},(_,i)=>notice(noticeId(i+20),otherEventId(i),'completed',issued,'Separate event '+i)),
]
await mount(EventUpdatesPage)
assert.ok(host.textContent.includes('Latest cancellation'))
assert.ok(!host.textContent.includes('Old freeze'))
assert.ok(!host.textContent.includes('Rescheduled notice'))
assert.equal(host.querySelectorAll('.event-update-card').length,10)
assert.deepEqual(calls.filter(c=>c.name==='get_my_club_event_notifications').slice(-2).map(c=>c.args.p_offset),[0,49])
await click(button('Next'))
assert.equal(host.querySelectorAll('.event-update-card').length,2)
assert.ok(!host.textContent.includes('Latest cancellation'))
notificationRecords=[];await mount(EventUpdatesPage);assert.ok(host.textContent.includes('No Event updates yet.'));notificationRecords=null;await mount(EventUpdatesPage);
assert.ok(host.querySelector(`a[href="/clubs/${club}/events/${event}"]`))

// A historical transition is separate from current Event status; one title/link per notice.
notificationRecords=[{notification_id:invitation,event_id:event,status:'frozen',notice:'Historical freeze notice',effective_at:issued,event:{...detail(),status:'cancelled'}}];await mount(EventUpdatesPage);let noticeCard=host.querySelector('article[aria-label="Event frozen"]');assert.ok(noticeCard);assert.equal(noticeCard.querySelectorAll('h3').length,1);assert.equal(noticeCard.querySelectorAll('a').length,1);assert.ok(noticeCard.textContent.includes('Event frozen'));assert.ok(noticeCard.querySelector('.event-update-current').textContent.includes('Cancelled'));assert.ok(noticeCard.textContent.includes('Current Event status'));assert.ok(!noticeCard.textContent.includes('Previous:'));assert.ok(!noticeCard.textContent.includes('delivered'));
for(const role of ['student','member','officer','leader','administrator']){viewerRole=role;await mount(EventUpdatesPage);assert.equal(host.querySelectorAll('form').length,0);assert.ok(host.textContent.includes('Historical freeze notice'));assert.ok(!host.textContent.includes('Freeze Event'))}
account=other;await act(async()=>root.render(React.createElement(MemoryRouter,null,React.createElement(EventUpdatesPage,{userId:other}))));await settle();assert.ok(!host.textContent.includes('Historical freeze notice'));assert.ok(host.textContent.includes('No Event updates yet.'));account=user;viewerRole='student';notificationRecords=null;

// Account changes remove previous account rows and ignore delayed old responses.
await mount(MyEventsPage); assert.ok(host.textContent.includes('Calculator Workshop'))
assert.ok(!host.querySelector('nav[aria-label="Your Event activity"]'),'My Events uses primary Clubs navigation')
hold = new Promise(resolve => { release = resolve })
await act(async () => window.dispatchEvent(new Event('focus')))
account = other
await act(async () => root.render(React.createElement(MemoryRouter, null, React.createElement(MyEventsPage, { userId: other }))))
assert.ok(!host.textContent.includes('Calculator Workshop'))
await act(async () => { hold = null; release() }); await settle()
assert.ok(!host.textContent.includes('Calculator Workshop'))
assert.ok(host.textContent.includes('You have no Event registrations yet.'))

// Navigating away during preflight must not submit later to the old account.
registered = false; recordStatus = null; await mount(Details)
hold = new Promise(resolve => { release = resolve }); const beforeAbort = mutationCount()
await act(async () => button('Register for Event').click())
await unmount(); await act(async () => { hold = null; release() }); await settle()
assert.equal(mutationCount(), beforeAbort)
assert.equal(intervals.size, 0)
console.log('PASS student Event discovery, details/privacy, confirmations, registration/withdrawal, invitation expiry, updates, account isolation and uncertain-request recovery (mounted mocks)')
