begin;
set local lock_timeout='5s';

create table campuslink_private.administrative_decisions (
  id uuid primary key default gen_random_uuid(),
  module text not null,
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  actor_id uuid,
  actor_name text,
  actor_authority text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  reason text,
  before_values jsonb not null default '{}',
  after_values jsonb not null default '{}',
  protected boolean not null default false,
  legacy_record boolean not null default false,
  administrative_event boolean not null default true,
  investigation_id uuid,
  reverses_id uuid unique references campuslink_private.administrative_decisions(id)
);
alter table campuslink_private.administrative_decisions enable row level security;
revoke all on campuslink_private.administrative_decisions from public,anon,authenticated,service_role;
create index administrative_decisions_entity on campuslink_private.administrative_decisions
  (entity_type,entity_id,recorded_at desc,id desc);
create index administrative_decisions_feed on campuslink_private.administrative_decisions
  (recorded_at desc,id desc) where administrative_event;
create index administrative_decisions_actor on campuslink_private.administrative_decisions
  (actor_id,recorded_at desc,id desc) where administrative_event;
create unique index administrative_decisions_cancellation_request
  on campuslink_private.administrative_decisions(entity_id)
  where entity_type='event_cancellation_request' and action='requested';

create trigger administrative_decisions_immutable before update or delete
  on campuslink_private.administrative_decisions for each row
  execute function campuslink_private.club_event_immutable_record();

create function campuslink_private.cancellation_request_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  authority text;
  original campuslink_private.administrative_decisions;
  is_reversal boolean;
begin
  if tg_table_name='club_event_cancellation_requests' then
    authority := campuslink_private.lock_administrator_authority(actor);
    if authority is null or actor is distinct from new.requested_by then
      raise exception using errcode='42501',message='Administrator authority required to request cancellation.';
    end if;
    insert into campuslink_private.administrative_decisions
      (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,after_values,protected)
    values ('events','requested','event_cancellation_request',new.id,actor,
      campuslink_private.account_actor_name(actor),authority,new.reason,
      jsonb_build_object('event_id',new.event_id,'status','pending','event_version',new.expected_event_version),
      authority='super_administrator');
  else
    select * into original from campuslink_private.administrative_decisions
      where entity_type='event_cancellation_request' and entity_id=new.request_id and action='requested';
    is_reversal := new.outcome in ('withdrawn','resolved_by_reschedule');
    if new.outcome='withdrawn' or (is_reversal and original.protected) then
      authority := campuslink_private.lock_administrator_authority(actor);
      if authority is null or actor is distinct from new.actor_id
         or (original.protected and authority<>'super_administrator') then
        raise exception using errcode='42501',message='This cancellation decision requires Super Administrator authority.';
      end if;
    else
      authority := campuslink_private.administrator_authority(actor);
    end if;
    insert into campuslink_private.administrative_decisions
      (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,
       before_values,after_values,reverses_id)
    values ('events',new.outcome,'event_cancellation_request',new.request_id,
      new.actor_id,new.actor_name_snapshot,
      case when new.actor_is_system then 'system' else coalesce(authority,'non_administrative') end,
      new.reason,jsonb_build_object('status','pending'),
      jsonb_build_object('event_id',new.event_id,'status',new.outcome,'event_version',new.event_version),
      case when is_reversal then original.id end);
  end if;
  return new;
end;
$$;
revoke all on function campuslink_private.cancellation_request_decision() from public,anon,authenticated,service_role;
create trigger cancellation_request_decision after insert on public.club_event_cancellation_requests
  for each row execute function campuslink_private.cancellation_request_decision();
create trigger cancellation_request_outcome_decision after insert on public.club_event_cancellation_request_outcomes
  for each row execute function campuslink_private.cancellation_request_decision();

