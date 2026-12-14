import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({ url: 'http://localhost' })
for (const name of ['window', 'document', 'HTMLElement', 'Event', 'MouseEvent']) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.__eventTestReact = React
const intervals = new Map(); let timer = 0
window.setInterval = callback => { intervals.set(++timer, callback); return timer }
window.clearInterval = id => intervals.delete(id)
const uid = '11111111-1111-4111-8111-111111111111'
const adminId = '22222222-2222-4222-8222-222222222222'
const verified = id => ({ user: { id, email: 'student@sd.taylors.edu.my', email_confirmed_at: '2026-11-26T00:00:00Z' } })
let session = verified(uid); let adminAllowed = false
const listeners = new Set(); const calls = []
globalThis.__eventRouteClient = {
  from() { return { select() { return this }, eq() { return this }, abortSignal() { return this }, async maybeSingle() { return { data: { full_name:'Fixture Student',course:'Computer Science' }, error:null } } } },
  auth: { onAuthStateChange(callback) { listeners.add(callback); queueMicrotask(() => callback('INITIAL_SESSION', session)); return { data: { subscription: { unsubscribe() { listeners.delete(callback) } } } } }, async signOut() { return { error: null } } },
  rpc(name) {
    calls.push(name)
    if (name === 'campuslink_student_domains') return { abortSignal: async () => ({ data: ['sd.taylors.edu.my'], error: null }) }
    const run = async () => name === 'get_admin_university_venue' ? {error:null,data:{venue:{venue_id:uid,name:'Test University Venue',capacity:100,enabled:true,version:1,availability_source:'manual',availability_reference:null},policy:{timezone:'Asia/Kuala_Lumpur',opens:'08:00',closes:'24:00',enforced:true}}} : name === 'get_admin_event_administration_version' ? {error:{code:'PGRST202'},data:null} : ({ error: null, data: name === 'get_my_clubs_admin_status' ? adminAllowed && session?.user.id === adminId
      : name === 'get_my_club_post_tools' || name === 'has_club_post_image_cleanup' ? false
      : name === 'get_my_club_officer_permissions' ? { can_post: false, manage_invitations: false, manage_members: false } : [] })
    return { abortSignal() { return this }, single: run, then(resolve, reject) { return run().then(resolve, reject) } }
  },
}
const stub = label => `export default function Stub(){return globalThis.__eventTestReact.createElement('h2',null,${JSON.stringify(label)})}`
const compile = frontendLoader({
  '/lib/supabase.ts': 'export const supabase=globalThis.__eventRouteClient',
  '/auth/AuthPage.tsx': `export default function Auth({mode}){return globalThis.__eventTestReact.createElement('h2',null,mode==='signup'?'Sign up':'Log in')}`,
  '/profile/StudentHome.tsx': stub('Student Home'), '/profile/ProfilePage.tsx': stub('Profile'), '/marketplace/Marketplace.tsx': stub('Marketplace'),
  '/clubs/ClubsAdmin.tsx': stub('Admin Dashboard'), '/clubs/ClubMembers.tsx': stub('Member directory'),
  '/clubs/ClubOfficers.tsx': stub('Manage Officers'), '/clubs/ClubManagementPages.tsx': stub('Existing club management'),
  '/clubs/ClubInvitations.tsx': `export function MyInvitations(){return globalThis.__eventTestReact.createElement('h2',null,'My Invitations')} export function PendingInvitations(){return globalThis.__eventTestReact.createElement('h2',null,'Pending Invitations')}`,
  '/clubs/ClubStudentPages.tsx': ['ExploreClubs', 'MyClubs', 'ClubApplications', 'ClubDetails'].map(name => `export function ${name}(){return globalThis.__eventTestReact.createElement('h2',null,'${name}')}`).join('\n'),
})
const { default: App, RequireStudent } = await import(await compile('src/App.tsx'))
const { eventRoutes, adminEventRoutes } = await import(await compile('src/clubs/events/eventRoutes.ts'))
const { default: useEventRead } = await import(await compile('src/clubs/events/useEventRead.ts'))
const host = document.createElement('div'); document.body.append(host)
let root
async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
}
async function unmount() { if (root) { await act(async () => root.unmount()); root = null } }
async function mount(path, next = verified(uid)) {
  await unmount(); session = next; root = createRoot(host)
  await act(async () => root.render(React.createElement(MemoryRouter, { initialEntries: [path] }, React.createElement(App))))
  await settle()
}
function heading(value) { return [...host.querySelectorAll('h1,h2')].some(item => item.textContent === value) }
for (const route of eventRoutes) {
  const path = '/clubs/' + route.path.replaceAll(':clubId', uid).replaceAll(':eventId', uid).replaceAll(':venueId',uid).replaceAll(':bookingId',uid).replaceAll(':revisionId',uid).replaceAll(':planId', uid)
  await mount(path)
  assert.ok(route.path.includes(':venueId') ? host.querySelector('h2') : heading(route.path.endsWith('/lifecycle') && route.path.startsWith(':clubId') ? 'Event Management' : route.title), path)
  if (route.path.startsWith(':clubId/')) {
    const links=[...host.querySelectorAll('nav[aria-label="Club activity sections"] a')]
    assert.deepEqual([...host.querySelectorAll('nav[aria-label="Club sections"] a')].map(link=>link.textContent),['Club Home','Announcements','Events','About'])
    assert.equal(links.length,0)
    assert.ok(!host.querySelector('nav[aria-label="Clubs and Societies"]'))
    assert.ok(host.querySelector('nav[aria-label="Breadcrumb"]'))
  }
  if (![':clubId/events/:eventId/lifecycle', ':clubId/events/:eventId/manage', ':clubId/event-plans/new', ':clubId/event-plans/:planId/arrangements', ':clubId/event-plans/:planId/arrangements/history', ':clubId/event-proposals', ':clubId/event-proposals/new', ':clubId/event-proposals/:planId', 'events', 'my-events', 'event-updates', ':clubId/events', ':clubId/events/:eventId'].includes(route.path)) assert.ok(host.textContent.includes('Coming soon.'), path)
  assert.ok(!host.textContent.includes(uid), 'Account/record UUID must not be a shell identity')
  assert.ok(!host.querySelector('form'), 'Stage 1 must not expose forms')
}
await mount('/events')
assert.ok(heading('Campus Activity') && heading('Club Events'))
assert.equal(host.querySelector('nav[aria-label="Campus sections"] a[href="/events"]')?.textContent,'Campus Activity')
assert.ok(!host.querySelector('nav[aria-label="Your Event activity"]'))
await mount('/clubs/events')
const primary=[...host.querySelectorAll('nav[aria-label="Clubs and Societies"] a')]
assert.deepEqual(primary.slice(0,7).map(a=>a.getAttribute('href')),['/clubs','/clubs/mine','/clubs/events','/clubs/my-events','/clubs/event-updates','/clubs/invitations','/clubs/applications'])
assert.ok(!host.querySelector('nav[aria-label="Your Event activity"]'))
await mount('/events')
assert.ok(host.querySelector('a[href="/events/announcements"]'))
const before = calls.length
await act(async () => host.querySelector('a[href="/events/announcements"]').dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })))
await settle()
assert.ok(heading('Club Announcements'))
await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
assert.ok(calls.slice(before).includes('get_public_club_posts'), 'Use the existing announcement feed')
assert.ok(host.querySelector('a[href="/events"]'))
await mount('/events/announcements')
assert.ok(heading('Club Announcements'), 'Direct link to original announcement experience')
for (const [path, expected] of [
  ['/clubs', 'ExploreClubs'], ['/clubs/mine', 'MyClubs'], ['/clubs/applications', 'ClubApplications'],
  ['/clubs/invitations', 'My Invitations'], [`/clubs/${uid}`, 'ClubDetails'], [`/clubs/${uid}/members`, 'Member directory'],
  [`/clubs/${uid}/officers`, 'Manage Officers'], [`/clubs/${uid}/settings`, 'Existing club management'],
  [`/clubs/${uid}/invitations`, 'Existing club management'], [`/clubs/${uid}/invitations/pending`, 'Pending Invitations'],
  ['/marketplace', 'Marketplace'], ['/profile', 'Profile'],
]) { await mount(path); assert.ok(heading(expected), path) }
await mount(`/clubs/${uid}/posts`)
assert.ok(heading('Announcements')); assert.ok(host.querySelector('button[aria-label="Search posts by title"]'))
await mount(`/clubs/${uid}/posts/${uid}`)
assert.ok(host.textContent.includes('This post was deleted, is unavailable, or you no longer have access.'))
for (const route of adminEventRoutes) {
  const path = '/clubs/admin/' + route.path.replaceAll(':planId', uid).replaceAll(':requestId', uid).replaceAll(':postId', uid).replaceAll(':eventId', uid).replaceAll(':venueId',uid).replaceAll(':bookingId',uid).replaceAll(':revisionId',uid)
  adminAllowed = false; await mount(path)
  assert.ok(host.textContent.includes('only to CampusLink administrators'), path)
  assert.ok(!heading(route.title))
  adminAllowed = true; await mount(path, verified(adminId))
  assert.ok(route.path.includes(':venueId') ? host.querySelector('h2') : heading(route.path.endsWith('/lifecycle') && route.path.startsWith(':clubId') ? 'Event Management' : route.title), path)
  assert.ok(host.querySelector('nav[aria-label="Administrator tools"]'))
}
assert.ok(!calls.some(name => name === 'issue_club_event_invitation' || name === 'review_club_event_arrangements' || name === 'freeze_club_event'), 'Route navigation must never perform mutations')
// Administrator revocation removes the protected subtree and navigation on focus.
adminAllowed = false
await act(async () => window.dispatchEvent(new Event('focus'))); await settle()
assert.ok(host.textContent.includes('only to CampusLink administrators'))
assert.ok(!host.querySelector('nav[aria-label="Administrator tools"]'))
adminAllowed = true; await mount('/clubs/admin/events', verified(adminId))
await act(async () => { session = verified(uid); for (const listener of listeners) listener('SIGNED_IN', session) }); await settle()
assert.ok(!heading('Event Inspection')); assert.ok(host.textContent.includes('only to CampusLink administrators'))
await mount('/events', null); assert.ok(heading('Log in'))
await mount('/clubs/events', { user: { ...verified(uid).user, email_confirmed_at: null } })
assert.ok(host.textContent.includes('Verify your student email')); assert.ok(!heading('Club Events'))
await mount('/events/announcements', { user: { ...verified(uid).user, email: 'student@example.com' } })
assert.ok(!heading('Club Announcements')); assert.ok(host.textContent.includes('@sd.taylors.edu.my'))
await mount('/')
assert.ok(heading('Student Home'), 'Verified students reach the new Home dashboard')

