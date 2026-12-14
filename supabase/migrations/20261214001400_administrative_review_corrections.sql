begin;
set local lock_timeout='5s';

alter table public.clubs add column status_revision uuid not null default gen_random_uuid();
grant select(status_revision) on public.clubs to authenticated;
create function campuslink_private.advance_club_status_revision()
returns trigger language plpgsql set search_path='' as $$
begin
  new.status_revision:=case when old.status is distinct from new.status then gen_random_uuid() else old.status_revision end;
  return new;
end;
$$;
create trigger advance_club_status_revision before update on public.clubs
  for each row execute function campuslink_private.advance_club_status_revision();
revoke all on function campuslink_private.advance_club_status_revision() from public,anon,authenticated,service_role;

alter function public.change_club_status(uuid,text,text,text,text) set schema campuslink_private;
revoke all on function campuslink_private.change_club_status(uuid,text,text,text,text) from public,anon,authenticated,service_role;
create function public.change_club_status(p_club_id uuid,p_expected_status text,p_new_status text,p_reason text,
  p_student_notice text default null,p_expected_revision uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare current_revision uuid;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Administrator access required.';
  end if;
  select status_revision into current_revision from public.clubs where id=p_club_id for update;
  if not found or p_expected_revision is null or current_revision is distinct from p_expected_revision then
    raise exception using errcode='PT409',message='The Club status changed. Refresh before trying again.';
  end if;
  perform campuslink_private.change_club_status(p_club_id,p_expected_status,p_new_status,p_reason,p_student_notice);
end;
$$;
revoke all on function public.change_club_status(uuid,text,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.change_club_status(uuid,text,text,text,text,uuid) to authenticated;

create function campuslink_private.latest_decision(p_type text,p_entity uuid,p_actions text[])
returns campuslink_private.administrative_decisions language sql stable set search_path='' as $$
  select d from campuslink_private.administrative_decisions d
  where d.entity_type=p_type and d.entity_id=p_entity and d.action=any(p_actions)
  order by d.recorded_at desc,d.id desc limit 1;
$$;
revoke all on function campuslink_private.latest_decision(text,uuid,text[]) from public,anon,authenticated,service_role;
create or replace function campuslink_private.record_club_status_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text := campuslink_private.lock_administrator_authority(auth.uid());
  prior campuslink_private.administrative_decisions;
begin
  if authority is null or new.administrator_id is distinct from auth.uid() then
    raise exception using errcode='42501',message='Club status requires administrator authority.';
  end if;
  prior := campuslink_private.latest_decision('club',new.club_id,array['status_changed']);
  if prior.before_values->>'status' is distinct from new.new_status
    or prior.after_values->>'status' is distinct from new.previous_status then prior:=null; end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id)
  values ('clubs','status_changed','club',new.club_id,new.administrator_id,
    campuslink_private.account_actor_name(new.administrator_id),authority,new.reason,
    jsonb_build_object('status',new.previous_status),jsonb_build_object('status',new.new_status),
    authority='super_administrator',prior.id);
  return new;
end;
$$;

create or replace function campuslink_private.record_club_post_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text:=campuslink_private.lock_administrator_authority(auth.uid());
  prior campuslink_private.administrative_decisions;
begin
  if authority is null or new.administrator_id is distinct from auth.uid() then
    raise exception using errcode='42501',message='Club post moderation requires administrator authority.';
  end if;
  prior:=campuslink_private.latest_decision('club_post',new.post_id,array['archived','unarchived']);
  if prior.action=new.action then prior:=null; end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id)
  values ('clubs',new.action,'club_post',new.post_id,new.administrator_id,new.administrator_name_snapshot,authority,new.reason,
    jsonb_build_object('archived',new.action='unarchived','version',new.previous_version),
    jsonb_build_object('archived',new.action='archived','version',new.new_version),
    authority='super_administrator',prior.id);
  return new;
end;
$$;

create or replace function campuslink_private.record_event_administration_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text := campuslink_private.administrator_authority(new.actor_id);
  prior campuslink_private.administrative_decisions;
  old_revision public.club_event_revisions;
  actual_revision public.club_event_revisions;
  revision_id uuid;
  materially_changed boolean:=false;
  administrative boolean := new.action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed')
    and (authority is not null or new.actor_is_system);
