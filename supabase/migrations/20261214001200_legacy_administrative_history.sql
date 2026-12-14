begin;
set local lock_timeout='5s';

-- Copy only fields recorded by the original transaction. Unknown historical
-- authority remains unknown, and imported decisions never acquire protection.
insert into campuslink_private.administrative_decisions
  (legacy_record,id,module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,recorded_at,reason,before_values,after_values)
select true,md5('legacy:club_application:'||id)::uuid,'clubs',status,'club_application',id,
  reviewed_by,null,'unknown',reviewed_at,rejection_reason,'{}',jsonb_build_object('status',status)
from public.club_applications where reviewed_at is not null
union all
select true,md5('legacy:club_status:'||id)::uuid,'clubs','status_changed','club',club_id,
  administrator_id,null,'unknown',changed_at,reason,
  jsonb_build_object('status',previous_status),jsonb_build_object('status',new_status)
from public.club_status_history
union all
select true,md5('legacy:club_nomination_audit:'||a.id)::uuid,'clubs',a.event_type,'club_leadership',i.club_id,
  a.actor_id,a.actor_name,'unknown',a.recorded_at,
  case when a.event_type='nominated' then i.reason when a.event_type='cancelled' then i.cancellation_reason end,
  '{}'::jsonb,jsonb_build_object('invitation_id',i.id)
from public.club_leadership_invitation_audit a join public.club_leadership_invitations i on i.id=a.invitation_id
union all
select true,md5('legacy:club_appointment:'||id)::uuid,'clubs','leadership_assigned','club_leadership',club_id,
  administrator_id,administrator_name,'unknown',changed_at,reason,
  jsonb_build_object('leader_id',previous_leader_id),jsonb_build_object('leader_id',new_leader_id)
from public.club_leadership_history where leadership_invitation_id is null
union all
select true,md5('legacy:event_audit:'||id)::uuid,'events',action,'event_plan',plan_id,
  actor_id,actor_name_snapshot,case when actor_is_system then 'system' else 'unknown' end,recorded_at,reason,
  jsonb_strip_nulls(jsonb_build_object('status',before_data->'status','version',before_data->'version')),
  jsonb_strip_nulls(jsonb_build_object('decision',after_data->'decision','revision_id',after_data->'revision_id','status',after_data->'status'))
from public.club_event_audit
where action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed')
union all
select true,md5('legacy:event_execution:'||a.id)::uuid,'events','started','event_plan',e.plan_id,
  a.actor_id,null,'unknown',a.recorded_at,null,'{}'::jsonb,'{}'::jsonb
from campuslink_private.event_execution_audit a join public.club_events e on e.id=a.event_id where a.action='started'
union all
select true,md5('legacy:venue:'||id)::uuid,'venues','settings_changed','venue',venue_id,
  actor_id,actor_name_snapshot,'unknown',recorded_at,reason,
  jsonb_strip_nulls(jsonb_build_object('capacity',before_data->'capacity','enabled',before_data->'enabled')),
  jsonb_strip_nulls(jsonb_build_object('capacity',after_data->'capacity','enabled',after_data->'enabled'))
from public.club_event_venue_audit
union all
select true,md5('legacy:venue_buffer:'||id)::uuid,'venues','buffers_changed','venue',venue_id,
  administrator_id,administrator_name,'unknown',recorded_at,null,'{}'::jsonb,'{}'::jsonb
from public.club_event_venue_buffer_audit
union all
select true,md5('legacy:club_post:'||id)::uuid,'clubs',action,'club_post',post_id,
  administrator_id,administrator_name_snapshot,'unknown',recorded_at,reason,
  jsonb_build_object('version',previous_version),jsonb_build_object('version',new_version)
from public.club_post_moderation_history
union all
select true,md5('legacy:forum:'||question_id)::uuid,'forums','archived','academic_question',question_id,
  moderator_id,moderator_name,'unknown',archived_at,reason,'{"status":"active"}','{"status":"archived"}'
from campuslink_private.academic_archives
union all
select true,md5('legacy:announcement:'||announcement_id||':'||version)::uuid,'announcements',action,'university_announcement',announcement_id,
  actor,null,'unknown',recorded_at,reason,jsonb_build_object('version',version-1),jsonb_build_object('version',version)
from campuslink_private.university_announcement_audit
union all
select true,md5('legacy:administrator:'||id)::uuid,'governance',action,
  case when target_id is null then 'administrator_invitation' else 'administrator_account' end,coalesce(target_id,invitation_id),
  actor_id,actor_name,actor_authority,recorded_at,reason,'{}'::jsonb,
  jsonb_strip_nulls(jsonb_build_object('invitation_id',invitation_id))
from campuslink_private.administrator_account_audit where target_id is not null or invitation_id is not null;

insert into campuslink_private.administrative_decisions
  (legacy_record,id,module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,recorded_at,reason,after_values,reverses_id)
select true,md5('legacy:cancellation_request:'||r.id)::uuid,'events','requested','event_cancellation_request',r.id,
  r.requested_by,r.administrator_name_snapshot,'unknown',r.requested_at,r.reason,
  jsonb_build_object('event_id',r.event_id,'status','pending','event_version',r.expected_event_version),null::uuid
from public.club_event_cancellation_requests r
where not exists(select from campuslink_private.administrative_decisions d
  where d.entity_type='event_cancellation_request' and d.entity_id=r.id and d.action='requested')
union all
select true,md5('legacy:cancellation_outcome:'||o.request_id)::uuid,'events',o.outcome,'event_cancellation_request',o.request_id,
  o.actor_id,o.actor_name_snapshot,case when o.actor_is_system then 'system' else 'unknown' end,o.recorded_at,o.reason,
  jsonb_build_object('event_id',o.event_id,'status',o.outcome,'event_version',o.event_version),
  case when o.outcome in ('withdrawn','resolved_by_reschedule') then md5('legacy:cancellation_request:'||o.request_id)::uuid end
from public.club_event_cancellation_request_outcomes o
where not exists(select from campuslink_private.administrative_decisions d
  where d.entity_type='event_cancellation_request' and d.entity_id=o.request_id);

insert into campuslink_private.administrative_decisions
  (legacy_record,administrative_event,id,module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,recorded_at,reason,after_values)
select true,false,md5('legacy:event_audit:'||id)::uuid,'events',action,'event_plan',plan_id,
  actor_id,actor_name_snapshot,'unknown',recorded_at,reason,
  jsonb_strip_nulls(jsonb_build_object('revision_id',after_data->'revision_id','version',after_data->'version'))
from public.club_event_audit
where action in ('concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled','submitted');

commit;
