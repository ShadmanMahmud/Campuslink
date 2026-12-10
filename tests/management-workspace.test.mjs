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
