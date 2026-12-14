begin;
set local lock_timeout='5s';

-- Both activation paths use this allowlist. Immutable revision IDs, their
-- authors and submission times identify provenance, rather than arrangements.
create function campuslink_private.event_revision_material(r public.club_event_revisions)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object(
    'campus_kind',r.campus_kind,'venue_id',r.venue_id,'external_location',r.external_location,
    'starts_at',r.starts_at,'ends_at',r.ends_at,'expected_attendance',r.expected_attendance,
    'capacity',r.capacity,'audience',r.audience,'registration_mode',r.registration_mode,'fee_myr',r.fee_myr);
$$;

create function campuslink_private.event_revision_audit_fields(r public.club_event_revisions)
returns jsonb language sql immutable set search_path='' as $$
  select campuslink_private.event_revision_material(r) ||
    jsonb_build_object('revision_id',r.id,'title',r.title,'description',r.description);
$$;

create function campuslink_private.current_event_arrangement_protection(p_plan uuid)
returns campuslink_private.administrative_decisions
language sql stable set search_path='' as $$
  select d from campuslink_private.administrative_decisions d
  where d.entity_type='event_plan' and d.entity_id=p_plan and d.protected
    and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
    and (d.action='revision_activated' or (d.action='reviewed' and d.after_values->>'decision'='approved'
      and exists(select from public.club_event_audit publication where publication.plan_id=p_plan
        and publication.action='published' and publication.after_data->>'revision_id'=d.after_values->>'revision_id')))
  order by d.recorded_at desc,d.id desc limit 1;
$$;

create or replace function campuslink_private.guard_protected_event_effect()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  protection campuslink_private.administrative_decisions;
  previous_revision public.club_event_revisions;
  next_revision public.club_event_revisions;
  substantive boolean := false;
begin
  if new.status='completed' or (new.status='cancelled' and new.cancelled_by_system) then return new; end if;
  if new.frozen_at is not distinct from old.frozen_at and new.status=old.status
    and new.effective_revision_id=old.effective_revision_id then return new; end if;
  if new.effective_revision_id<>old.effective_revision_id then
    select * into strict previous_revision from public.club_event_revisions
      where id=old.effective_revision_id and plan_id=old.plan_id;
    select * into strict next_revision from public.club_event_revisions
      where id=new.effective_revision_id and plan_id=old.plan_id;
    substantive:=campuslink_private.event_revision_material(previous_revision) is distinct from
      campuslink_private.event_revision_material(next_revision);
  end if;
  protection:=campuslink_private.current_event_arrangement_protection(old.plan_id);
  if (protection.id is not null and (substantive or (protection.action='revision_activated' and new.status='cancelled')))
     or ((new.frozen_at is distinct from old.frozen_at and new.frozen_at is not null or new.status='cancelled') and exists(
       select from campuslink_private.administrative_decisions d
       where d.entity_type='event_plan' and d.entity_id=old.plan_id and d.action='resumed' and d.protected
         and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
     )) then
    if campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
      raise exception using errcode='42501',message='This Event operation would reverse a protected decision.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function campuslink_private.event_revision_material(public.club_event_revisions),
  campuslink_private.event_revision_audit_fields(public.club_event_revisions),
  campuslink_private.current_event_arrangement_protection(uuid) from public,anon,authenticated,service_role;

create or replace function campuslink_private.record_event_administration_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text := campuslink_private.administrator_authority(new.actor_id);
  leader_activation boolean:=new.action='revision_activated' and new.after_data->>'id' is not null
    and new.after_data->'revision' is null;
  prior campuslink_private.administrative_decisions;
  old_revision public.club_event_revisions;
  actual_revision public.club_event_revisions;
  revision_id uuid;
  materially_changed boolean:=false;
  administrative boolean := new.action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed')
    and ((authority is not null and not leader_activation) or new.actor_is_system);
begin
  if new.action not in ('concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled',
    'submitted','reviewed','published','revision_activated','frozen','resumed','cancelled','completed') then return new; end if;
  select r.id into revision_id from public.club_event_revisions r
  where r.plan_id=new.plan_id and (r.id::text=coalesce(new.after_data->>'revision_id',new.after_data#>>'{revision,id}',case when new.action='revision_activated' then new.after_data->>'id' end)
    or exists(select from public.club_event_change_requests q where q.id::text=new.after_data->>'request_id'
      and q.event_id=new.event_id and q.revision_id=r.id)) limit 1;
  if new.action in ('frozen','resumed') then
    prior:=campuslink_private.latest_decision('event_plan',new.plan_id,array['frozen','resumed']);
    if new.action=prior.action then prior:=null; end if;
  elsif new.action='revision_activated' then
    select * into strict old_revision from public.club_event_revisions where id::text=new.before_data->>'id' and plan_id=new.plan_id;
    select * into strict actual_revision from public.club_event_revisions where id=revision_id and plan_id=new.plan_id;
    materially_changed:=campuslink_private.event_revision_material(old_revision) is distinct from
      campuslink_private.event_revision_material(actual_revision);
    if materially_changed then
      prior:=campuslink_private.current_event_arrangement_protection(new.plan_id);
    end if;
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id,administrative_event)
  values ('events',new.action,'event_plan',new.plan_id,new.actor_id,new.actor_name_snapshot,
    case when leader_activation then 'club_leader'
      else coalesce(authority,case when new.actor_is_system then 'system' else 'non_administrative' end) end,new.reason,
    jsonb_strip_nulls(jsonb_build_object('status',new.before_data->'status','version',new.before_data->'version')) || case when new.action='revision_activated' then campuslink_private.event_revision_audit_fields(old_revision) else '{}'::jsonb end,
    jsonb_strip_nulls(jsonb_build_object('status',new.after_data->'status','version',new.after_data->'version',
      'decision',new.after_data->'decision','revision_id',revision_id,
      'request_id',new.after_data->'request_id','plan_id',new.plan_id)) || case when new.action='revision_activated' then campuslink_private.event_revision_audit_fields(actual_revision) else '{}'::jsonb end,
    coalesce(authority='super_administrator' and not leader_activation and (new.action in ('frozen','resumed','cancelled') or (new.action='revision_activated' and materially_changed)
      or (new.action='reviewed' and new.after_data->>'decision' in ('approved','rejected'))),false),prior.id,administrative);
  return new;
