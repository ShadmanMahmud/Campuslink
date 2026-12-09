-- Standalone Events Phase 2: concepts only. Apply manually as project owner.
-- No table grants, publication, university approval or participant workflows.
begin;
set local lock_timeout = '5s';

create type public.club_event_proposal_result as (
  proposal_id uuid, club_id uuid, proposer_name text, title text, description text,
  audience text, campus_kind text, registration_mode text, fee_myr numeric,
  status text, version bigint, created_at timestamptz, updated_at timestamptz,
  closed_at timestamptz, concept_decision text, deciding_leader_name text,
  decided_at timestamptz, rejection_reason text,
  can_edit boolean, can_cancel boolean, can_review boolean
);

-- Shared private read boundary. Administrator status alone grants no access.
create function campuslink_private.can_read_event_proposal(
  p_club_id uuid, p_proposer_id uuid, p_actor uuid, p_at timestamptz
)
returns boolean language sql stable security invoker set search_path = '' as $$
  select campuslink_private.is_verified_student(p_actor) and exists (
    select 1 from public.clubs c where c.id = p_club_id and c.status = 'active'
      and (c.leader_id = p_actor or (p_proposer_id = p_actor
        and campuslink_private.club_event_role_eligible(c.id, p_actor, p_at)))
  );
$$;

-- All mutations use club -> plan locks, shared with officer/leadership changes.
create function campuslink_private.lock_event_proposal(p_proposal_id uuid)
returns public.club_event_plans language plpgsql security invoker set search_path = '' as $$
declare
  proposal public.club_event_plans%rowtype;
  target_club uuid;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  select p.* into proposal from public.club_event_plans p where p.id = p_proposal_id;
  if not found or not campuslink_private.can_read_event_proposal(
    proposal.club_id, proposal.proposer_id, auth.uid(), clock_timestamp()) then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  target_club := proposal.club_id;
  perform campuslink_private.lock_club_for_membership(target_club, false, true);
  select p.* into strict proposal from public.club_event_plans p
    where p.id = p_proposal_id and p.club_id = target_club for update;
  if not campuslink_private.can_read_event_proposal(
    target_club, proposal.proposer_id, auth.uid(), clock_timestamp()) then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  return proposal;
end;
$$;

