import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { frontendLoader } from './helpers/frontendLoader.mjs'
let response = { data: [], error: null }
const calls = []
globalThis.__eventApiClient = { rpc(name, args) {
  calls.push({ name, args })
  return { abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return this }, then(resolve, reject) { return Promise.resolve(response).then(resolve, reject) } }
} }
const compile = frontendLoader({ '/lib/supabase.ts': 'export const supabase=globalThis.__eventApiClient' })
const load = async file => import(await compile(`src/clubs/events/${file}.ts`))
const types = await load('eventTypes')
const api = { ...await load('eventProposalsApi'), ...await load('eventArrangementsApi'), ...await load('eventParticipationApi'), ...await load('eventLifecycleApi'), ...await load('moderationApi') }
const transport = await load('eventRpc')
const errors = await load('eventErrors')
const actions = await load('eventActions')
const uid = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const at = '2026-11-26T12:00:00+08:00'
const concept = { title: 'Activity', description: 'Description', audience: 'public', campusKind: 'off_campus', registrationMode: 'open', feeMyr: 0 }
const arrangement = { ...concept, startsAt: at, endsAt: at, venueId: null, externalLocation: 'Outside', expectedAttendance: 5, capacity: 10 }
const wire = { title: 'Activity', description: 'Description', audience: 'public', campus_kind: 'off_campus', registration_mode: 'open', fee_myr: 0 }
const schedule = { starts_at: at, ends_at: at, venue_id: null, external_location: 'Outside', expected_attendance: 5, capacity: 10 }
const revision = { id: uid, plan_id: uid, revision_number: 1, base_revision_id: null, ...wire, ...schedule, submitted_at: at }
const plan = { id: uid, club_id: uid, ...wire, status: 'arrangements', origin: 'leader', version: 1, created_at: at, updated_at: at, closed_at: null, proposer_name_snapshot: null, concept_decision: 'accepted', concept_leader_name_snapshot: null, concept_decided_at: at, concept_rejection_reason: null }
const detail = { event_id: uid, club_id: uid, club_name: 'Club', title: 'Activity', status: 'active', essential_only: false, starts_at: at, ends_at: at, location: 'Outside', fee_myr: 0, club_status: 'active', frozen_at: null, effective_cancelled_at: null, description: 'Description', audience: 'public', registration_mode: 'open', capacity: 10, occupied: 0 }
const flags = { can_register: true, can_respond: false, can_withdraw: false, can_invite: false, can_view_participants: false, can_view_invitations: false, can_manage_participants: false, can_cancel_invitations: false, can_edit_arrangements: false, can_cancel_event: false }
const capabilities = { event_id: uid, effective_status: 'active', server_now: at, registration_id: null, registration_status: null, confirmed_registration_id: null, pending_invitation_id: null, pending_invitation_expires_at: null, invitation_milliseconds_remaining: null, is_current_leader: false, is_current_organizer: false, ...flags }
const submission = { revision, review: null, plan_id: uid, plan_version: 2, origin: 'leader', proposer_name: 'Student', is_current_submission: true }
const signal = new AbortController().signal
async function check(name, data, run, args) {
  response = { data, error: null }; const result = await run(); const request = calls.at(-1)
  assert.equal(request.name, name)
  if (args) assert.deepEqual(request.args, args)
  return result
}
await check('discover_club_events', [], () => api.discoverEvents({ search: '  CAL ', period: 'completed' }, { limit: 11, offset: 20 }, signal), { p_club_id: null, p_search: 'CAL', p_period: 'completed', p_sort: 'soonest', p_limit: 11, p_offset: 20 })
await check('search_club_event_invite_candidates', [], () => api.searchEventCandidates(uid, ' ST123 ', 'student_id', 10, signal), { p_event_id: uid, p_search: 'ST123', p_mode: 'student_id', p_limit: 10 })
await check('get_club_event_capabilities', capabilities, () => api.getEventCapabilities(uid, signal))
assert.deepEqual(await check('get_club_event_proposals', [], () => api.getProposals(uid)), [])
await check('get_club_event_proposal', [], () => api.getProposal(uid))
await check('get_club_event_proposal_history', [], () => api.getProposalHistory(uid))
await check('submit_club_event_proposal', uid, () => api.submitProposal(uid, concept))
await check('edit_club_event_proposal', 2, () => api.editProposal(uid, 1, concept))
await check('cancel_club_event_proposal', 2, () => api.cancelProposal(uid, 1, 'Reason'))
await check('review_club_event_proposal', 2, () => api.reviewProposal(uid, 1, 'reject', 'Reason'))
await check('create_leader_event_plan', uid, () => api.createLeaderPlan(uid, concept))
await check('get_club_event_arrangements', { plan, draft: null, event_id: null }, () => api.getArrangements(uid))
await check('save_club_event_arrangements', 2, () => api.saveArrangements(uid, 1, arrangement))
await check('submit_club_event_arrangements', uid, () => api.submitArrangements(uid, 2))
await check('publish_off_campus_club_event', uid, () => api.publishOffCampus(uid, 2))
await check('get_club_event_submission', submission, () => api.getSubmission(uid))
await check('get_club_event_submissions', [submission], () => api.getSubmissions(uid))
await check('get_club_event_review_queue', [], () => api.getInitialReviewQueue())
assert.equal(await check('review_club_event_arrangements', null, () => api.reviewArrangements(uid, 2, { decision: 'rejected', reason: 'Reason' })), null)
await check('review_club_event_arrangements',uid,()=>api.reviewArrangements(uid,4,{decision:'approved',reason:'Actual review reason',availabilityConfirmed:true,availabilityReference:'Actual confirmation'}));assert.equal(calls.at(-1).args.p_revision_id,uid);assert.equal(calls.at(-1).args.p_expected_version,4);assert.equal(calls.at(-1).args.p_availability_confirmed,true);assert.equal(calls.at(-1).args.p_availability_reference,'Actual confirmation');assert.ok(!Object.hasOwn(calls.at(-1).args,'p_resolved_venue_id'));
await check('review_club_event_venue_request',uid,()=>api.reviewArrangements(uid,4,{resolvedVenueId:other,decision:'approved',reason:'Resolve typed request',availabilityConfirmed:true,availabilityReference:'Actual confirmation'}));assert.equal(calls.at(-1).args.p_resolved_venue_id,other);assert.equal(calls.at(-1).args.p_revision_id,uid);assert.equal(calls.at(-1).args.p_expected_version,4);
await check('get_club_event_venues', [], () => api.getVenues())
await check('save_club_event_venue', uid, () => api.saveVenue(null, null, { name: 'Hall', capacity: null, enabled: true, availabilityReference: null, reason: 'Reason' }))
await check('get_club_event_venue_bookings', [], () => api.getVenueBookings(uid, at, at))
await check('get_club_event_participation_details', detail, () => api.getEventDetails(uid))
for (const [name, run] of [
  ['get_my_club_event_invitations', () => api.getMyEventInvitations()], ['get_my_club_events', () => api.getMyEvents()],
  ['get_club_event_invitations', () => api.getEventInvitations(uid)], ['get_club_event_participants', () => api.getEventParticipants(uid)],
  ['get_club_event_revision_requests', () => api.getRevisionHistory(null)], ['get_pending_club_event_revisions', () => api.getPendingRevisions()],
  ['get_club_event_status_history', () => api.getEventStatusHistory(uid)], ['get_my_club_event_notifications', () => api.getEventNotifications()],
  ['get_club_event_cancellation_snapshot', () => api.getCancellationSnapshot(uid)], ['get_admin_club_posts', () => api.getModerationPosts()],
  ['get_admin_club_post_comments', () => api.getModerationComments(uid)], ['get_club_post_moderation_history', () => api.getPostModerationHistory(uid)],
  ['get_admin_club_events', () => api.getModerationEvents()], ['get_admin_club_event_revisions', () => api.getModerationRevisions(uid)],
  ['get_admin_club_event_audit', () => api.getModerationEventAudit(uid)],
]) await check(name, [], run)
await check('issue_club_event_invitation', uid, () => api.issueEventInvitation(uid, other))
for (const [name, run, status] of [
  ['respond_to_club_event_invitation', () => api.respondToEventInvitation(uid, 'accept'), 'already_accepted'],
  ['cancel_club_event_invitation', () => api.cancelEventInvitation(uid, 'Reason'), 'expired'],
  ['register_for_club_event', () => api.registerForEvent(uid), 'confirmed'],
  ['cancel_club_event_registration', () => api.withdrawFromEvent(uid), 'cancelled'],
  ['remove_club_event_participant', () => api.removeEventParticipant(uid, 'Reason'), 'removed'],
]) await check(name, { status }, run)
await check('get_club_event_lifecycle', { event_id: uid, version: 1, club_status: 'active', status: 'active', frozen_at: null, freeze_deadline: null, inactive_club_deadline: null, effective_cancelled_at: null, arrangements: revision }, () => api.getEventLifecycle(uid))
await check('revise_published_club_event', { status: 'awaiting_administrator', request_id: uid, version: 2 }, () => api.reviseEvent(uid, 1, arrangement, 'Reason'))
await check('review_club_event_revision', { status: 'applied', version: 3 }, () => api.reviewEventRevision(uid, 2, { decision: 'approved', reason: 'Reason', authorizeFrozenReschedule: true }))
for (const [name, run, status] of [
  ['freeze_club_event', () => api.freezeEvent(uid, 1, 'Reason', 'Notice'), 'frozen'],
  ['unfreeze_club_event', () => api.unfreezeEvent(uid, 2, 'Reason', 'Notice'), 'active'],
  ['cancel_published_club_event', () => api.cancelPublishedEvent(uid, 1, 'Reason', 'Notice'), 'cancelled'],
]) await check(name, { event_id: uid, status }, run)
await check('reconcile_club_event_lifecycles', { processed: 0 }, () => api.reconcileEventLifecycles())
const post = { post_id: uid, club_id: uid, club_name: 'Club', club_status: 'active', title: 'Post', author_name: 'Student', visibility: 'officers', is_archived: true, is_deleted: false, version: 1, created_at: at, updated_at: at, body: 'Private', like_count: 0, comment_count: 0, images: [] }
await check('get_admin_club_post', post, () => api.getModerationPost(uid))
await check('moderate_club_post', { post_id: uid, is_archived: false, version: 2 }, () => api.moderatePost(uid, 1, false, 'Reason'))
await check('get_admin_club_event_plan', { plan, club_name: 'Club', club_status: 'active', draft: null, event: null, effective_status: null }, () => api.getModerationPlan(uid))

