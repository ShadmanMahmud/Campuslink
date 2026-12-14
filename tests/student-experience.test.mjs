import assert from 'node:assert/strict'
import { test } from 'node:test'
import React, { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Window } from 'happy-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({ url: 'http://localhost' })
for (const key of ['window', 'document', 'HTMLElement', 'Event', 'HTMLInputElement', 'Node']) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
let account = 'first'
let saveFails = true
let release
let profileLoadFails = false
let savedFields
const profile = { id: 'first', full_name: 'First Student', course: 'Computing', university: 'University', student_id: '123', email: 'student@example.edu' }
const future = '2099-04-01T10:00:00Z'
const event = { event_id:'event', club_id:'joined', title:'Upcoming fixture', status:'active', club_status:'active', starts_at:future, location:'LT20' }
const post = { post_id:'post', club_id:'joined', title:'Joined club update', club_name:'Fixture Club', created_at:future }
globalThis.__studentExperience = {
  loadStudentProfileName: async id => id === 'first' ? 'First Student' : 'Second Student',
  loadStudentProfile: async () => {
    if (profileLoadFails) throw Error('Fixture profile read failed')
    return profile
  },
  saveStudentProfile: async (id, fields) => {
    assert.equal(id, profile.id)
    savedFields = fields
    if (saveFails) throw Error('fixture')
    return fields
  },
  getMyEvents: async filter => {
    assert.equal(filter.limit, 12)
    if (account === 'empty') return []
    if (account === 'error') throw Error('Fixture event read failed')
    await new Promise(resolve => { release = resolve })
    return [event, { ...event, event_id:'cancelled', title:'Cancelled fixture', status:'cancelled' },
      { ...event, event_id:'private', title:'Restricted location', essential_only:true }].map(event => ({ registration_status:'confirmed', event }))
  },
  discoverEvents: async () => [],
  getMyEventInvitations: async () => account === 'first' ? [{ invitation_id:'invite', can_respond:true, expires_at:future, event }] : [],
  getInvitations: async () => ({ invitations:[], asOf:Date.now() }),
  getLatestEventNotifications: async () => account === 'first' ? [
    { notification_id: 'notice', event_id:'event',status:'arrangements_changed',event, notice: 'Venue confirmed', effective_at:future },
    { notification_id:'old-cancelled',event_id:'past-cancelled',status:'cancelled',
      event:{...event,status:'cancelled',title:'Prior briefing'},notice:'Full cancellation notice',effective_at:'2021-01-01T00:00:00Z' },
    { notification_id:'old-routine',event_id:'past-routine',status:'arrangements_changed',
      event:{...event,title:'Old scheduling notice'},notice:'Old text',effective_at:'2021-01-01T00:00:00Z' },
    { notification_id: 'older', event_id:'older-event',status:'arrangements_changed',event: { ...event, title: 'Earlier event notice', current_status_unavailable: true }, notice: 'See the Event Updates feed', effective_at:future },
  ] : [],
  getMyTerms: async () => account !== 'first' ? { terms:[], asOf:0 } :
    { terms:[{club_id:'joined', started_at:'2020-01-01', clubs:{ status:'active' }}], asOf:Date.now() },
  rpc: async () => account==='first' ? [post] : [],
}
const mocks = {
  '/lib/supabase.ts':'export const supabase = new Proxy({}, { get(){ throw Error("Disabled photos must not access Supabase") } })',
  '/clubs/officersApi.ts':'export async function getOfficerAppointments(){return []}',
  '/clubs/events/EventPhotos.tsx':'export function EventPhotos(){return null}',
  '/clubs/leadershipInvitationsApi.ts':'export async function getLeadershipInvitations(){return []}',
  '/announcements/universityAnnouncementsApi.ts':'export async function listAnnouncements(){return []}',
  '/forums/forumApi.ts':'export async function listForumQuestions(){return []}',
  '/marketplace/ListingPhoto.tsx':'export default function ListingPhoto(){return null}',
  '/marketplace/marketplaceApi.ts':'export async function browseListings(){return {items:[]}}; export function safePhotoPaths(){return []}',
}
for (const [path, names] of Object.entries({
  '/profile/studentProfile.ts': 'loadStudentProfileName,loadStudentProfile,saveStudentProfile',
  '/clubs/events/eventParticipationApi.ts': 'getMyEvents,getMyEventInvitations,discoverEvents',
  '/clubs/events/eventLifecycleApi.ts': 'getLatestEventNotifications',
  '/clubs/invitationsApi.ts': 'getInvitations',
  '/clubs/membershipApi.ts': 'getMyTerms',
  '/clubs/postsApi.ts': 'rpc',
})) mocks[path] = 'export const {' + names + '} = globalThis.__studentExperience'
const compile = frontendLoader(mocks)
const { default: Home } = await import(await compile('src/profile/StudentHome.tsx'))
const { default: Profile } = await import(await compile('src/profile/ProfilePage.tsx'))
const { StudentProfileView } = await import(await compile('src/profile/StudentProfileView.tsx'))
const { photoCropBounds } = await import(await compile('src/photos/identityPhotoCrop.ts'))