create or replace function public.get_club_event_cancellation_requests(
 p_event_id uuid DEFAULT NULL,p_club_id uuid DEFAULT NULL,p_pending_only boolean DEFAULT false,p_limit integer DEFAULT 20,p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid; at_time timestamptz:=statement_timestamp(); administrator boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) THEN RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.'; END IF;
 administrator:=campuslink_private.is_platform_administrator();
 IF p_event_id IS NOT NULL THEN
  SELECT club_id INTO club FROM public.club_events WHERE id=p_event_id;
  IF NOT FOUND OR (p_club_id IS NOT NULL AND p_club_id<>club) THEN RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.'; END IF;
 ELSE club:=p_club_id; END IF;
 IF club IS NULL OR (NOT administrator AND NOT EXISTS(SELECT 1 FROM public.clubs WHERE id=club AND leader_id=auth.uid())) THEN RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.'; END IF;
 PERFORM campuslink_private.moderation_page(p_limit,p_offset);
 IF p_pending_only IS NULL THEN RAISE EXCEPTION USING errcode='22023',message='Invalid notice filter.'; END IF;
 RETURN QUERY WITH scoped AS MATERIALIZED (
  SELECT r.*,e.club_id,e.version current_event_version,o.outcome,coalesce(o.effective_at,CASE WHEN campuslink_private.cancellation_request_state(r.id,at_time) IN ('fulfilled_by_cancellation','closed_after_completion') THEN greatest(r.requested_at,campuslink_private.cancellation_request_terminal_at(e,at_time)) END) effective_at,o.reason resolution_reason,o.actor_name_snapshot resolution_actor,
   o.revision_id resolution_revision_id,rev.revision_number resolution_revision_number,
   campuslink_private.cancellation_request_state(r.id,at_time) state
  FROM public.club_event_cancellation_requests r JOIN public.club_events e ON e.id=r.event_id
  LEFT JOIN public.club_event_cancellation_request_outcomes o ON o.request_id=r.id
  LEFT JOIN public.club_event_revisions rev ON rev.id=o.revision_id
  WHERE e.club_id=club AND (p_event_id IS NULL OR e.id=p_event_id)
 ) SELECT jsonb_build_object('request_id',id,'event_id',event_id,'club_id',club_id,'event_title',event_title_snapshot,
  'administrator_name',coalesce(administrator_name_snapshot,'Name unavailable'),'reason',reason,'requested_at',requested_at,'status',state,
  'can_withdraw',administrator AND state='pending' AND (campuslink_private.administrator_authority(auth.uid())='super_administrator' OR NOT EXISTS (select from campuslink_private.administrative_decisions d where d.entity_type='event_cancellation_request' and d.entity_id=scoped.id and d.protected)),
  'current_event_version',current_event_version,'resolution_at',effective_at,'resolution_reason',resolution_reason,
  'resolution_actor',resolution_actor,'resolution_revision_id',resolution_revision_id,'resolution_revision_number',resolution_revision_number)
 FROM scoped WHERE NOT p_pending_only OR state='pending'
 ORDER BY (state='pending') DESC,requested_at DESC,id DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

