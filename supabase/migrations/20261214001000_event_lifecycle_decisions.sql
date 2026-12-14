begin;
set local lock_timeout='5s';

create function campuslink_private.current_event_freeze_protection(p_event uuid)
returns campuslink_private.administrative_decisions
language sql stable set search_path='' as $$
  select d from campuslink_private.administrative_decisions d
  where d.entity_type='event_plan' and d.entity_id=(select plan_id from public.club_events where id=p_event)
    and d.action='frozen' and d.protected
    and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
  order by d.recorded_at desc,d.id desc limit 1;
$$;

create function campuslink_private.guard_protected_event_freeze()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior campuslink_private.administrative_decisions;
begin
  if new.status<>'published' or old.frozen_at is null
    or (new.frozen_at is not distinct from old.frozen_at
      and new.freeze_cancellation_at is not distinct from old.freeze_cancellation_at) then
    return new;
  end if;
  prior := campuslink_private.current_event_freeze_protection(old.id);
  if prior.id is not null then
    if campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
      raise exception using errcode='42501',message='This Event freeze decision is protected.';
    end if;
    if new.frozen_at is not null then
      raise exception using errcode='PT422',message='No eligible freeze deadline change is defined for this protected Event.';
    end if;
  end if;
  return new;
end;
$$;
create trigger protect_event_freeze before update of frozen_at,freeze_cancellation_at on public.club_events
  for each row execute function campuslink_private.guard_protected_event_freeze();

create function campuslink_private.record_event_administration_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text := campuslink_private.administrator_authority(new.actor_id);
  prior campuslink_private.administrative_decisions;
  administrative boolean := new.action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed')
    and (authority is not null or new.actor_is_system);
begin
  if new.action not in ('concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled',
    'submitted','reviewed','published','revision_activated','frozen','resumed','cancelled','completed') then return new; end if;
  if new.event_id is not null and new.action in ('resumed','revision_activated')
      and exists(select from public.club_events e where e.id=new.event_id and e.status='published' and e.frozen_at is null) then
    prior := campuslink_private.current_event_freeze_protection(new.event_id);
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id,administrative_event)
  values ('events',new.action,'event_plan',new.plan_id,new.actor_id,new.actor_name_snapshot,
    coalesce(authority,case when new.actor_is_system then 'system' else 'non_administrative' end),new.reason,
    jsonb_strip_nulls(jsonb_build_object('status',new.before_data->'status','version',new.before_data->'version')),
    jsonb_strip_nulls(jsonb_build_object('status',new.after_data->'status','version',new.after_data->'version',
      'decision',new.after_data->'decision','revision_id',new.after_data->'revision_id',
      'request_id',new.after_data->'request_id','plan_id',new.plan_id)),
    coalesce(authority='super_administrator' and (new.action in ('frozen','cancelled')
      or (new.action='reviewed' and new.after_data->>'decision' in ('approved','rejected'))),false),prior.id,administrative);
  return new;
end;
$$;
create trigger record_event_administration_decision after insert on public.club_event_audit
  for each row execute function campuslink_private.record_event_administration_decision();

-- A fresh UUID alone is insufficient to reconsider a protected rejection.
-- A materially changed proposal can use the existing re-review workflow.
create function campuslink_private.guard_protected_event_review()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(
    select from public.club_event_revisions next_revision
    join campuslink_private.administrative_decisions d on d.entity_type='event_plan' and d.entity_id=next_revision.plan_id
    join public.club_event_revisions prior on prior.id::text=d.after_values->>'revision_id'
    where next_revision.id=new.revision_id and d.action='reviewed' and d.protected
      and d.after_values->>'decision'='rejected'
      and (prior.campus_kind,prior.venue_id,prior.external_location,prior.starts_at,prior.ends_at,
        prior.expected_attendance,prior.capacity,prior.audience,prior.registration_mode,prior.fee_myr)
        is not distinct from
        (next_revision.campus_kind,next_revision.venue_id,next_revision.external_location,next_revision.starts_at,next_revision.ends_at,
        next_revision.expected_attendance,next_revision.capacity,next_revision.audience,next_revision.registration_mode,next_revision.fee_myr)
  ) then
    raise exception using errcode='PT422',message='This submission repeats the arrangements from a protected rejection.';
  end if;
  return new;
end;
$$;
create trigger guard_protected_event_review before insert on public.club_event_reviews
  for each row execute function campuslink_private.guard_protected_event_review();

revoke all on function campuslink_private.current_event_freeze_protection(uuid),
  campuslink_private.guard_protected_event_freeze(),campuslink_private.record_event_administration_decision(),
  campuslink_private.guard_protected_event_review()
  from public,anon,authenticated,service_role;

create function campuslink_private.record_club_application_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare authority text;
begin
  if old.status=new.status then return new; end if;
  if exists(select from campuslink_private.administrative_decisions d
    where d.entity_type='club_application' and d.entity_id=old.id and d.protected) then
    raise exception using errcode='PT422',message='No reversal is defined for this protected Club application decision.';
  end if;
  if old.status<>'pending' or new.status not in ('approved','rejected') then return new; end if;
  authority := campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or new.reviewed_by is distinct from auth.uid() then
    raise exception using errcode='42501',message='Club application review requires administrator authority.';
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected)
  values ('clubs',new.status,'club_application',new.id,new.reviewed_by,
    campuslink_private.account_actor_name(new.reviewed_by),authority,new.rejection_reason,
    jsonb_build_object('status',old.status),jsonb_build_object('status',new.status),authority='super_administrator');
  return new;
end;
$$;
create trigger record_club_application_decision after update of status on public.club_applications
  for each row execute function campuslink_private.record_club_application_decision();

create function campuslink_private.project_administrator_account_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare original uuid;
begin
  if new.invitation_id is null and new.target_id is null then return new; end if;
  if new.target_id is not null and new.action='reactivated' then
    select d.id into original from campuslink_private.administrative_decisions d
    where d.entity_type='administrator_account' and d.entity_id=new.target_id and d.action='suspended'
      and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
    order by d.recorded_at desc,d.id desc limit 1;
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,after_values,protected,reverses_id)
  values ('governance',new.action,
    case when new.target_id is null then 'administrator_invitation' else 'administrator_account' end,
    coalesce(new.target_id,new.invitation_id),new.actor_id,new.actor_name,new.actor_authority,new.reason,
    jsonb_strip_nulls(jsonb_build_object('invitation_id',new.invitation_id)),
    new.actor_authority='super_administrator' and new.action in ('invited','resent','revoked','suspended','reactivated'),original);
  return new;
end;
$$;
create trigger project_administrator_account_decision after insert on campuslink_private.administrator_account_audit
  for each row execute function campuslink_private.project_administrator_account_decision();
revoke all on function campuslink_private.record_club_application_decision(),campuslink_private.project_administrator_account_decision()
  from public,anon,authenticated,service_role;

commit;
