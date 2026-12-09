-- Events Phase 3: INITIAL arrangements, University review and publication only.
-- Apply manually as project owner after Phases 1 and 2. No live SQL by the agent.
begin;
set local lock_timeout = '5s';

alter table public.club_event_plans add column origin text not null default 'officer'
  check (origin in ('officer','leader'));
create trigger club_event_plan_origin_fixed before update of origin on public.club_event_plans
  for each row execute function campuslink_private.club_event_immutable_record();
alter table public.club_event_venues add column version bigint not null default 1 check (version > 0);
alter table public.club_event_venues add column updated_at timestamptz not null default clock_timestamp();
alter table public.club_event_audit drop constraint club_event_audit_action_check;
alter table public.club_event_audit add constraint club_event_audit_action_check check (action in (
  'concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled',
  'submitted','reviewed','published','revision_activated','invitation_issued','invitation_closed',
  'registered','registration_cancelled','participant_removed','frozen','resumed','cancelled','completed',
  'arrangements_saved'
));

-- Mutable Leader draft, separate from the immutable submitted revisions.
-- The plan's version is the single optimistic version for all initial planning.
create table public.club_event_arrangement_drafts (
  plan_id uuid primary key references public.club_event_plans(id),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 10000),
  audience text not null check (audience in ('public','club','officers')),
  campus_kind text not null check (campus_kind in ('on_campus','off_campus')),
  venue_id uuid references public.club_event_venues(id),
  external_location text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  expected_attendance integer not null check (expected_attendance > 0),
  capacity integer not null check (capacity > 0),
  registration_mode text not null check (registration_mode in ('open','invitation_only')),
  fee_myr numeric(10,2) not null check (fee_myr >= 0 and fee_myr <> 'NaN'::numeric),
  submitted_revision_id uuid,
  submitted_plan_version bigint check (submitted_plan_version > 0),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key(submitted_revision_id,plan_id) references public.club_event_revisions(id,plan_id),
  check ((submitted_revision_id is null) = (submitted_plan_version is null)),
  check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at),
  check (expected_attendance <= capacity),
  check (fee_myr=0 or registration_mode='invitation_only'),
  check ((campus_kind='on_campus' and venue_id is not null and external_location is null)
    or (campus_kind='off_campus' and venue_id is null and external_location is not null
      and char_length(btrim(external_location)) between 1 and 1000))
);
create index club_event_drafts_submitted on public.club_event_arrangement_drafts(submitted_revision_id)
  where submitted_revision_id is not null;