test('club branding and the account menu show authorized photos and follow edits without a reload', async () => {
  const club = { id: 'club', name: 'Fixture Club', status: 'active', description: 'Synthetic club' }
  const slots = new Map([
    ['club_avatar:club', { version: 1, image: new Blob(['logo']) }],
    ['club_cover:club', { version: 1, image: new Blob(['cover']) }],
    ['student_avatar:owner', { version: 1, image: new Blob(['student']) }],
  ])
  const reads = []
  const lookup = (kind, subject) => `${kind}:${subject}`
  const store = (kind, subject, version, image) => {
    assert.equal(slots.get(lookup(kind, subject))?.version, version)
    slots.set(lookup(kind, subject), { version: version + 1, image })
  }
  globalThis.__photoRendering = {
    React,
    readIdentityPhoto: async (kind, subject) => {
      reads.push(lookup(kind, subject))
      const slot = slots.get(lookup(kind, subject))
      return { version: slot?.version ?? 0, image: slot?.image, asset_id: slot?.image ? 'fixture' : null, can_manage: true, uploads_enabled: true }
    },
    downloadIdentityPhoto: async (_kind, slot) => slot.image,
    saveIdentityPhoto: async (_actor, ...args) => store(...args),
    removeIdentityPhoto: async (_actor, ...args) => store(...args),
  }
  const photos = frontendLoader({
    '/photos/identityPhotoApi.ts': `export const {readIdentityPhoto, downloadIdentityPhoto, saveIdentityPhoto, removeIdentityPhoto}=globalThis.__photoRendering;
      export const showIdentityPhotos=true, showMarketplacePeerAvatars=false, showClubMessagingPeerAvatars=false, peerAvatarLabels={};
      export async function readPeerAvatarConsents(){return []}; export const setAvatarVisibility=()=>{}, setPeerAvatarConsent=()=>{};`,
    '/photos/IdentityPhotoEditor.tsx': `const {React}=globalThis.__photoRendering; export default function Editor({label, version, save, remove}) {
      return React.createElement('span', null,
        React.createElement('button', {onClick:()=>save(new Blob(['replacement']),version,()=>{})}, 'Replace '+label),
        React.createElement('button', {onClick:()=>remove(version)}, 'Remove '+label)); }`,
  })
  const { StudentClubCard, StudentClubHero } = await import(await photos('src/clubs/StudentClubVisuals.tsx'))
  const { IdentityPhotoSlot } = await import(await photos('src/photos/IdentityPhotoSlot.tsx'))
  const { default: AccountMenu } = await import(await photos('src/workspaces/AccountMenu.tsx'))
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const h = React.createElement
  const account = src => h(AccountMenu, { pathname: '/clubs', profileName: 'Owner Student', verifiedStudent: true, photoSrc: src })
  function render(actor = 'owner') {
    return act(async () => root.render(h(MemoryRouter, null,
      h(StudentClubCard, { club, userId: actor }), h(StudentClubHero, { club, userId: actor }),
      h(StudentClubCard, { club: { ...club, id: 'inactive', status: 'archived' }, userId: actor }),
      h(IdentityPhotoSlot, { actorId: actor, subject: actor, kind: 'student_avatar', label: 'Account photo' }, account),
      h(IdentityPhotoSlot, { actorId: actor, subject: 'owner', kind: 'student_avatar', label: 'Profile photo', manage: true }, (_src, editor) => editor),
    )))
  }
  const image = async selector => {
    const src = container.querySelector(selector)?.getAttribute('src')
    return src ? (await fetch(src)).text() : undefined
  }
  const click = label => act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === label).click())
  const cardCover = '.student-club-card .student-club-cover img'
  const cardLogo = '.student-club-card .student-club-logo img'
  const trigger = '.workspace-avatar-trigger img'
  const panel = '.workspace-account-profile img'
  const originalEvent = globalThis.CustomEvent
  globalThis.CustomEvent = window.CustomEvent
  try {
    await render()
    assert.equal(await image(cardCover), 'cover')
    assert.equal(await image(cardLogo), 'logo')
    assert.equal(await image('.student-club-hero .student-club-cover img'), 'cover')
    assert.equal(await image(trigger), 'student')
    assert.equal(await image(panel), 'student')
    assert.equal(reads.some(key => key.endsWith(':inactive')), false)
    await click('Replace Club cover')
    await click('Replace Club logo')
    await click('Replace Profile photo')
    for (const selector of [cardCover, cardLogo, trigger, panel]) assert.equal(await image(selector), 'replacement')
    await click('Remove Club cover')
    await click('Remove Club logo')
    await click('Remove Profile photo')
    for (const selector of [cardCover, cardLogo, trigger, panel]) assert.equal(await image(selector), undefined)
    slots.set('student_avatar:owner', { version: 4, image: new Blob(['restored']) })
    await act(async () => window.dispatchEvent(new Event('focus')))
    assert.equal(await image(trigger), 'restored')
    const ownReads = reads.filter(key => key === 'student_avatar:owner').length
    await render('different-account')
    assert.equal(await image(trigger), undefined)
    assert.equal(reads.filter(key => key === 'student_avatar:owner').length, ownReads)
    await render('owner')
    assert.equal(await image(panel), 'restored')
  } finally {
    await act(() => root.unmount())
    container.remove()
    globalThis.CustomEvent = originalEvent
    delete globalThis.__photoRendering
  }
})