end;
$$;


create or replace function public.campuslink_administrative_decisions(
  p_actor uuid default null,p_authority text default null,p_module text default null,
  p_action text default null,p_entity_type text default null,p_entity_id uuid default null,
  p_from timestamptz default null,p_to timestamptz default null,p_protected boolean default null,
  p_reversed boolean default null,p_search text default '',p_offset integer default 0,p_focus uuid default null,
  p_history boolean default false
)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare term text := lower(btrim(coalesce(p_search,'')));
  first_offset integer := 0;
  super_access boolean := campuslink_private.administrator_authority(auth.uid())='super_administrator';
begin
  if super_access is distinct from true and not (p_history is true and campuslink_private.may_read_audit_entity(p_entity_type,p_entity_id) is true) then
    raise exception using errcode='42501',message='Super Administrator audit access required.';
  end if;
  if length(term)>120 or p_from>=p_to or p_offset is null or p_offset<0 then
    raise exception using errcode='22023',message='Invalid audit filters.';
  end if;
  if p_history and (p_entity_type is null or p_entity_id is null) then
    raise exception using errcode='22023',message='Entity history requires one identified entity.';
  end if;
  if p_focus is not null and p_offset=0 and p_entity_type is not null and p_entity_id is not null then
    select ((position-1)/30*30)::integer into first_offset from (
      select id,row_number() over(order by recorded_at desc,id desc) as position
      from campuslink_private.audit_history_projection
      where history_type=p_entity_type and history_id=p_entity_id
        and (super_access or administrative_event or history_type='marketplace_listing'
          or (history_type='event_plan' and action in ('started','concept_created','submitted','revision_activated')))
    ) ranked where id=p_focus;
  end if;
  return query
    select jsonb_build_object('id',d.id,'module',d.module,'action',d.action,'entity_type',d.entity_type,
      'entity_id',d.entity_id,'entity_name',d.entity_name,'history_type',d.history_type,'history_id',d.history_id,'actor_id',d.actor_id,'actor_name',d.actor_name,'actor_authority',d.actor_authority,
      'recorded_at',d.recorded_at,'reason',d.reason,'before',d.before_values,'after',d.after_values,
      'protected',d.protected,'legacy',d.legacy_record,'investigation_id',d.investigation_id,'reverses_id',d.reverses_id,
      'reversal_id',reversal.id,'page_offset',p_offset+coalesce(first_offset,0))
    from campuslink_private.audit_history_projection d
    left join campuslink_private.administrative_decisions reversal on reversal.reverses_id=d.id
    where (d.administrative_event or p_history) and (p_actor is null or d.actor_id=p_actor) and (p_authority is null or d.actor_authority=p_authority)
      and (p_module is null or d.module=p_module) and (p_action is null or d.action=p_action)
      and (super_access or d.administrative_event or d.history_type='marketplace_listing'
        or (d.history_type='event_plan' and d.action in ('started','concept_created','submitted','revision_activated')))
      and (case when p_history then d.history_type=p_entity_type and d.history_id=p_entity_id
           else (p_entity_type is null or d.entity_type=p_entity_type) and (p_entity_id is null or d.entity_id=p_entity_id) end)
      and (p_from is null or d.recorded_at>=p_from) and (p_to is null or d.recorded_at<p_to)
      and (p_protected is null or (not d.legacy_record and d.protected=p_protected))
      and (p_reversed is null or (reversal.id is not null)=p_reversed)
      and (term='' or strpos(lower(concat_ws(' ',d.action,d.actor_name,d.reason,d.entity_name,d.entity_id)),term)>0)
    order by d.recorded_at desc,d.id desc limit 31 offset (p_offset+coalesce(first_offset,0));
end;
$$;

create or replace function campuslink_private.guard_protected_event_venue()
returns trigger language plpgsql security definer set search_path='' as $$
declare protection campuslink_private.administrative_decisions;
begin
  select (campuslink_private.current_event_arrangement_protection(e.plan_id)).* into protection
  from public.club_events e where e.id=new.event_id;
  if protection.id is not null
    and campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='This venue belongs to a protected Event arrangement decision.';
  end if;
  return new;
end;
$$;

commit;