create table public.club_event_venue_audit (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.club_event_venues(id),
  actor_id uuid not null,
  actor_name_snapshot text,
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  before_data jsonb,
  after_data jsonb not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create index club_event_venue_audit_history on public.club_event_venue_audit(venue_id,recorded_at,id);
create index club_event_bookings_venue_start on public.club_event_reservations(venue_id,starts_at,id);
create trigger club_event_venue_audit_immutable before update or delete on public.club_event_venue_audit
  for each row execute function campuslink_private.club_event_immutable_record();
alter table public.club_event_arrangement_drafts enable row level security;
alter table public.club_event_venue_audit enable row level security;
revoke all on public.club_event_arrangement_drafts,public.club_event_venue_audit
  from public,anon,authenticated,service_role;

create function campuslink_private.lock_initial_event_plan(p_plan_id uuid,p_admin boolean)
returns public.club_event_plans language plpgsql security invoker set search_path = '' as $$
declare plan public.club_event_plans%rowtype; leader uuid;
begin
  if p_admin is null then raise exception using errcode='22023',message='Choose an authorization mode.'; end if;
  if not campuslink_private.is_verified_student() or
    (p_admin and not campuslink_private.is_platform_administrator()) then
    raise exception using errcode='42501',message='Event arrangements access denied.';
  end if;
  select p.* into plan from public.club_event_plans p where p.id=p_plan_id;
  if not found then raise exception using errcode='42501',message='Event arrangements access denied.'; end if;
  leader := campuslink_private.lock_club_for_membership(plan.club_id,not p_admin,true);
  select p.* into strict plan from public.club_event_plans p where p.id=p_plan_id for update;
  if leader is null or not campuslink_private.is_verified_student(leader) or not campuslink_private.is_verified_student()
    or (p_admin and not campuslink_private.is_platform_administrator())
    or (not p_admin and leader is distinct from auth.uid()) then
    raise exception using errcode='42501',message='A current club Leader and appropriate authorization are required.';
  end if;
  if plan.status <> 'arrangements' then
    raise exception using errcode='PT409',message='This plan is not awaiting initial arrangements. Reload it.';
  end if;
  return plan;
end;
$$;

create function campuslink_private.validate_initial_event_arrangements(
  p_title text,p_description text,p_audience text,p_campus_kind text,
  p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_location text,
  p_attendance integer,p_capacity integer,p_mode text,p_fee numeric
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform campuslink_private.validate_event_concept(p_title,p_description,p_audience,p_campus_kind,p_mode,p_fee);
  if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
    or p_starts_at <= clock_timestamp() or p_ends_at <= p_starts_at
    or p_attendance is null or p_capacity is null or p_attendance < 1 or p_capacity < p_attendance
    or (p_campus_kind='on_campus' and (p_venue_id is null or p_location is not null))
    or (p_campus_kind='off_campus' and (p_venue_id is not null or p_location is null
      or char_length(btrim(p_location)) not between 1 and 1000 or p_location !~ '[^[:space:]]')) then
    raise exception using errcode='22023',message='Provide a future valid schedule, location and participant capacity.';
  end if;
end;
$$;

create function public.create_leader_event_plan(
  p_club_id uuid,p_title text,p_description text,p_audience text,
  p_campus_kind text,p_registration_mode text,p_fee_myr numeric
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; at_time timestamptz; actor_name text;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id,true,true);
  if not campuslink_private.is_verified_student() then
    raise exception using errcode='42501',message='Leader authorization required.';
  end if;
  perform campuslink_private.validate_event_concept(p_title,p_description,p_audience,p_campus_kind,p_registration_mode,p_fee_myr);
  at_time := clock_timestamp();
  select nullif(btrim(full_name),'') into actor_name from public.profiles where id=auth.uid();
  insert into public.club_event_plans(club_id,proposer_id,proposer_name_snapshot,title,description,
    audience,campus_kind,registration_mode,fee_myr,status,origin,concept_decision,concept_decided_by,
    concept_leader_name_snapshot,concept_decided_at,created_at,updated_at)
  values(p_club_id,auth.uid(),actor_name,btrim(p_title),p_description,p_audience,p_campus_kind,
    p_registration_mode,p_fee_myr,'arrangements','leader','accepted',auth.uid(),actor_name,at_time,at_time,at_time)
  returning * into p;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,after_data,recorded_at)
    values(p.id,auth.uid(),actor_name,'concept_created',to_jsonb(p),at_time),
      (p.id,auth.uid(),actor_name,'concept_accepted',to_jsonb(p),at_time);
  return p.id;
end;
$$;

create function public.save_club_event_arrangements(
  p_plan_id uuid,p_expected_version bigint,p_title text,p_description text,p_audience text,
  p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,
  p_external_location text,p_expected_attendance integer,p_capacity integer,
  p_registration_mode text,p_fee_myr numeric
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; d public.club_event_arrangement_drafts%rowtype; at_time timestamptz;
begin
  p := campuslink_private.lock_initial_event_plan(p_plan_id,false);
  if p_expected_version is distinct from p.version then
    raise exception using errcode='PT409',message='This plan changed. Reload before saving.';
  end if;
  perform campuslink_private.validate_initial_event_arrangements(p_title,p_description,p_audience,p_campus_kind,
    p_starts_at,p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr);
  if p_campus_kind='on_campus' and not exists(select 1 from public.club_event_venues v where v.id=p_venue_id and v.enabled) then
    raise exception using errcode='22023',message='Choose an enabled university venue.';
  end if;
  select * into d from public.club_event_arrangement_drafts where plan_id=p_plan_id for update;
  at_time := greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  insert into public.club_event_arrangement_drafts(plan_id,title,description,audience,campus_kind,venue_id,
    external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,updated_at)
  values(p_plan_id,btrim(p_title),p_description,p_audience,p_campus_kind,p_venue_id,p_external_location,
    p_starts_at,p_ends_at,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,at_time)
  on conflict(plan_id) do update set title=excluded.title,description=excluded.description,audience=excluded.audience,
    campus_kind=excluded.campus_kind,venue_id=excluded.venue_id,external_location=excluded.external_location,
    starts_at=excluded.starts_at,ends_at=excluded.ends_at,expected_attendance=excluded.expected_attendance,
    capacity=excluded.capacity,registration_mode=excluded.registration_mode,fee_myr=excluded.fee_myr,
    submitted_revision_id=null,submitted_plan_version=null,updated_at=excluded.updated_at;
  update public.club_event_plans set version=version+1,updated_at=at_time where id=p_plan_id;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,before_data,after_data,recorded_at)
    select p_plan_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      'arrangements_saved',to_jsonb(d),to_jsonb(current_d),at_time
    from public.club_event_arrangement_drafts current_d where current_d.plan_id=p_plan_id;
  return p.version+1;
end;
$$;

-- Called only under the club/plan/draft locks; every snapshot is immutable.
create function campuslink_private.snapshot_event_arrangements(
  p public.club_event_plans,d public.club_event_arrangement_drafts
)
returns public.club_event_revisions language plpgsql security invoker set search_path = '' as $$
declare r public.club_event_revisions%rowtype; previous_id uuid; sequence_number integer; leader_revision uuid;
begin
  if not campuslink_private.is_verified_student() or not exists(
    select 1 from public.clubs where id=p.club_id and status='active' and leader_id=auth.uid()) then
    raise exception using errcode='42501',message='Current verified Leader authorization required.';
  end if;
  perform campuslink_private.validate_initial_event_arrangements(d.title,d.description,d.audience,d.campus_kind,
    d.starts_at,d.ends_at,d.venue_id,d.external_location,d.expected_attendance,d.capacity,d.registration_mode,d.fee_myr);
  select id,revision_number into previous_id,sequence_number from public.club_event_revisions
    where plan_id=p.id order by revision_number desc limit 1;
  select leadership_revision into leader_revision from public.clubs where id=p.club_id;
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,
    campus_kind,venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,
    submitted_by,leader_id_snapshot,leadership_revision)
  values(p.id,coalesce(sequence_number,0)+1,previous_id,d.title,d.description,d.audience,d.campus_kind,d.venue_id,
    d.external_location,d.starts_at,d.ends_at,d.expected_attendance,d.capacity,d.registration_mode,d.fee_myr,
    auth.uid(),auth.uid(),leader_revision) returning * into r;
  return r;