test('photo crops match the avatar and cover frames and keep zoomed edges inside the source', () => {
  const landscape = { width: 1600, height: 600 }
  assert.deepEqual(photoCropBounds(landscape, 1, { x: 0, y: 0, zoom: 1 }), { width: 600, height: 600, left: 500, top: 0 })
  const cover = photoCropBounds(landscape, 8 / 3, { x: 1, y: 1, zoom: 2 })
  assert.deepEqual(cover, { width: 800, height: 300, left: 800, top: 300 })
  assert.deepEqual(photoCropBounds({ width: 600, height: 1600 }, 1, { x: -2, y: 2, zoom: 1 }),
    { width: 600, height: 600, left: 0, top: 1000 })
})
const h = React.createElement
const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)
const render = (Component, id) => act(async () => root.render(h(MemoryRouter, null, h(Component, { key:id, userId:id }))))
const click = label => act(async () => [...host.querySelectorAll('button')].find(btn => btn.textContent === label).click())

test('Home scopes reads to the account and uses authorized links and separate loading and empty states', async () => {
  await render(Home, 'first')
  assert.match(host.querySelector('.cl-editorial-header h1').textContent, /, First$/)
  assert.ok(host.querySelector('.cl-editorial-media svg[aria-hidden="true"][focusable="false"]'))
  assert.equal(host.querySelector('.cl-editorial-media img'), null)
  assert.match(host.textContent, /Loading campus activity/)
  assert.ok(host.querySelector('a[href="/clubs/invitations#event-invitations"]'))
  assert.ok(host.querySelector('a[href="/clubs/joined/posts/post"]'))
  await act(async () => release())
  assert.match(host.textContent, /Confirmed ·/)
  assert.deepEqual([...host.querySelectorAll('.dynamic-home h2')].map(heading=>heading.textContent),
    ['Requires your attention','My Event updates','From your clubs','Upcoming Events'])
  assert.ok(host.querySelector('a[href="/clubs/event-updates"]'))
  assert.ok(host.querySelector('a[href="/clubs/joined/events/event"]'))
  assert.match(host.textContent,/Event cancelled.*Prior briefing/s)
  assert.doesNotMatch(host.textContent, /Cancelled fixture|Restricted location|Full cancellation notice|Old scheduling notice/)
  account = 'empty'
  await render(Home, 'second')
  assert.doesNotMatch(host.textContent, /Upcoming fixture|Joined club update|, First/)
  assert.match(host.querySelector('.cl-editorial-header h1').textContent, /, Second$/)
  assert.equal(host.querySelectorAll('.dynamic-home h2').length,0)
  assert.deepEqual([...host.querySelectorAll('nav[aria-label="Campus discovery"] a')].map(link => link.getAttribute('href')),
    ['/marketplace','/clubs','/events','/academic-forums'])
  account = 'error'
  await render(Home, 'third')
  assert.match(host.querySelector('[role="alert"]').textContent, /Some campus activity could not be loaded/)
  assert.doesNotMatch(host.textContent, /Find your first campus activity/)
  account = 'empty'
  await click('Retry')
  assert.equal(host.querySelector('[role="alert"]'), null)
})