begin
  if new.action not in ('concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled',
    'submitted','reviewed','published','revision_activated','frozen','resumed','cancelled','completed') then return new; end if;
  select r.id into revision_id from public.club_event_revisions r
  where r.plan_id=new.plan_id and (r.id::text=coalesce(new.after_data->>'revision_id',new.after_data#>>'{revision,id}')
    or exists(select from public.club_event_change_requests q where q.id::text=new.after_data->>'request_id'
      and q.event_id=new.event_id and q.revision_id=r.id)) limit 1;
  if new.action in ('frozen','resumed') then
    prior:=campuslink_private.latest_decision('event_plan',new.plan_id,array['frozen','resumed']);
    if new.action=prior.action then prior:=null; end if;
  elsif new.action='revision_activated' then
    select * into old_revision from public.club_event_revisions where id::text=new.before_data->>'id';
    select * into actual_revision from public.club_event_revisions where id=revision_id;
    materially_changed:=row(old_revision.venue_id,old_revision.external_location,old_revision.starts_at,old_revision.ends_at,
      old_revision.capacity,old_revision.audience,old_revision.registration_mode,old_revision.fee_myr) is distinct from
      row(actual_revision.venue_id,actual_revision.external_location,actual_revision.starts_at,actual_revision.ends_at,
      actual_revision.capacity,actual_revision.audience,actual_revision.registration_mode,actual_revision.fee_myr);
    if materially_changed then
      prior:=campuslink_private.latest_decision('event_plan',new.plan_id,array['revision_activated']);
    end if;
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id,administrative_event)
  values ('events',new.action,'event_plan',new.plan_id,new.actor_id,new.actor_name_snapshot,
    coalesce(authority,case when new.actor_is_system then 'system' else 'non_administrative' end),new.reason,
    jsonb_strip_nulls(jsonb_build_object('status',new.before_data->'status','version',new.before_data->'version','venue_id',old_revision.venue_id,'starts_at',old_revision.starts_at,'ends_at',old_revision.ends_at,'capacity',old_revision.capacity,'registration_mode',old_revision.registration_mode)),
    jsonb_strip_nulls(jsonb_build_object('status',new.after_data->'status','version',new.after_data->'version',
      'decision',new.after_data->'decision','revision_id',revision_id,
      'venue_id',actual_revision.venue_id,'starts_at',actual_revision.starts_at,'ends_at',actual_revision.ends_at,'capacity',actual_revision.capacity,'registration_mode',actual_revision.registration_mode,'request_id',new.after_data->'request_id','plan_id',new.plan_id)),
    coalesce(authority='super_administrator' and (new.action in ('frozen','resumed','cancelled') or (new.action='revision_activated' and materially_changed)
      or (new.action='reviewed' and new.after_data->>'decision' in ('approved','rejected'))),false),prior.id,administrative);
  return new;
end;
$$;

