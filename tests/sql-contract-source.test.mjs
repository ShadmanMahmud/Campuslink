import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import {sourceInventory,parenthesizedSql} from './helpers/sqlSourceInventory.mjs'
const inventory=await sourceInventory()
test('new administrator queue separates actionability before pagination without changing legacy RPC',()=>{
 const correction=inventory.functions.get('public.get_admin_club_event_review_queue')
 assert.ok(correction.file.endsWith('20261129000100_admin_event_review_categories.sql'))
 assert.match(correction.body,/require_university_moderator\(\)/)
 assert.match(correction.body,/moderation_page\(p_limit,p_offset\)/)
 assert.match(correction.body,/p_tab='pending_approvals' and coalesce\(x.actionable,false\)/)
 assert.match(correction.body,/p_tab='review_history' and not coalesce\(x.actionable,false\)/)
 assert.ok(correction.body.indexOf("p_tab='pending_approvals'")<correction.body.indexOf('limit p_limit offset p_offset'))
 assert.equal(correction.returns,inventory.functions.get('public.get_admin_club_event_review_cases').returns)
 assert.ok(inventory.functions.get('public.get_admin_club_event_review_cases').file.endsWith('20261128000300_official_event_administration_reads.sql'))
})
test('all Event API wrappers resolve to local SQL functions',()=>{
 for (const name of ['issue_club_event_invitation_with_expiry','search_club_event_participants','set_club_event_permission_flags'])
  assert.ok(inventory.appCalls.has(name) && inventory.functions.has('public.'+name), name)
 for(const wrapper of inventory.wrappers){const sql=inventory.functions.get('public.'+wrapper.rpc);assert.ok(sql,`${wrapper.file}:${wrapper.line} missing local ${wrapper.rpc}`);assert.ok(sql.file.startsWith('supabase/migrations/'))}
})
const objects={
 get_club_leader_event_dashboard:'plan_id event_id origin proposer_name category plan_status effective_status plan_version event_version title starts_at ends_at campus_kind location created_at updated_at server_now submitted_revision_id submitted_at initial_decision initial_reason submission_current revision_request_id requested_revision_id revision_requested_at revision_decision revision_reason revision_pending revision_attention_current revision_state pending_revision effective_revision_id',
 get_club_event_capabilities:'event_id effective_status server_now registration_id registration_status confirmed_registration_id pending_invitation_id pending_invitation_expires_at invitation_milliseconds_remaining is_current_leader is_current_organizer can_register can_respond can_withdraw can_invite can_view_participants can_view_invitations can_manage_participants can_cancel_invitations can_edit_arrangements can_cancel_event',
 get_club_event_arrangements:'plan draft event_id',get_club_event_submission:'revision review plan_id plan_version origin proposer_name is_current_submission',
 get_club_event_lifecycle:'event_id version club_status status frozen_at freeze_deadline inactive_club_deadline effective_cancelled_at arrangements',
 get_pending_club_event_revisions:'request_id event_id plan_id club_id club_name event_title revision_id base_revision_id expected_event_version event_version requested_at reason effective_status requires_external_availability_verification requires_frozen_reschedule_authorization revision venue_name venue_capacity occupied venue_enabled has_booking_conflict server_now',
 get_club_event_revision_requests:'request_id event_id expected_event_version current_event_version reason requires_administrator revision review applied current',
 get_club_event_status_history:'status effective_at notice',get_club_event_cancellation_snapshot:'category effective_at name issuer_name invitation_issued_at invitation_expires_at',
 get_my_club_event_notifications:'notification_id event_id status notice effective_at event',get_my_club_event_invitations:'invitation_id event issuer_name issued_at expires_at offered_fee_myr status can_respond',get_my_club_events:'registration_id registration_status confirmed_at ended_at event can_withdraw',
 get_club_event_invitations:'invitation_id recipient_name issuer_name issued_at expires_at offered_fee_myr status can_cancel',get_club_event_participants:'registration_id name confirmed_at can_remove',get_club_event_review_queue:'revision_id plan_id plan_version club_id club_name title submitted_at venue_id venue_name venue_capacity starts_at ends_at expected_attendance capacity can_review',
 get_admin_club_posts:'post_id club_id club_name club_status title author_name visibility is_archived is_deleted version created_at updated_at',get_admin_club_post:'post_id club_id club_name club_status title body author_name visibility is_archived is_deleted version created_at updated_at like_count comment_count images',get_admin_club_post_comments:'comment_id author_name body created_at is_deleted deleted_at',get_club_post_moderation_history:'action reason administrator_name previous_version new_version recorded_at',moderate_club_post:'post_id is_archived version',
 get_admin_club_events:'plan_id event_id club_id club_name club_status title audience origin proposer_name plan_status event_status effective_status plan_version event_version created_at',get_admin_club_event_plan:'plan club_name club_status draft event effective_status',get_admin_club_event_revisions:'revision review is_effective booking',get_admin_club_event_audit:'action actor_name actor_is_system reason recorded_at',
}
test('JSON projection keys required by Event/moderation readers exist in SQL',()=>{
 for(const [name,fields]of Object.entries(objects)){const sql=inventory.functions.get('public.'+name);assert.ok(sql,name);for(const field of fields.split(' '))assert.ok(sql.body.includes(`'${field}'`),`${name}: missing JSON projection key ${field}`)}
 const details=inventory.functions.get('campuslink_private.event_participation_details').body
 for(const field of 'event_id club_id club_name title status essential_only starts_at ends_at location fee_myr club_status frozen_at effective_cancelled_at description audience registration_mode capacity occupied historical_details_unavailable'.split(' '))assert.ok(details.includes(`'${field}'`),field)
})
test('typed return contracts and composite/table-backed models retain required fields',()=>{
 const proposal=inventory.sql.match(/create type public\.club_event_proposal_result as\s*\(([\s\S]*?)\);/i)[1]
 for(const field of 'proposal_id club_id proposer_name title description audience campus_kind registration_mode fee_myr status version created_at updated_at closed_at concept_decision deciding_leader_name decided_at rejection_reason can_edit can_cancel can_review'.split(' '))assert.match(proposal,new RegExp(`\\b${field}\\s+`))
 for(const [name,fields]of Object.entries({search_club_event_invite_candidates:'student_uuid display_name ambiguous_name has_confirmed_registration has_pending_invitation can_invite',discover_club_events:'event_id club_id club_name title starts_at ends_at campus_kind location audience registration_mode fee_myr capacity occupied available_places effective_status server_now',get_club_event_venues:'venue_id name capacity enabled version availability_source availability_reference',get_club_event_venue_bookings:'reservation_id event_id event_title club_id club_name venue_id venue_name starts_at ends_at expected_attendance participant_capacity venue_capacity reservation_state event_status',get_club_event_proposal_history:'action actor_name reason recorded_at previous_version resulting_version'})){
  const sql=inventory.functions.get('public.'+name);for(const field of fields.split(' '))assert.match(sql.returns,new RegExp(`\\b${field}\\s+`),`${name}.${field}`)
 }
 for(const [table,fields]of Object.entries({club_event_plans:'proposer_name_snapshot concept_leader_name_snapshot concept_decided_at concept_rejection_reason',club_event_revisions:'revision_number base_revision_id submitted_at',club_events:'effective_revision_id cancelled_by_system cancellation_reason',club_event_arrangement_drafts:'submitted_revision_id submitted_plan_version updated_at'})){
  const start=inventory.sql.indexOf('create table public.'+table+' ');assert.ok(start>=0,table);const block=parenthesizedSql(inventory.sql,inventory.sql.indexOf('(',start));for(const field of fields.split(' '))assert.match(block,new RegExp(`\\b${field}\\s+`),`${table}.${field}`)
 }
})