test('Profile keeps identity read-only and retains edits on failure until save or cancel', async () => {
  profileLoadFails = true
  await render(Profile, 'first')
  assert.match(host.querySelector('[role="alert"]').textContent, /Fixture profile read failed/)
  profileLoadFails = false
  await click('Retry')
  assert.equal(host.querySelector('[role="alert"]'), null)
  assert.equal(host.querySelectorAll('input').length, 0)
  assert.equal(host.querySelector('.student-profile-avatar').textContent, 'FS')
  assert.equal(host.querySelector('.student-profile-portrait img'), null)
  assert.match(host.querySelector('[data-status="verified"]').textContent, /Verified student/)
  assert.match(host.textContent, /Read-only/)
  assert.match(host.textContent, /Verified university identity/)
  assert.match(host.textContent, /student@example.edu/)
  assert.deepEqual([...host.querySelectorAll('.student-profile-links a')].map(link => link.getAttribute('href')),
    ['/clubs/my-events', '/clubs/invitations', '/marketplace/mine'])
  await click('Edit personal information')
  assert.equal(host.querySelectorAll('input').length, 2)
  assert.equal(document.activeElement, host.querySelector('[name="fullName"]'))
  const editName = async name => {
    const input = host.querySelector('[name="fullName"]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, name)
      input.dispatchEvent(new Event('input', { bubbles:true }))
    })
  }
  const save = () => act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })))
  await editName('Updated Student')
  await save()
  assert.match(host.querySelector('[role="alert"]').textContent, /Could not save/)
  assert.equal(host.querySelector('[name="fullName"]').value, 'Updated Student')
  await click('Cancel')
  assert.match(host.textContent, /First Student/)
  assert.equal(document.activeElement.textContent, 'Edit personal information')
  await click('Edit personal information')
  await editName(' Updated Student ')
  saveFails = false
  await save()
  assert.match(host.textContent, /Updated Student/)
  assert.match(host.textContent, /Profile saved/)
  assert.deepEqual(savedFields, { full_name: 'Updated Student', course: 'Computing' })
  assert.equal(document.activeElement.textContent, 'Edit personal information')

  await act(async () => root.render(h(MemoryRouter, null, h(StudentProfileView, {
    profile, photoSrc: '/local-fixture.svg', retry: () => {}, saveDetails: async () => {},
  }))))
  const portrait = host.querySelector('.student-profile-avatar img')
  assert.equal(portrait.getAttribute('alt'), '')
  await act(async () => portrait.dispatchEvent(new Event('error')))
  assert.equal(host.querySelector('.student-profile-avatar img'), null)
  assert.equal(host.querySelector('.student-profile-avatar').textContent, 'FS')
  await act(async () => root.unmount())
  await window.happyDOM.abort()
})