end;
$$;

create function public.submit_club_event_arrangements(p_plan_id uuid,p_expected_version bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; d public.club_event_arrangement_drafts%rowtype;
  r public.club_event_revisions%rowtype; at_time timestamptz;
begin
  p := campuslink_private.lock_initial_event_plan(p_plan_id,false);
  if p_expected_version is distinct from p.version then
    raise exception using errcode='PT409',message='This plan changed. Reload before submitting.';
  end if;
  select * into d from public.club_event_arrangement_drafts where plan_id=p_plan_id for update;
  if not found or d.campus_kind <> 'on_campus' then
    raise exception using errcode='PT422',message='Save on-campus arrangements before requesting university approval.';
  end if;
  if not exists(select 1 from public.club_event_venues where id=d.venue_id and enabled) then
    raise exception using errcode='PT422',message='The requested venue is unavailable for new submissions.';
  end if;
  r := campuslink_private.snapshot_event_arrangements(p,d);
  at_time := greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  update public.club_event_plans set version=version+1,updated_at=at_time where id=p_plan_id;
  update public.club_event_arrangement_drafts set submitted_revision_id=r.id,submitted_plan_version=p.version+1,
    updated_at=at_time where plan_id=p_plan_id;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,after_data,recorded_at)
    values(p_plan_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      'submitted',jsonb_build_object('revision',to_jsonb(r),'version',p.version+1),at_time);
  return r.id;
end;
$$;