create or replace function campuslink_private.guard_protected_event_review()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(
    select from public.club_event_revisions next_revision
    join campuslink_private.administrative_decisions d on d.entity_type='event_plan' and d.entity_id=next_revision.plan_id
    left join public.club_event_change_requests request on request.id::text=d.after_values->>'request_id'
    join public.club_event_revisions prior on prior.plan_id=next_revision.plan_id
      and prior.id::text=coalesce(d.after_values->>'revision_id',request.revision_id::text)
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

create function campuslink_private.guard_protected_event_effect()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior campuslink_private.administrative_decisions;
begin
  if new.status='completed' or (new.status='cancelled' and new.cancelled_by_system) then return new; end if;
  if new.frozen_at is not distinct from old.frozen_at and new.status=old.status
    and new.effective_revision_id=old.effective_revision_id then return new; end if;
  select d.* into prior from campuslink_private.administrative_decisions d
  where d.entity_type='event_plan' and d.entity_id=old.plan_id and d.protected
    and ((d.action='resumed' and (new.frozen_at is not null or new.status='cancelled'))
      or (d.action='revision_activated' and (new.effective_revision_id<>old.effective_revision_id or new.status='cancelled')))
    and not exists(select from campuslink_private.administrative_decisions r where r.reverses_id=d.id)
  order by d.recorded_at desc,d.id desc limit 1;
  if prior.id is not null and campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='This Event operation would reverse a protected decision.';
  end if;
  return new;
end;
$$;
create trigger guard_protected_event_effect before update of frozen_at,status,effective_revision_id on public.club_events
  for each row execute function campuslink_private.guard_protected_event_effect();
revoke all on function campuslink_private.guard_protected_event_effect() from public,anon,authenticated,service_role;

create function campuslink_private.record_event_start_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare authority text:=campuslink_private.administrator_authority(new.actor_id);
begin
  if new.action='started' then
    insert into campuslink_private.administrative_decisions
      (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,recorded_at,reason,after_values,administrative_event)
    select 'events','started','event_plan',plan_id,new.actor_id,campuslink_private.account_actor_name(new.actor_id),
      coalesce(authority,'non_administrative'),new.recorded_at,new.reason,
      jsonb_build_object('event_id',id,'status','started'),authority is not null
    from public.club_events where id=new.event_id;
  end if;
  return new;
end;
$$;
create trigger record_event_start_decision after insert on campuslink_private.event_execution_audit
  for each row execute function campuslink_private.record_event_start_decision();
revoke all on function campuslink_private.record_event_start_decision() from public,anon,authenticated,service_role;
create view campuslink_private.audit_history_projection as
select d.*,
  case when d.entity_type='event_cancellation_request' then 'event_plan'
       when d.entity_type in ('club_application','club_leadership') and c.id is not null then 'club'
       when d.entity_type='administrator_invitation' and coalesce(i.user_id,i.retired_user_id) is not null then 'administrator_account'
       else d.entity_type end history_type,
  coalesce(e.plan_id,c.id,i.user_id,i.retired_user_id,d.entity_id) history_id,
  coalesce(p.title,c.name,a.name,u.title,q.title,m.title,v.name,ap.full_name,i.recipient_name) entity_name
from campuslink_private.administrative_decisions d
left join public.club_event_cancellation_requests cr on d.entity_type='event_cancellation_request' and cr.id=d.entity_id
left join public.club_events e on e.id=cr.event_id
left join public.club_event_plans p on p.id=coalesce(e.plan_id,case when d.entity_type='event_plan' then d.entity_id end)
left join public.club_applications a on d.entity_type='club_application' and a.id=d.entity_id
left join public.clubs c on (d.entity_type in ('club','club_leadership') and c.id=d.entity_id) or c.application_id=a.id
left join campuslink_private.administrator_invitations i on d.entity_type='administrator_invitation' and i.id=d.entity_id
left join campuslink_private.administrator_profiles ap on ap.user_id=coalesce(i.user_id,case when d.entity_type='administrator_account' then d.entity_id end)
left join campuslink_private.university_announcements u on d.entity_type='university_announcement' and u.id=d.entity_id
left join campuslink_private.academic_questions q on d.entity_type='academic_question' and q.id=d.entity_id
left join public.marketplace_listings m on d.entity_type='marketplace_listing' and m.id=d.entity_id
left join public.club_event_venues v on d.entity_type='venue' and v.id=d.entity_id;
revoke all on campuslink_private.audit_history_projection from public,anon,authenticated,service_role;

create function campuslink_private.may_read_audit_entity(p_type text,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.is_platform_administrator() and case p_type
    when 'event_plan' then exists(select from public.club_events where plan_id=p_id)
    when 'club' then exists(select from public.clubs where id=p_id)
    when 'club_application' then exists(select from public.club_applications where id=p_id and reviewed_at is not null)
    when 'university_announcement' then exists(select from campuslink_private.university_announcements where id=p_id)
    when 'academic_question' then exists(select from campuslink_private.academic_questions where id=p_id)
    when 'club_post' then exists(select from public.club_posts where id=p_id)
    when 'marketplace_listing' then exists(select from public.marketplace_listings where id=p_id)
    when 'venue' then exists(select from public.club_event_venues where id=p_id)
    else false end;
$$;
revoke all on function campuslink_private.may_read_audit_entity(text,uuid) from public,anon,authenticated,service_role;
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
          or (history_type='event_plan' and action in ('started','concept_created','submitted')))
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
        or (d.history_type='event_plan' and d.action in ('started','concept_created','submitted')))
      and (case when p_history then d.history_type=p_entity_type and d.history_id=p_entity_id
           else (p_entity_type is null or d.entity_type=p_entity_type) and (p_entity_id is null or d.entity_id=p_entity_id) end)
      and (p_from is null or d.recorded_at>=p_from) and (p_to is null or d.recorded_at<p_to)
      and (p_protected is null or (not d.legacy_record and d.protected=p_protected))
      and (p_reversed is null or (reversal.id is not null)=p_reversed)
      and (term='' or strpos(lower(concat_ws(' ',d.action,d.actor_name,d.reason,d.entity_name,d.entity_id)),term)>0)
    order by d.recorded_at desc,d.id desc limit 31 offset (p_offset+coalesce(first_offset,0));
