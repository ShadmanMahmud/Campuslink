import assert from 'node:assert/strict'
import test from 'node:test'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const compile = frontendLoader()
const { createAdminFixture, adminPreviewPath, reviewIds } = await import(await compile('dev/component-preview/administratorFixture.ts'))
const { isAdministratorPath } = await import(await compile('src/workspaces/workspacePreference.ts'))

test('administrator preview deep links stay in the protected workspace', () => {
  for (const surface of ['students','student-detail','marketplace','forum-archived','official-chat','groups','reports','audit','review-detail','club-post','venue-calendar']) {
    assert.equal(isAdministratorPath(adminPreviewPath(surface).split('?')[0]), true, surface)
  }
  assert.equal(isAdministratorPath(adminPreviewPath('student')), false)
})

test('synthetic authorization distinguishes club roles from platform authority and clears records after revocation', () => {
  for (const role of ['verified','member','officer','combined','leader','former','guest','unverified']) {
    const fixture = createAdminFixture(role)
    assert.equal(fixture.allowed(), false, role)
    assert.deepEqual(fixture.table('club_applications'), [])
    for (const rpc of ['get_admin_club_application_history','get_club_event_review_queue','get_admin_club_post','review_club_application','get_admin_venue_calendar']) assert(fixture.privateRpc(rpc))
  }
  const fixture = createAdminFixture('revoked')
  assert.equal(fixture.allowed(), true)
  assert(fixture.table('club_applications').length > 0)
  fixture.revoke()
  assert.equal(fixture.allowed(), false)
  assert.deepEqual(fixture.table('club_applications'), [])
})

test('synthetic records keep decisions, lifecycle filters and archive evidence scoped', () => {
  const fixture = createAdminFixture('administrator')
  assert.equal(fixture.rpc('get_admin_published_club_events', { p_category:'ongoing' })[0].effective_status, 'started')
  assert.equal(fixture.rpc('get_admin_published_club_events', { p_category:'frozen' })[0].effective_status, 'frozen')
  assert.equal(fixture.rpc('get_admin_club_application_history', { p_decision:'rejected' }).length, 1)
  fixture.rpc('review_club_application', { p_application_id:reviewIds.application,p_decision:'rejected',p_reason:'Synthetic reason' })
  assert.equal(fixture.rpc('get_admin_club_application_history', { p_decision:'rejected' }).length, 2)
  const result = fixture.rpc('moderate_club_post',{ p_archive:true,p_reason:'Synthetic archive' })
  assert.equal(result.is_archived,true)
  assert.equal(fixture.rpc('get_admin_club_post',{}).visibility,'officers')
  assert.equal(fixture.rpc('get_club_post_moderation_history',{})[0].reason,'Synthetic archive')
})
