import test from 'node:test'
import assert from 'node:assert/strict'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const fixtureId = index => '11700000-0000-4000-8000-' + String(index).padStart(12, '0')
const actor = fixtureId(1), led = fixtureId(2), delegated = fixtureId(3), limited = fixtureId(4), revoked = fixtureId(5), suspended = fixtureId(6)
const other = fixtureId(7)
const club = (id, name, leader_id, status = 'active') => ({ id, name, leader_id, status })
let records = new Map(), grants = new Map(), roster = [], leads = [], proposals = new Set()
globalThis.__management = {
  records: id => records.get(id) ?? null,
  leaders: page => leads.slice(page * 2, page * 2 + 3),
  appointments: page => roster.slice(page * 2, page * 2 + 3),
  permissions: id => grants.get(id) ?? { manage_invitations: false, manage_members: false, can_post: false },
  membership: id => ({ settings: { mode: id === limited ? 'open' : 'restricted' } }),
  proposals: id => { if (!proposals.has(id)) throw { code: '42501' }; return [] },
}
const compile = frontendLoader({
  '/clubs/clubsApi.ts': 'export const clubsPageSize=2; export const getClub=async id=>globalThis.__management.records(id); export const getLedClubs=async(_id,page)=>globalThis.__management.leaders(page)',
  '/clubs/officersApi.ts': 'export const getOfficerAppointments=async page=>globalThis.__management.appointments(page); export const getOfficerPermissions=async id=>globalThis.__management.permissions(id)',
  '/clubs/membershipApi.ts': 'export const getMembership=async id=>globalThis.__management.membership(id)',
  '/clubs/events/eventProposalsApi.ts': 'export const getProposals=async id=>globalThis.__management.proposals(id)',
})
const { readManagementAccess, readManagementClubs } = await import(await compile('src/clubs/clubManagementAccess.ts'))
const { clubManagementRoute } = await import(await compile('src/clubs/clubRoute.ts'))
const signal = new AbortController().signal

test('keeps student and administrator paths separate and recognizes legacy management deep links', () => {
  const base = '/clubs/' + led
  for (const path of [base, base + '/about', base + '/members/' + other, base + '/posts', base + '/events/' + other, '/clubs/admin/events']) {
    assert.equal(clubManagementRoute(path), null)
  }
  assert.deepEqual(clubManagementRoute(base + '/manage/members/' + other), { clubId: led, section: 'members', explicit: true })
  assert.deepEqual(clubManagementRoute(base + '/events/' + other + '/manage'), { clubId: led, section: 'events', explicit: false })
})

test('rechecks delegated grants per club and excludes revoked, pending, inactive or unrelated clubs', async () => {
  records = new Map([
    [led, club(led, 'Hiking', actor)], [delegated, club(delegated, 'Design', other)], [limited, club(limited, 'Photography', other)],
    [revoked, club(revoked, 'Film', other)], [suspended, club(suspended, 'Debate', actor, 'suspended')], [other, club(other, 'Another Club', other)],
  ])
  grants = new Map([
    [led, { manage_members: true, manage_invitations: true, can_post: true }],
    [delegated, { manage_members: true, manage_invitations: true, can_post: true }],
    [limited, { manage_members: false, manage_invitations: true, can_post: true }],
    [suspended, { manage_members: true, manage_invitations: true, can_post: true }],
  ])
  leads = [records.get(led), records.get(suspended)]
  roster = [
    { club_id: limited, status: 'accepted' }, { club_id: revoked, status: 'accepted' },
    { club_id: delegated, status: 'accepted' }, { club_id: suspended, status: 'accepted' }, { club_id: other, status: 'pending' },
  ]
  proposals = new Set([delegated])
  const selector = await readManagementClubs(actor, signal)
  assert.deepEqual(selector.map(row => [row.id, row.role]), [[delegated, 'Officer'], [led, 'Leader'], [limited, 'Officer']])
  const scope = await readManagementAccess(delegated, actor, signal)
  assert(scope.members && scope.invitationTools && scope.proposals)
  const narrow = await readManagementAccess(limited, actor, signal)
  assert(narrow.posts && !narrow.members && !narrow.invitationTools && !narrow.proposals)
  for (const id of [revoked, suspended, other]) assert.equal(await readManagementAccess(id, actor, signal), null)
  grants.delete(delegated)
  assert.equal(await readManagementAccess(delegated, actor, signal), null)
})