// Nonempty rows and nullable/historical variants, not only empty page responses.
const discovered = { event_id: uid, club_id: uid, club_name: 'Club', title: 'Activity', starts_at: at, ends_at: at, campus_kind: 'off_campus', location: 'Outside', audience: 'public', registration_mode: 'open', fee_myr: '0.00', capacity: 10, occupied: '1', available_places: '9', effective_status: 'active', server_now: at }
const [found] = await check('discover_club_events', [discovered], () => api.discoverEvents())
assert.equal(found.occupied, 1); assert.equal(found.fee_myr, 0)
const started = { ...discovered, event_id: other, effective_status: 'started' }
const mixed = await check('discover_club_events', [discovered, started], () => api.discoverEvents({ clubId: uid, period: 'started' }))
assert.deepEqual(mixed.map(row => row.effective_status), ['active', 'started'], 'Scheduled commencement can pass before the Event actually starts')
response = { data: [{ ...discovered, starts_at: '2026-11-27T12:00:00+08:00' }], error: null }
await assert.rejects(api.discoverEvents({ clubId: uid, period: 'started' }), error => error.code === 'EVENT_CONTRACT')
response = { data: [{ ...started, club_id: other }], error: null }
await assert.rejects(api.discoverEvents({ clubId: uid, period: 'started' }), error => error.code === 'EVENT_CONTRACT')
const [candidate] = await check('search_club_event_invite_candidates', [{ student_uuid: uid, display_name: 'Student', ambiguous_name: true, has_confirmed_registration: false, has_pending_invitation: true, can_invite: false, email: 'private@example.com' }], () => api.searchEventCandidates(uid, 'Student', 'name'))
assert.equal(candidate.can_invite, false); assert.ok(!('email' in candidate))
const proposal = { proposal_id: uid, club_id: uid, proposer_name: 'Student', ...wire, status: 'pending_concept', version: 1, created_at: at, updated_at: at, closed_at: null, concept_decision: null, deciding_leader_name: null, decided_at: null, rejection_reason: null, can_edit: true, can_cancel: true, can_review: false }
await check('get_club_event_proposals', [proposal], () => api.getProposals(uid))
await check('get_club_event_venues', [{ venue_id: uid, name: 'Hall', capacity: null, enabled: true, version: 1, availability_source: 'manual', availability_reference: null }], () => api.getVenues())
await check('get_my_club_event_invitations', [{ invitation_id: uid, event: detail, issuer_name: 'Officer', issued_at: at, expires_at: at, offered_fee_myr: 0, status: 'expired', can_respond: false }], () => api.getMyEventInvitations())
await check('get_my_club_events', [{ registration_id: uid, registration_status: 'confirmed', confirmed_at: at, ended_at: null, event: detail, can_withdraw: true }], () => api.getMyEvents())
await check('get_my_club_event_notifications', [{ notification_id: uid, event_id: uid, status: 'club_paused', notice: 'Paused', effective_at: at, event: detail }], () => api.getEventNotifications())
const approval = { request_id: uid, event_id: uid, plan_id: uid, club_id: uid, club_name: 'Club', event_title: 'Original title', revision_id: uid, base_revision_id: uid, expected_event_version: 2, event_version: 2, requested_at: at, reason: 'Reason', effective_status: 'frozen', requires_external_availability_verification: false, requires_frozen_reschedule_authorization: true, revision, venue_name: null, venue_capacity: null, occupied: 1, venue_enabled: null, has_booking_conflict: false, server_now: at }
await check('get_pending_club_event_revisions', [approval], () => api.getPendingRevisions())
const review = { revision_id: uid, decision: 'changes_requested', reason: 'Use a different venue', reviewer_name_snapshot: 'Administrator', reviewed_at: at, availability_checked_at: null, availability_reference: null, alternative_venue_id: other, alternative_starts_at: at, alternative_ends_at: at }
const history = await check('get_club_event_submissions', [{ ...submission, review }], () => api.getSubmissions(uid))
assert.equal(history[0].review.alternative_venue_id, other)
await check('get_club_event_lifecycle', { event_id: uid, version: 2, club_status: 'suspended', status: 'active', frozen_at: null, freeze_deadline: null, inactive_club_deadline: at, effective_cancelled_at: null, arrangements: null }, () => api.getEventLifecycle(uid))