create function campuslink_private.publish_initial_club_event(p public.club_event_plans,r public.club_event_revisions)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare event_id uuid; at_time timestamptz;
begin
  at_time := greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  insert into public.club_events(plan_id,club_id,effective_revision_id,published_by,published_at)
    values(p.id,p.club_id,r.id,auth.uid(),at_time) returning id into event_id;
  if r.campus_kind='on_campus' then
    insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
      values(event_id,p.id,r.id,r.venue_id,r.starts_at,r.ends_at,'active');
  end if;
  update public.club_event_plans set status='published',closed_at=at_time,updated_at=at_time,version=version+1 where id=p.id;
  update public.club_event_arrangement_drafts set submitted_revision_id=r.id,submitted_plan_version=p.version+1,
    updated_at=at_time where plan_id=p.id;
  insert into public.club_event_audit(plan_id,event_id,actor_id,actor_name_snapshot,action,after_data,recorded_at)
    values(p.id,event_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      'published',jsonb_build_object('event_id',event_id,'revision_id',r.id,'version',p.version+1),at_time);
  insert into public.club_event_status_history(event_id,status,effective_at,student_notice)
    values(event_id,'active',at_time,'Event published.');
  return event_id;
end;
$$;

create function public.publish_off_campus_club_event(p_plan_id uuid,p_expected_version bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; d public.club_event_arrangement_drafts%rowtype; r public.club_event_revisions%rowtype;
begin
  p := campuslink_private.lock_initial_event_plan(p_plan_id,false);
  if p_expected_version is distinct from p.version then
    raise exception using errcode='PT409',message='This plan changed. Reload before publishing.';
  end if;
  select * into d from public.club_event_arrangement_drafts where plan_id=p_plan_id for update;
  if not found or d.campus_kind <> 'off_campus' then
    raise exception using errcode='PT422',message='On-campus events require university approval.';
  end if;
  r := campuslink_private.snapshot_event_arrangements(p,d);
  return campuslink_private.publish_initial_club_event(p,r);
end;
$$;

create function public.review_club_event_arrangements(
  p_revision_id uuid,p_expected_version bigint,p_decision text,p_reason text,
  p_availability_reference text default null,p_availability_confirmed boolean default false,
  p_alternative_venue_id uuid default null,p_alternative_starts_at timestamptz default null,
  p_alternative_ends_at timestamptz default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; r public.club_event_revisions%rowtype;
  d public.club_event_arrangement_drafts%rowtype; venue public.club_event_venues%rowtype;
  reason text := nullif(btrim(p_reason),''); availability text := nullif(btrim(p_availability_reference),'');
  result_id uuid; at_time timestamptz;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='University event review requires administrator authorization.';
  end if;
  select * into r from public.club_event_revisions where id=p_revision_id;
  if not found then raise exception using errcode='42501',message='Submission access denied.'; end if;
  p := campuslink_private.lock_initial_event_plan(r.plan_id,true);
  select * into d from public.club_event_arrangement_drafts where plan_id=p.id for update;
  if not found or r.campus_kind <> 'on_campus' or p_expected_version is distinct from p.version
    or d.submitted_revision_id is distinct from r.id or d.submitted_plan_version is distinct from p.version
    or exists(select 1 from public.club_event_reviews where revision_id=r.id)
    or not exists(select 1 from public.clubs c where c.id=p.club_id and c.leader_id=r.leader_id_snapshot
      and c.leadership_revision=r.leadership_revision) then
    raise exception using errcode='PT409',message='This submission changed or its leadership endorsement is stale. Request resubmission.';
  end if;
  if p_decision is null or p_decision not in ('approved','rejected','changes_requested')
    or reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]'
    or (p_decision <> 'changes_requested' and (p_alternative_venue_id is not null
      or p_alternative_starts_at is not null or p_alternative_ends_at is not null))
    or ((p_alternative_starts_at is null) <> (p_alternative_ends_at is null))
    or (p_alternative_starts_at is not null and (not isfinite(p_alternative_starts_at)
      or not isfinite(p_alternative_ends_at) or p_alternative_starts_at <= clock_timestamp()
      or p_alternative_ends_at <= p_alternative_starts_at)) then
    raise exception using errcode='22023',message='Provide a valid review decision, reason and optional alternatives.';
  end if;
  if p_alternative_venue_id is not null and not exists(
    select 1 from public.club_event_venues where id=p_alternative_venue_id and enabled) then
    raise exception using errcode='22023',message='Choose an enabled alternative venue.';
  end if;
  if p_decision='approved' then
    select * into strict venue from public.club_event_venues where id=r.venue_id for update;
    if not campuslink_private.is_platform_administrator()
      or not campuslink_private.is_verified_student(r.leader_id_snapshot) then
      raise exception using errcode='42501',message='Administrator authorization required.';
    end if;
    if not venue.enabled or (venue.capacity is not null and r.capacity>venue.capacity)
      or r.starts_at <= clock_timestamp() then
      raise exception using errcode='PT422',message='Check the venue capacity, enabled status and future schedule.';
    end if;
    if p_availability_confirmed is distinct from true or availability is null
      or char_length(availability)>1000 or availability !~ '[^[:space:]]' then
      raise exception using errcode='22023',message='Record manual external availability verification before approval.';
    end if;
  end if;
  at_time := greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,reviewer_name_snapshot,reason,
    alternative_venue_id,alternative_starts_at,alternative_ends_at,availability_checked_at,availability_reference,reviewed_at)
  values(r.id,p_decision,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),reason,
    p_alternative_venue_id,p_alternative_starts_at,p_alternative_ends_at,
    case when p_decision='approved' then at_time end,case when p_decision='approved' then availability end,at_time)
  returning id into result_id;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,reason,after_data,recorded_at)
    values(p.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      'reviewed',reason,jsonb_build_object('revision_id',r.id,'decision',p_decision),at_time);
  if p_decision='approved' then return campuslink_private.publish_initial_club_event(p,r); end if;
  update public.club_event_plans set version=version+1,updated_at=at_time where id=p.id;
  return result_id;