const { createManagementFixture } = await import(await compile('dev/component-preview/managementFixture.ts'))
const { eventFlags, createRoleReview } = await import(await compile('dev/component-preview/managementRoleReview.ts'))
const { eventFixtureId } = await import(await compile('dev/component-preview/studentEventFixture.ts'))

test('isolated Event roles each allow only their server-contract action and retain Event state restrictions', () => {
  const upcoming = eventFixtureId(2)
  const ongoing = eventFixtureId(6)
  const actions = {
    proposal: ['submit_club_event_proposal', { p_club_id: fixtureId(11) }],
    invitations: ['issue_club_event_invitation', { p_event_id: ongoing }],
    withdrawal: ['cancel_club_event_invitation', { p_invitation_id: eventFixtureId(116) }],
    removal: ['remove_club_event_participant', { p_registration_id: eventFixtureId(113) }],
    walk_ins: ['register_club_event_walk_in', { p_event_id: ongoing, p_consent: true }],
    attendance: ['record_club_event_attendance', { p_event_id: ongoing }],
  }
  for (const flag of eventFlags) {
    const api = createManagementFixture('role-' + flag)
    for (const otherFlag of eventFlags) {
      const [name, args] = actions[otherFlag]
      assert.equal(api.errorFor(name, args)?.code ?? null, flag === otherFlag ? null : '42501', flag + ' / ' + name)
    }
    const result = event => api.rpc('get_club_event_capabilities', { p_event_id: event }).data
    assert.equal(result(ongoing).is_current_organizer, flag !== 'proposal')
    assert.equal(result(ongoing).can_cancel_invitations, false)
    assert.equal(result(ongoing).can_manage_participants, false)
    assert.equal(result(upcoming).can_cancel_invitations, flag === 'withdrawal')
    assert.equal(result(upcoming).can_manage_participants, flag === 'removal')
  }
  const walk = createManagementFixture('role-walk_ins')
  assert.equal(walk.errorFor('register_club_event_walk_in', { p_event_id: upcoming, p_consent: true }).code, '42501')
  assert.equal(walk.errorFor('register_club_event_walk_in', { p_event_id: ongoing, p_consent: false }).code, '42501')
  assert.equal(walk.errorFor('register_club_event_walk_in', { p_event_id: ongoing, p_consent: true, p_check_in: true }).code, '42501')
  const attend = createManagementFixture('role-attendance')
  assert.equal(attend.errorFor('record_club_event_attendance', { p_event_id: upcoming }).code, '42501')
  assert.equal(attend.errorFor('record_club_event_attendance', { p_event_id: ongoing, p_correction_reason: 'Synthetic' }).code, '42501')
  const proposer = createManagementFixture('role-proposal')
  const proposal = proposer.rpc(actions.proposal[0], { ...actions.proposal[1], p_title: 'Synthetic workshop' }).data
  assert.equal(proposer.errorFor('get_club_event_proposal', { p_proposal_id: proposal }), null)
  assert.equal(proposer.rpc('get_club_event_proposal', { p_proposal_id: proposal }).data[0].title, 'Synthetic workshop')
  assert.equal(attend.errorFor('get_club_event_proposal', { p_proposal_id: proposal }).code, '42501')
})

test('synthetic club roles isolate delegations and recheck appointment and membership transitions', () => {
  const [a, b, c, d, e] = [12, 11, 13, 14, 15].map(fixtureId)
  const review = createRoleReview('role-multi-club')
  assert(review.isLeader(a))
  assert(review.members(b) && review.invitations(b) && !review.event(b, 'attendance'))
  assert(review.event(c, 'attendance') && !review.members(c) && !review.event(c, 'proposal'))
  assert(review.current(d) && !review.isOfficer(d) && !review.current(e))
  review.set(c, { events: [] })
  assert(!review.event(c, 'attendance'))
  review.set(c, { events: ['attendance'], membership: 'expired' })
  assert(!review.event(c, 'attendance') && !review.isOfficer(c))
  review.switchAccount()
  assert(!review.isLeader(a) && !review.isOfficer(b))
  for (const state of ['pending', 'declined', 'dismissed', 'expired', 'removed', 'suspended']) {
    const scenario = createRoleReview('role-' + state)
    assert(!scenario.isOfficer(a), state)
  }
})