// Every called RPC and argument must exist in the actual deployed migration contract.
const contracts = new Map()
for (const file of (await readdir('supabase/migrations')).sort()) {
  const sql = await readFile('supabase/migrations/' + file, 'utf8')
  for (const m of sql.matchAll(/create (?:or replace )?function public\.(\w+)\(([\s\S]*?)\)\s*returns/gi)) {
    const parameters = [...m[2].matchAll(/\b(p_\w+)\s+\w+([^,]*)/g)].map(p => ({ name: p[1], required: !/\bdefault\b/i.test(p[2]) }))
    contracts.set(m[1], parameters)
  }
}
for (const call of calls) {
  const parameters = contracts.get(call.name); assert.ok(parameters, call.name)
  for (const key of Object.keys(call.args)) assert.ok(parameters.some(p => p.name === key), `${call.name}: ${key}`)
  for (const p of parameters.filter(p => p.required)) assert.ok(p.name in call.args, `${call.name}: missing ${p.name}`)
}
// Includes the newly exercised typed-venue approval branch.
assert.equal(new Set(calls.map(call => call.name)).size, 55)
assert.ok(calls.some(call=>call.name==='review_club_event_venue_request'))
response = { data: { ...capabilities, can_register: 'true' }, error: null }
await assert.rejects(api.getEventCapabilities(uid), error => error.code === 'EVENT_CONTRACT')
response = { data: { ...capabilities, can_invite: undefined }, error: null }
await assert.rejects(api.getEventCapabilities(uid), error => error.code === 'EVENT_CONTRACT')
response = { data: { ...capabilities, event_id: other }, error: null }
await assert.rejects(api.getEventCapabilities(uid), error => error.code === 'EVENT_CONTRACT')
response = { data: { ...detail, event_id: other }, error: null }
await assert.rejects(api.getEventDetails(uid), error => error.code === 'EVENT_CONTRACT')
assert.throws(() => types.eventId('not-a-uuid'), error => error.code === 'EVENT_CONTRACT')
assert.throws(() => transport.pageArgs({ limit: 51 }), error => error.code === 'EVENT_INPUT')
assert.deepEqual(transport.splitPage([1, 2, 3], 2), { items: [1, 2], hasMore: true })
assert.deepEqual(transport.splitPage([], 10), { items: [], hasMore: false })
const historical = types.parseEventDetails({ event_id: uid, club_id: uid, club_name: 'Club', title: 'Previous Event', status: 'cancelled', essential_only: true, historical_details_unavailable: true, description: 'Must be dropped' })
assert.ok(!('description' in historical))
assert.ok(!('administrator_reason' in types.capabilitiesSchema({ ...capabilities, administrator_reason: 'Private' })))
assert.equal(actions.eventActionAvailable(capabilities, 'can_register', uid), true)
assert.equal(actions.eventActionAvailable(capabilities, 'can_register', other), false)
assert.equal(actions.eventActionAvailable(null, 'can_register', uid), false)
assert.equal(actions.invitationCancellationAvailable({ ...capabilities, can_cancel_invitations: true }, uid, { can_cancel: false }), false)
for (const code of ['42501', 'PT409', 'PT422', 'PGRST202', '42883', 'EVENT_CONTRACT']) {
  response = { data: null, error: { code, message: 'SECRET DATABASE DETAILS' } }
  await assert.rejects(api.getEventCapabilities(uid), error => error.code === code)
  assert.ok(!errors.eventError(response.error).includes('SECRET'))
}
assert.equal(errors.authorizationLost({ code: '42501' }), true)
assert.equal(errors.authorizationLost({ code: 'PT409' }), false)
const controller = new AbortController(); controller.abort(); const count = calls.length
await assert.rejects(api.getEventCapabilities(uid, controller.signal), { name: 'AbortError' }); assert.equal(calls.length, count)
console.log('PASS Event API contracts, strict response validation, error handling, pagination and action hints (mocked, no live requests)')