exception when exclusion_violation or unique_violation then
  raise exception using errcode='PT409',message='The venue booking or submission conflicts with another committed operation. Reload and review again.';
end;
$$;

create function public.save_club_event_venue(
  p_venue_id uuid,p_expected_version bigint,p_name text,p_capacity integer,
  p_enabled boolean,p_availability_reference text,p_reason text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old_v public.club_event_venues%rowtype; v public.club_event_venues%rowtype; reason text := nullif(btrim(p_reason),'');
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Venue management requires administrator authorization.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 160 or p_name !~ '[^[:space:]]'
    or (p_capacity is not null and p_capacity<1) or p_enabled is null
    or reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]'
    or char_length(p_availability_reference)>1000 then
    raise exception using errcode='22023',message='Provide valid venue details and a management reason.';
  end if;
  if p_venue_id is null then
    if p_expected_version is not null then raise exception using errcode='PT409',message='A new venue has no prior version.'; end if;
    insert into public.club_event_venues(name,capacity,availability_source,availability_reference,enabled)
      values(btrim(p_name),p_capacity,'manual',p_availability_reference,p_enabled) returning * into v;
  else
    select * into old_v from public.club_event_venues where id=p_venue_id for update;
    if not campuslink_private.is_platform_administrator() then
      raise exception using errcode='42501',message='Administrator authorization required.';
    end if;
    if not found or p_expected_version is distinct from old_v.version then
      raise exception using errcode='PT409',message='This venue changed. Reload before saving.';
    end if;
    if p_capacity is not null and exists(select 1 from public.club_event_reservations b
      join public.club_event_revisions r on r.id=b.revision_id
      where b.venue_id=old_v.id and b.state='active' and r.capacity>p_capacity) then
      raise exception using errcode='PT422',message='Capacity cannot be reduced below an active approved event capacity.';
    end if;
    update public.club_event_venues set name=btrim(p_name),capacity=p_capacity,enabled=p_enabled,
      availability_reference=p_availability_reference,version=version+1,
      updated_at=greatest(clock_timestamp(),old_v.updated_at+interval '1 microsecond')
      where id=p_venue_id returning * into v;
  end if;
  insert into public.club_event_venue_audit(venue_id,actor_id,actor_name_snapshot,reason,before_data,after_data)
    values(v.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),reason,to_jsonb(old_v),to_jsonb(v));
  return v.id;
end;
$$;

create function public.get_club_event_venues(p_include_disabled boolean default false,p_limit integer default 20,p_offset integer default 0)
returns table(venue_id uuid,name text,capacity integer,enabled boolean,version bigint,availability_source text,availability_reference text)
language plpgsql stable security definer set search_path = '' as $$
declare is_admin boolean := campuslink_private.is_platform_administrator();
begin
  if not campuslink_private.is_verified_student() or not (is_admin or exists(
    select 1 from public.clubs where leader_id=auth.uid() and status='active'))
    or (p_include_disabled is true and not is_admin) then
    raise exception using errcode='42501',message='Venue directory access denied.';
  end if;
  if p_include_disabled is null or p_limit is null or p_limit not between 1 and 50
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid venue pagination.';
  end if;
  return query select v.id,v.name,v.capacity,v.enabled,v.version,v.availability_source,
    case when is_admin then v.availability_reference end
  from public.club_event_venues v where v.enabled or p_include_disabled order by v.name,v.id limit p_limit offset p_offset;