create function campuslink_private.validate_event_concept(
  p_title text, p_description text, p_audience text, p_campus_kind text,
  p_registration_mode text, p_fee_myr numeric
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_title !~ '[^[:space:]]'
    or p_description is null or char_length(btrim(p_description)) not between 1 and 10000
    or p_description !~ '[^[:space:]]'
    or p_audience is null or p_audience not in ('public','club','officers')
    or p_campus_kind is null or p_campus_kind not in ('on_campus','off_campus')
    or p_registration_mode is null or p_registration_mode not in ('open','invitation_only')
    or p_fee_myr is null or p_fee_myr = 'NaN'::numeric
    or p_fee_myr < 0 or p_fee_myr > 99999999.99 or p_fee_myr <> round(p_fee_myr, 2)
    or (p_fee_myr > 0 and p_registration_mode <> 'invitation_only') then
    raise exception using errcode = '22023', message = 'Provide valid event concept details; paid admission must be invitation-only.';
  end if;
end;
$$;

create function public.submit_club_event_proposal(
  p_club_id uuid, p_title text, p_description text, p_audience text,
  p_campus_kind text, p_registration_mode text, p_fee_myr numeric
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  leader uuid;
  proposal public.club_event_plans%rowtype;
  action_at timestamptz;
begin
  leader := campuslink_private.lock_club_for_membership(p_club_id, false, true);
  action_at := clock_timestamp();
  if leader is null or actor is not distinct from leader
    or not campuslink_private.club_event_role_eligible(p_club_id, actor, action_at) then
    raise exception using errcode = '42501', message = 'A current officer and a club leader are required to submit a proposal.';
  end if;
  perform campuslink_private.validate_event_concept(p_title,p_description,p_audience,p_campus_kind,p_registration_mode,p_fee_myr);
  insert into public.club_event_plans(club_id,proposer_id,proposer_name_snapshot,
    title,description,audience,campus_kind,registration_mode,fee_myr,created_at,updated_at)
  values(p_club_id,actor,(select nullif(btrim(p.full_name),'') from public.profiles p where p.id=actor),
    btrim(p_title),p_description,p_audience,p_campus_kind,p_registration_mode,p_fee_myr,action_at,action_at)
  returning * into proposal;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,after_data,recorded_at)
    values(proposal.id,actor,proposal.proposer_name_snapshot,'concept_created',to_jsonb(proposal),action_at);
  return proposal.id;
end;
$$;

create function public.edit_club_event_proposal(
  p_proposal_id uuid, p_expected_version bigint, p_title text, p_description text,
  p_audience text, p_campus_kind text, p_registration_mode text, p_fee_myr numeric
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  before_plan public.club_event_plans%rowtype;
  proposal public.club_event_plans%rowtype;
  action_at timestamptz;
begin
  before_plan := campuslink_private.lock_event_proposal(p_proposal_id);
  if before_plan.status <> 'pending_concept' or p_expected_version is distinct from before_plan.version then
    raise exception using errcode = 'PT409', message = 'This proposal changed or is no longer pending. Reload it.';
  end if;
  perform campuslink_private.validate_event_concept(p_title,p_description,p_audience,p_campus_kind,p_registration_mode,p_fee_myr);
  action_at := greatest(clock_timestamp(), before_plan.updated_at + interval '1 microsecond');
  update public.club_event_plans set title=btrim(p_title),description=p_description,audience=p_audience,
    campus_kind=p_campus_kind,registration_mode=p_registration_mode,fee_myr=p_fee_myr,
    version=version+1,updated_at=action_at where id=p_proposal_id returning * into proposal;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,before_data,after_data,recorded_at)
    values(proposal.id,auth.uid(),(select nullif(btrim(p.full_name),'') from public.profiles p where p.id=auth.uid()),
      'concept_edited',to_jsonb(before_plan),to_jsonb(proposal),action_at);
  return proposal.version;
end;
$$;

create function public.review_club_event_proposal(
  p_proposal_id uuid, p_expected_version bigint, p_decision text, p_reason text default null
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  before_plan public.club_event_plans%rowtype;
  proposal public.club_event_plans%rowtype;
  actor uuid := auth.uid();
  actor_name text;
  reason text := nullif(btrim(p_reason),'');
  action_at timestamptz;
begin
  before_plan := campuslink_private.lock_event_proposal(p_proposal_id);
  if not exists(select 1 from public.clubs c where c.id=before_plan.club_id and c.leader_id=actor)
    or not campuslink_private.is_verified_student(actor) then
    raise exception using errcode = '42501', message = 'Only the current club leader can review proposals.';
  end if;
  if before_plan.status <> 'pending_concept' or p_expected_version is distinct from before_plan.version then
    raise exception using errcode = 'PT409', message = 'This proposal changed or is no longer pending. Reload it.';
  end if;
  if p_decision is null or p_decision not in ('accept','reject')
    or (reason is not null and (char_length(reason)>2000 or reason !~ '[^[:space:]]'))
    or (p_decision='reject' and reason is null) then
    raise exception using errcode = '22023', message = 'Choose accept or reject; rejection requires a reason of 1–2000 characters.';
  end if;
  action_at := greatest(clock_timestamp(), before_plan.updated_at + interval '1 microsecond');
  select nullif(btrim(p.full_name),'') into actor_name from public.profiles p where p.id=actor;
  update public.club_event_plans set status=case when p_decision='accept' then 'arrangements' else 'rejected' end,
    concept_decision=case when p_decision='accept' then 'accepted' else 'rejected' end,
    concept_decided_by=actor,concept_leader_name_snapshot=actor_name,concept_decided_at=action_at,
    concept_rejection_reason=case when p_decision='reject' then reason end,
    closed_at=case when p_decision='reject' then action_at end,updated_at=action_at,version=version+1
    where id=p_proposal_id returning * into proposal;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,reason,before_data,after_data,recorded_at)
    values(proposal.id,actor,actor_name,case when p_decision='accept' then 'concept_accepted' else 'concept_rejected' end,
      reason,to_jsonb(before_plan),to_jsonb(proposal),action_at);
  return proposal.version;
end;
$$;

create function public.cancel_club_event_proposal(
  p_proposal_id uuid, p_expected_version bigint, p_reason text
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  before_plan public.club_event_plans%rowtype;
  proposal public.club_event_plans%rowtype;
  reason text := nullif(btrim(p_reason),'');
  action_at timestamptz;
begin
  before_plan := campuslink_private.lock_event_proposal(p_proposal_id);
  if before_plan.status <> 'pending_concept' or p_expected_version is distinct from before_plan.version then
    raise exception using errcode = 'PT409', message = 'This proposal changed or is no longer pending. Reload it.';
  end if;
  if reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide a cancellation reason of 1–2000 characters.';
  end if;
  action_at := greatest(clock_timestamp(), before_plan.updated_at + interval '1 microsecond');
  update public.club_event_plans set status='cancelled',closed_at=action_at,updated_at=action_at,version=version+1
    where id=p_proposal_id returning * into proposal;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,reason,before_data,after_data,recorded_at)
    values(proposal.id,auth.uid(),(select nullif(btrim(p.full_name),'') from public.profiles p where p.id=auth.uid()),
      'concept_cancelled',reason,to_jsonb(before_plan),to_jsonb(proposal),action_at);
  return proposal.version;
end;
$$;

create function campuslink_private.read_event_proposals(
  p_club_id uuid, p_proposal_id uuid, p_status text, p_limit integer, p_offset integer
)
returns setof public.club_event_proposal_result
language plpgsql stable security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  is_leader boolean;
begin
  if not campuslink_private.is_verified_student(actor) or not exists(
    select 1 from public.clubs c where c.id=p_club_id and c.status='active'
      and campuslink_private.club_event_role_eligible(c.id,actor,statement_timestamp())
  ) then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000
    or (p_status is not null and p_status not in ('pending_concept','arrangements','rejected','cancelled','published')) then
    raise exception using errcode = '22023', message = 'Provide valid proposal filters and pagination.';
  end if;
  select c.leader_id is not distinct from actor into is_leader from public.clubs c where c.id=p_club_id;
  return query select p.id,p.club_id,coalesce(p.proposer_name_snapshot,'Name unavailable'),p.title,p.description,
    p.audience,p.campus_kind,p.registration_mode,p.fee_myr,p.status,p.version,p.created_at,p.updated_at,p.closed_at,
    p.concept_decision,case when p.concept_decision is not null then coalesce(p.concept_leader_name_snapshot,'Name unavailable') end,
    p.concept_decided_at,p.concept_rejection_reason,p.status='pending_concept',p.status='pending_concept',
    p.status='pending_concept' and is_leader
  from public.club_event_plans p where p.club_id=p_club_id
    and (is_leader or p.proposer_id=actor)
    and (p_proposal_id is null or p.id=p_proposal_id) and (p_status is null or p.status=p_status)
  order by p.created_at desc,p.id desc limit p_limit offset p_offset;
end;
$$;

create function public.get_club_event_proposals(
  p_club_id uuid, p_status text default 'pending_concept', p_limit integer default 20, p_offset integer default 0
)
returns setof public.club_event_proposal_result
language sql stable security definer set search_path = '' as $$
  select * from campuslink_private.read_event_proposals(p_club_id,null,p_status,p_limit,p_offset);
$$;

create function public.get_club_event_proposal(p_proposal_id uuid)
returns setof public.club_event_proposal_result
language plpgsql stable security definer set search_path = '' as $$
declare proposal public.club_event_plans%rowtype;
begin
  select p.* into proposal from public.club_event_plans p where p.id=p_proposal_id;
  if not found or not campuslink_private.can_read_event_proposal(
    proposal.club_id,proposal.proposer_id,auth.uid(),statement_timestamp()) then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  return query select * from campuslink_private.read_event_proposals(proposal.club_id,proposal.id,null,1,0);
end;
$$;

create function public.get_club_event_proposal_history(
  p_proposal_id uuid, p_limit integer default 20, p_offset integer default 0
)
returns table(action text, actor_name text, reason text, recorded_at timestamptz, previous_version bigint, resulting_version bigint)
language plpgsql stable security definer set search_path = '' as $$
declare proposal public.club_event_plans%rowtype;
begin
  select p.* into proposal from public.club_event_plans p where p.id=p_proposal_id;
  if not found or not campuslink_private.can_read_event_proposal(
    proposal.club_id,proposal.proposer_id,auth.uid(),statement_timestamp()) then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode = '22023', message = 'Provide valid history pagination.';
  end if;
  -- Do not expose later university reviews or private moderation audit entries.
  return query select a.action,coalesce(a.actor_name_snapshot,'Name unavailable'),a.reason,a.recorded_at,
    (a.before_data->>'version')::bigint,(a.after_data->>'version')::bigint
  from public.club_event_audit a where a.plan_id=p_proposal_id and a.event_id is null
    and a.action in ('concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled')
  order by a.recorded_at desc,a.id desc limit p_limit offset p_offset;
end;
$$;

revoke all on function campuslink_private.can_read_event_proposal(uuid,uuid,uuid,timestamptz),
  campuslink_private.lock_event_proposal(uuid),
  campuslink_private.validate_event_concept(text,text,text,text,text,numeric),
  campuslink_private.read_event_proposals(uuid,uuid,text,integer,integer)
  from public,anon,authenticated,service_role;
revoke all on function public.submit_club_event_proposal(uuid,text,text,text,text,text,numeric),
  public.edit_club_event_proposal(uuid,bigint,text,text,text,text,text,numeric),
  public.review_club_event_proposal(uuid,bigint,text,text),
  public.cancel_club_event_proposal(uuid,bigint,text),
  public.get_club_event_proposals(uuid,text,integer,integer),
  public.get_club_event_proposal(uuid),
  public.get_club_event_proposal_history(uuid,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.submit_club_event_proposal(uuid,text,text,text,text,text,numeric),
  public.edit_club_event_proposal(uuid,bigint,text,text,text,text,text,numeric),
  public.review_club_event_proposal(uuid,bigint,text,text),
  public.cancel_club_event_proposal(uuid,bigint,text),
  public.get_club_event_proposals(uuid,text,integer,integer),
  public.get_club_event_proposal(uuid),
  public.get_club_event_proposal_history(uuid,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