// Actual guard: pending session renders no protected subtree.
await unmount(); root = createRoot(host)
await act(async () => root.render(React.createElement(MemoryRouter, null, React.createElement(RequireStudent, { session: undefined }, React.createElement('p', null, 'PROTECTED')))))
assert.ok(host.textContent.includes('Checking your session')); assert.ok(!host.textContent.includes('PROTECTED'))
await unmount()

function Probe({ userId, load, revision = 0 }) {
  const result = useEventRead(userId, load, revision)
  return React.createElement('p', null, result?.data ?? result?.error ?? 'Loading')
}
root = createRoot(host)
const loadA = async () => 'PRIVATE ACCOUNT A'
await act(async () => root.render(React.createElement(Probe, { userId: uid, load: loadA }))); await settle()
assert.ok(host.textContent.includes('PRIVATE ACCOUNT A'))
let release
const loadB = () => new Promise(resolve => { release = resolve })
await act(async () => root.render(React.createElement(Probe, { userId: adminId, load: loadB })))
assert.ok(!host.textContent.includes('PRIVATE ACCOUNT A'), 'Clear old account data during new account load')
await act(async () => release('PRIVATE ACCOUNT B')); await settle()
assert.ok(host.textContent.includes('PRIVATE ACCOUNT B'))
const denied = async () => { throw { code: '42501' } }
await act(async () => root.render(React.createElement(Probe, { userId: adminId, load: denied }))); await settle()
assert.ok(!host.textContent.includes('PRIVATE ACCOUNT B')); assert.ok(host.textContent.includes('access has changed'))
let stale
const slow = () => new Promise(resolve => { stale = resolve })
await act(async () => root.render(React.createElement(Probe, { userId: uid, load: slow })))
await act(async () => root.render(React.createElement(Probe, { userId: adminId, load: denied }))); await settle()
await act(async () => stale('STALE PRIVATE RESULT')); await settle()
assert.ok(!host.textContent.includes('STALE PRIVATE RESULT'))
await unmount(); assert.equal(intervals.size, 0)
console.log('PASS Event/activity routes, existing route regressions, verified/admin guards, navigation and private-state clearing (mounted mocks)')