end;
$$;

create function public.get_club_event_arrangements(p_plan_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; result jsonb;
begin
  select * into p from public.club_event_plans where id=p_plan_id;
  if not found or not campuslink_private.is_verified_student() or not exists(
    select 1 from public.clubs where id=p.club_id and leader_id=auth.uid() and status='active') then
    raise exception using errcode='42501',message='Leader arrangements access denied.';
  end if;
  select jsonb_build_object('plan',to_jsonb(p)-'proposer_id'-'concept_decided_by','draft',to_jsonb(d),
    'event_id',(select e.id from public.club_events e where e.plan_id=p.id)) into result
    from (select 1) seed left join public.club_event_arrangement_drafts d on d.plan_id=p.id;
  return result;
end;
$$;

create function public.get_club_event_submission(p_revision_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.club_event_revisions%rowtype; p public.club_event_plans%rowtype; is_admin boolean;
begin
  is_admin := campuslink_private.is_platform_administrator();
  select * into r from public.club_event_revisions where id=p_revision_id;
  if not found then raise exception using errcode='42501',message='Submission access denied.'; end if;
  select * into strict p from public.club_event_plans where id=r.plan_id;
  if not campuslink_private.is_verified_student() or not ((is_admin and r.campus_kind='on_campus') or exists(
    select 1 from public.clubs where id=p.club_id and leader_id=auth.uid() and status='active')) then
    raise exception using errcode='42501',message='Submission access denied.';
  end if;
  return jsonb_build_object('revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
    'review',(select to_jsonb(v)-'reviewer_id' from public.club_event_reviews v where v.revision_id=r.id),
    'plan_id',p.id,'plan_version',p.version,'origin',p.origin,'proposer_name',coalesce(p.proposer_name_snapshot,'Name unavailable'),
    'is_current_submission',exists(select 1 from public.club_event_arrangement_drafts d where d.plan_id=p.id
      and d.submitted_revision_id=r.id and d.submitted_plan_version=p.version and p.status='arrangements'));
end;
$$;

create function public.get_club_event_review_queue(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Administrator review access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid review pagination.';
  end if;
  return query select jsonb_build_object('revision_id',r.id,'plan_id',p.id,'plan_version',p.version,
    'club_id',c.id,'club_name',c.name,'title',r.title,'submitted_at',r.submitted_at,
    'venue_id',r.venue_id,'venue_name',v.name,'venue_capacity',v.capacity,
    'starts_at',r.starts_at,'ends_at',r.ends_at,'expected_attendance',r.expected_attendance,'capacity',r.capacity,
    'can_review',c.status='active' and c.leader_id is not null and campuslink_private.is_verified_student(c.leader_id)
      and c.leader_id=r.leader_id_snapshot
      and c.leadership_revision=r.leadership_revision and d.submitted_plan_version=p.version)
  from public.club_event_arrangement_drafts d join public.club_event_plans p on p.id=d.plan_id
    join public.club_event_revisions r on r.id=d.submitted_revision_id join public.clubs c on c.id=p.club_id
    join public.club_event_venues v on v.id=r.venue_id
  where p.status='arrangements' and r.campus_kind='on_campus'
    and not exists(select 1 from public.club_event_reviews v where v.revision_id=r.id)
  order by r.submitted_at,r.id limit p_limit offset p_offset;
end;
$$;

-- CampusLink's own approved bookings, NOT a university room-availability feed.
-- Snapshot event capacities/titles come from the booked approved revision;
-- venue name/capacity are the CURRENT inventory metadata, not a historical cap.
create function public.get_club_event_venue_bookings(
  p_venue_id uuid,p_range_start timestamptz,p_range_end timestamptz,
  p_limit integer default 20,p_offset integer default 0,p_include_history boolean default false
)
returns table(reservation_id uuid,event_id uuid,event_title text,club_id uuid,club_name text,
  venue_id uuid,venue_name text,starts_at timestamptz,ends_at timestamptz,
  expected_attendance integer,participant_capacity integer,venue_capacity integer,
  reservation_state text,event_status text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Approved venue booking access requires administrator authorization.';
  end if;
  if p_venue_id is null or p_range_start is null or p_range_end is null
    or not isfinite(p_range_start) or not isfinite(p_range_end) or p_range_end<=p_range_start
    or p_range_end-p_range_start>interval '366 days' or p_include_history is null
    or p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide a venue, a valid range of at most 366 days and valid pagination.';
  end if;
  return query select b.id,e.id,r.title,c.id,c.name,v.id,v.name,b.starts_at,b.ends_at,
    r.expected_attendance,r.capacity,v.capacity,b.state,e.status
  from public.club_event_reservations b join public.club_events e on e.id=b.event_id
    join public.clubs c on c.id=e.club_id join public.club_event_revisions r on r.id=b.revision_id
    join public.club_event_reviews a on a.revision_id=r.id and a.decision='approved'
    join public.club_event_venues v on v.id=b.venue_id
  where b.venue_id=p_venue_id and r.campus_kind='on_campus'
    and (b.state='active' or p_include_history)
    and b.starts_at<p_range_end and b.ends_at>p_range_start
  order by b.starts_at,b.id limit p_limit offset p_offset;
end;
$$;

create function public.get_club_event_submissions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare is_leader boolean; is_admin boolean := campuslink_private.is_platform_administrator();
begin
  select exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id
    where p.id=p_plan_id and c.leader_id=auth.uid() and c.status='active') into is_leader;
  if not campuslink_private.is_verified_student() or not (is_leader or (is_admin and exists(
    select 1 from public.club_event_revisions where plan_id=p_plan_id and campus_kind='on_campus'))) then
    raise exception using errcode='42501',message='Submission history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid submission history pagination.';
  end if;
  return query select public.get_club_event_submission(r.id) from public.club_event_revisions r
    where r.plan_id=p_plan_id and (is_leader or r.campus_kind='on_campus')
    order by r.revision_number desc,r.id desc limit p_limit offset p_offset;
end;
$$;

revoke all on function campuslink_private.lock_initial_event_plan(uuid,boolean),
  campuslink_private.validate_initial_event_arrangements(text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric),
  campuslink_private.snapshot_event_arrangements(public.club_event_plans,public.club_event_arrangement_drafts),
  campuslink_private.publish_initial_club_event(public.club_event_plans,public.club_event_revisions)
  from public,anon,authenticated,service_role;
revoke all on function public.create_leader_event_plan(uuid,text,text,text,text,text,numeric),
  public.save_club_event_arrangements(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric),
  public.submit_club_event_arrangements(uuid,bigint),public.publish_off_campus_club_event(uuid,bigint),
  public.review_club_event_arrangements(uuid,bigint,text,text,text,boolean,uuid,timestamptz,timestamptz),
  public.save_club_event_venue(uuid,bigint,text,integer,boolean,text,text),
  public.get_club_event_venues(boolean,integer,integer),public.get_club_event_arrangements(uuid),
  public.get_club_event_submission(uuid),public.get_club_event_review_queue(integer,integer),
  public.get_club_event_submissions(uuid,integer,integer),
  public.get_club_event_venue_bookings(uuid,timestamptz,timestamptz,integer,integer,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.create_leader_event_plan(uuid,text,text,text,text,text,numeric),
  public.save_club_event_arrangements(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric),
  public.submit_club_event_arrangements(uuid,bigint),public.publish_off_campus_club_event(uuid,bigint),
  public.review_club_event_arrangements(uuid,bigint,text,text,text,boolean,uuid,timestamptz,timestamptz),
  public.save_club_event_venue(uuid,bigint,text,integer,boolean,text,text),
  public.get_club_event_venues(boolean,integer,integer),public.get_club_event_arrangements(uuid),
  public.get_club_event_submission(uuid),public.get_club_event_review_queue(integer,integer),
  public.get_club_event_submissions(uuid,integer,integer),
  public.get_club_event_venue_bookings(uuid,timestamptz,timestamptz,integer,integer,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