// Source-contract audit only: these assertions do not prove live outbox delivery.
test('Event notice generation and recipient-only retrieval cover effective lifecycle changes',()=>{
 const notice=inventory.functions.get('campuslink_private.lifecycle_notice').body
 for(const table of ['club_event_status_history','club_event_notification_outbox','club_event_registrations','club_event_invitations','club_event_cancellation_cohort'])assert.ok(notice.includes(table))
 assert.match(notice,/status='confirmed'/);assert.match(notice,/event_invitation_valid\(club_event_invitations,p_at\)/)
 assert.ok(!notice.includes('club_officer_appointments'),'Organizer status alone does not subscribe recipients')
 for(const [fn,status]of [['public.freeze_club_event','frozen'],['public.unfreeze_club_event','resumed'],['campuslink_private.cancel_event_locked','cancelled'],['public.revise_published_club_event','arrangements_changed'],['public.review_club_event_revision','arrangements_changed']]){
  assert.ok(inventory.functions.get(fn).body.includes(`lifecycle_notice(e.id,'${status}'`),fn)
 }
 const read=inventory.functions.get('public.get_my_club_event_notifications').body
 assert.match(read,/is_verified_student/);assert.match(read,/o.recipient_id=auth.uid\(\)/);assert.match(read,/event_notification_details\(o.event_id,h.status\)/)
 const notificationDetails=inventory.functions.get('campuslink_private.event_notification_details').body
 assert.match(notificationDetails,/event_participation_details\(p_event_id\)/)
 assert.match(notificationDetails,/Previous Event update/)
 assert.ok(!/\b(description|starts_at|venue_id|capacity)\b/.test(notificationDetails))
 assert.match(read,/order by o.created_at desc,o.id desc limit p_limit offset p_offset/)
})