create or replace function public.withdraw_club_event_cancellation_request(p_request_id uuid,p_expected_event_version bigint,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.club_event_cancellation_requests; e public.club_events; c uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access required.'; END IF;
 SELECT * INTO r FROM public.club_event_cancellation_requests WHERE id=p_request_id;
 IF r.id IS NULL THEN RAISE EXCEPTION USING errcode='42501',message='Cancellation request unavailable.'; END IF;
 SELECT club_id INTO c FROM public.club_events WHERE id=r.event_id;
 PERFORM 1 FROM public.clubs WHERE id=c FOR UPDATE;
 SELECT * INTO STRICT e FROM public.club_events WHERE id=r.event_id FOR UPDATE;
 PERFORM 1 FROM public.club_event_cancellation_requests WHERE id=r.id FOR UPDATE;
 IF campuslink_private.lock_administrator_authority(auth.uid()) is null THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access revoked.'; END IF;
 IF p_expected_event_version IS DISTINCT FROM e.version OR campuslink_private.cancellation_request_state(r.id,clock_timestamp())<>'pending' THEN RAISE EXCEPTION USING errcode='PT409',message='Request or Event changed. Refresh before withdrawal.'; END IF;
 IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION USING errcode='22023',message='Withdrawal reason required.'; END IF;
 IF NOT campuslink_private.close_cancellation_request(r.id,'withdrawn',p_reason,clock_timestamp(),NULL,e.version,false) THEN RAISE EXCEPTION USING errcode='PT409',message='Request is no longer pending.'; END IF;
 RETURN jsonb_build_object('request_id',r.id,'event_id',e.id,'status','withdrawn');
END;
$$;

create or replace function public.campuslink_admin_audit(p_search text default '',p_category text default null,
  p_from timestamptz default null,p_to timestamptz default null,p_offset integer default 0,p_announcement uuid default null)
returns table(key text,category text,action text,entity text,actor text,recorded_at timestamptz,outcome text,destination text)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator'
     and (p_announcement is null or not campuslink_private.is_platform_administrator()) then
    raise exception using errcode='42501',message='Audit log access denied.';
  end if;
  if char_length(term)>120 or p_from>=p_to then
    raise exception using errcode='22023',message='Invalid audit filters.';
  end if;
  return query with records as (
    select 'application:'||a.id as key,'Clubs'::text as category,'Club application reviewed'::text as action,
      a.name as entity,a.reviewed_by as actor_id,null::text as snapshot,a.reviewed_at as at_time,
      initcap(a.status) as outcome,'/clubs/admin/clubs?tab=application-history'::text as destination
    from public.club_applications a where a.reviewed_at is not null and p_announcement is null
    union all
    select 'status:'||r.id,'Clubs','Club status changed',c.name,r.administrator_id,null,r.changed_at,initcap(r.new_status),'/clubs/admin/clubs?tab=manage-clubs&club='||c.id
    from public.club_status_history r join public.clubs c on c.id=r.club_id where p_announcement is null
    union all
    select 'leadership:'||r.id,'Leadership','Club leadership changed',c.name,r.administrator_id,null,r.changed_at,'Leader replaced','/clubs/admin/clubs?tab=manage-clubs&club='||c.id
    from public.club_leadership_history r join public.clubs c on c.id=r.club_id where p_announcement is null
    union all
    select 'nomination:'||r.id,'Leadership','Leadership nomination',i.club_name,r.actor_id,r.actor_name,r.recorded_at,
      case r.event_type when 'vacancy_opened' then 'Vacancy opened' else initcap(r.event_type) end,'/clubs/admin/clubs?tab=manage-clubs&club='||i.club_id
    from public.club_leadership_invitation_audit r join public.club_leadership_invitations i on i.id=r.invitation_id where p_announcement is null
    union all
    select 'event:'||r.id,'Events',case r.action
      when 'reviewed' then 'Event reviewed' when 'published' then 'Event published' when 'revision_activated' then 'Event revision published'
      when 'frozen' then 'Event frozen' when 'resumed' then 'Event resumed' when 'cancelled' then 'Event cancelled'
      when 'completed' then 'Event completed' end,
      p.title,r.actor_id,r.actor_name_snapshot,r.recorded_at,
      case when r.action='reviewed' then
        case r.after_data->>'decision' when 'approved' then 'Approved' when 'rejected' then 'Rejected'
          when 'changes_requested' then 'Changes requested' else 'Decision recorded' end
      when r.action='revision_activated' then 'Revision activated' else initcap(r.action) end,
      '/clubs/admin/events/plans/'||p.id
    from public.club_event_audit r join public.club_event_plans p on p.id=r.plan_id
    where r.action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed') and p_announcement is null
    union all
    select 'event-start:'||r.id,'Events','Event started',p.title,r.actor_id,null,r.recorded_at,'Started',
      '/clubs/admin/events/plans/'||p.id
    from campuslink_private.event_execution_audit r join public.club_events e on e.id=r.event_id
    join public.club_event_plans p on p.id=e.plan_id where r.action='started' and p_announcement is null
    union all
    select 'venue:'||r.id,'Venues','Venue settings changed',v.name,r.actor_id,r.actor_name_snapshot,r.recorded_at,'Updated','/clubs/admin/event-venues/'||v.id
    from public.club_event_venue_audit r join public.club_event_venues v on v.id=r.venue_id where p_announcement is null
    union all
    select 'buffer:'||r.id,'Venues','Venue buffers changed',v.name,r.administrator_id,r.administrator_name,r.recorded_at,'Updated','/clubs/admin/event-venues'
    from public.club_event_venue_buffer_audit r join public.club_event_venues v on v.id=r.venue_id where p_announcement is null
    union all
    select 'post:'||r.id,'Moderation','Club announcement moderated',p.title,r.administrator_id,r.administrator_name_snapshot,r.recorded_at,initcap(r.action),
      '/clubs/admin/announcements/'||p.id
    from public.club_post_moderation_history r join public.club_posts p on p.id=r.post_id where p_announcement is null
    union all
    select 'forum:'||r.question_id,'Forums','Academic question archived',q.title,r.moderator_id,r.moderator_name,r.archived_at,'Archived',
      '/clubs/admin/academic-forums/question/'||q.id
    from campuslink_private.academic_archives r join campuslink_private.academic_questions q on q.id=r.question_id where p_announcement is null
    union all
    select 'announcement:'||r.announcement_id||':'||r.version,'Announcements','University announcement updated',a.title,r.actor,null,r.recorded_at,
      case r.action when 'draft' then 'Draft saved' when 'publish' then 'Published' when 'edit' then 'Edited' when 'archive' then 'Archived' end,
      '/clubs/admin/university-announcements/'||a.id
    from campuslink_private.university_announcement_audit r join campuslink_private.university_announcements a on a.id=r.announcement_id
    where p_announcement is null or a.id=p_announcement
  )
  select r.key,r.category,r.action,r.entity,
    coalesce(nullif(btrim(r.snapshot),''),campuslink_private.account_actor_name(r.actor_id),case when r.actor_id is null then 'System' else 'Account unavailable' end),
    r.at_time,r.outcome,r.destination
  from records r
  where (p_category is null or r.category=p_category) and (p_from is null or r.at_time>=p_from) and (p_to is null or r.at_time<p_to)
    and strpos(lower(concat_ws(' ',r.entity,r.action,r.outcome,r.snapshot,campuslink_private.account_actor_name(r.actor_id))),term)>0
  order by r.at_time desc,r.key limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;

-- The comprehensive feed and entity timeline use the same Super-only boundary.
-- Timeline callers pass the entity pair and omit filters from the feed.
create function public.campuslink_administrative_decisions(
  p_actor uuid default null,p_authority text default null,p_module text default null,
  p_action text default null,p_entity_type text default null,p_entity_id uuid default null,
  p_from timestamptz default null,p_to timestamptz default null,p_protected boolean default null,
  p_reversed boolean default null,p_search text default '',p_offset integer default 0,p_focus uuid default null,
  p_history boolean default false
)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare term text := lower(btrim(coalesce(p_search,'')));
  first_offset integer := 0;
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator' then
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
      from campuslink_private.administrative_decisions
      where entity_type=p_entity_type and entity_id=p_entity_id
    ) ranked where id=p_focus;
  end if;
  return query
    select jsonb_build_object('id',d.id,'module',d.module,'action',d.action,'entity_type',d.entity_type,
      'entity_id',d.entity_id,'actor_id',d.actor_id,'actor_name',d.actor_name,'actor_authority',d.actor_authority,
      'recorded_at',d.recorded_at,'reason',d.reason,'before',d.before_values,'after',d.after_values,
      'protected',d.protected,'legacy',d.legacy_record,'investigation_id',d.investigation_id,'reverses_id',d.reverses_id,
      'reversal_id',reversal.id,'page_offset',p_offset+coalesce(first_offset,0))
    from campuslink_private.administrative_decisions d
    left join campuslink_private.administrative_decisions reversal on reversal.reverses_id=d.id
    where (d.administrative_event or p_history) and (p_actor is null or d.actor_id=p_actor) and (p_authority is null or d.actor_authority=p_authority)
      and (p_module is null or d.module=p_module) and (p_action is null or d.action=p_action)
      and (p_entity_type is null or d.entity_type=p_entity_type) and (p_entity_id is null or d.entity_id=p_entity_id)
      and (p_from is null or d.recorded_at>=p_from) and (p_to is null or d.recorded_at<p_to)
      and (p_protected is null or (not d.legacy_record and d.protected=p_protected))
      and (p_reversed is null or (reversal.id is not null)=p_reversed)
      and (term='' or strpos(lower(concat_ws(' ',d.action,d.actor_name,d.reason,d.entity_id)),term)>0)
    order by d.recorded_at desc,d.id desc limit 31 offset (p_offset+coalesce(first_offset,0));
end;
$$;
revoke all on function public.campuslink_administrative_decisions(uuid,text,text,text,text,uuid,timestamptz,timestamptz,boolean,boolean,text,integer,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.campuslink_administrative_decisions(uuid,text,text,text,text,uuid,timestamptz,timestamptz,boolean,boolean,text,integer,uuid,boolean)
  to authenticated;

commit;