end;
$$;

create function public.campuslink_audit_filter_options()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='Super Administrator audit access required.';
  end if;
  return jsonb_build_object(
    'actors',(select coalesce(jsonb_agg(jsonb_build_object('value',actor_id,'label',name) order by name,actor_id),'[]')
      from (select distinct on(actor_id) actor_id,actor_name name from campuslink_private.administrative_decisions
        where administrative_event and actor_id is not null and actor_name is not null
        order by actor_id,recorded_at desc,id desc) actors),
    'modules',(select jsonb_agg(distinct module order by module) from campuslink_private.administrative_decisions where administrative_event),
    'actions',(select jsonb_agg(distinct action order by action) from campuslink_private.administrative_decisions where administrative_event),
    'authorities',(select jsonb_agg(distinct actor_authority order by actor_authority) from campuslink_private.administrative_decisions where administrative_event),
    'entityTypes',(select jsonb_agg(distinct entity_type order by entity_type) from campuslink_private.administrative_decisions where administrative_event));
end;
$$;
revoke all on function public.campuslink_audit_filter_options() from public,anon,authenticated,service_role;
grant execute on function public.campuslink_audit_filter_options() to authenticated;

create or replace function campuslink_private.preserve_archived_announcement()
returns trigger language plpgsql security definer set search_path='' as $$
declare normalized_body text; previous_body text; body_lock bigint;
begin
  if tg_op<>'INSERT' and old.status='archived' and exists(select from campuslink_private.administrative_decisions d
    where d.entity_type='university_announcement' and d.entity_id=old.id and d.action='archive' and d.protected) then
    raise exception using errcode='42501',message='This announcement archive decision is protected.';
  end if;
  if tg_op='DELETE' then return old; end if;
  -- Compare text in the private source table. Keep content out of the ledger,
  -- and serialize an archive against a concurrent copy under a new UUID.
  normalized_body:=lower(btrim(regexp_replace(new.body,'[[:space:]]+',' ','g')));
  if tg_op='UPDATE' then previous_body:=lower(btrim(regexp_replace(old.body,'[[:space:]]+',' ','g'))); end if;
  for body_lock in select distinct hashtextextended(body,214008)
    from unnest(array[normalized_body,previous_body]) body where body is not null order by 1
  loop
    perform pg_advisory_xact_lock(body_lock);
  end loop;
  if exists(select from campuslink_private.university_announcements a
    join campuslink_private.administrative_decisions d on d.entity_id=a.id
    where a.id<>new.id and a.status='archived' and d.entity_type='university_announcement'
      and d.action='archive' and d.protected
      and lower(btrim(regexp_replace(a.body,'[[:space:]]+',' ','g')))=any(array[normalized_body,previous_body])) then
    raise exception using errcode='PT422',message='This content repeats a protected announcement archive.';
  end if;
  return new;
end;
$$;
create function campuslink_private.guard_protected_event_venue()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.club_events e join campuslink_private.administrative_decisions d on d.entity_id=e.plan_id
    where e.id=new.event_id and d.entity_type='event_plan' and d.action='revision_activated' and d.protected
      and not exists(select from campuslink_private.administrative_decisions r where r.reverses_id=d.id))
    and campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='This venue belongs to a protected Event arrangement decision.';
  end if;
  return new;
end;
$$;
create trigger guard_protected_event_venue before insert on public.club_event_venue_reclamations
  for each row execute function campuslink_private.guard_protected_event_venue();
revoke all on function campuslink_private.guard_protected_event_venue() from public,anon,authenticated,service_role;

commit;