test('Leader Published view overlaps attention before pagination and leaves terminal/history classification intact',()=>{
 const sql=inventory.functions.get('public.get_club_leader_event_dashboard')
 assert.ok(sql.file.endsWith('20261204000200_club_event_venue_reclamation.sql'))
 assert.match(sql.body,/is_verified_student\(\)/)
 assert.match(sql.body,/c.status='active' and c.leader_id=auth.uid\(\)/)
 assert.match(sql.body,/p_tab='published' and x.event_id is not null and x.effective_status in \('active','started','frozen'\)/)
 assert.match(sql.body,/p_tab<>'published' and x.category=p_tab/)
 assert.match(sql.body,/effective_status in \('cancelled','completed'\) then 'history'/)
 assert.match(sql.body,/'category',case when p_tab='published' then 'published' else x.category end/)
 assert.ok(sql.body.indexOf("p_tab='published' and x.event_id")<sql.body.indexOf('order by x.updated_at desc,x.plan_id desc limit p_limit offset p_offset'))
 assert.ok(!/\b(?:insert into|update public|delete from|grant |revoke )/i.test(sql.body))
})

test('Published-view correction changes only selection and returned tab category, preserving prior authorization and fields',async()=>{
 const source=await readFile('supabase/migrations/20261129000700_club_event_cancellation_requests.sql','utf8')
 const oldBody=source.slice(source.indexOf('declare at_time timestamptz := statement_timestamp();'),source.indexOf('$$;',source.indexOf('declare at_time timestamptz := statement_timestamp();')))
 const applied=await readFile('supabase/migrations/20261203000100_club_leader_event_dashboard_published_view.sql','utf8')
 const changed=applied.slice(applied.indexOf('declare at_time timestamptz := statement_timestamp();'),applied.indexOf('$$;',applied.indexOf('declare at_time timestamptz := statement_timestamp();'))).replace(/\r\n/g,'\n')
 const restored=changed.replace("'category',case when p_tab='published' then 'published' else x.category end,'plan_status'","'category',x.category,'plan_status'").replace(/  -- Published is an overlapping lifecycle view[\s\S]*?\n  \)\n    and strpos/,"  where x.category=p_tab\n    and strpos")
 assert.equal(restored.trim(),oldBody.replace(/\r\n/g,'\n').trim(),'All other function logic must remain identical apart from line endings')
 const migration=await readFile('supabase/migrations/20261203000100_club_leader_event_dashboard_published_view.sql','utf8')
 assert.ok(migration.includes('to_regprocedure'))
 assert.ok(!/^(?:create table|alter table|grant |revoke )/im.test(migration))
})
