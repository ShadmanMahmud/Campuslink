-- REVIEW ONLY: proposed venue text is distinct from approved inventory identity.
begin;
set local lock_timeout='5s';
alter table public.club_event_arrangement_drafts add column requested_venue text check(requested_venue is null or (char_length(btrim(requested_venue)) between 1 and 300 and requested_venue ~ '[^[:space:]]'));
alter table public.club_event_revisions add column requested_venue text check(requested_venue is null or (char_length(btrim(requested_venue)) between 1 and 300 and requested_venue ~ '[^[:space:]]'));
-- These are the exact unnamed CHECK names produced by applied Phases 1/3.
-- Explicit names fail closed on unexpected schema drift instead of discovering
-- and dropping constraints by matching rendered SQL text. All other checks stay.
alter table public.club_event_arrangement_drafts drop constraint club_event_arrangement_drafts_check4;
alter table public.club_event_revisions drop constraint club_event_revisions_check5;
alter table public.club_event_arrangement_drafts add constraint club_event_arrangement_drafts_location_shape
 check ((campus_kind='on_campus' and (venue_id is not null or requested_venue is not null) and external_location is null)
   or (campus_kind='off_campus' and venue_id is null and requested_venue is null and external_location is not null
     and char_length(btrim(external_location)) between 1 and 1000));
alter table public.club_event_revisions add constraint club_event_revisions_location_shape
 check ((campus_kind='on_campus' and (venue_id is not null or requested_venue is not null) and external_location is null)
   or (campus_kind='off_campus' and venue_id is null and requested_venue is null and external_location is not null
     and char_length(btrim(external_location)) between 1 and 1000));

-- Initial planning only. The original registered-venue validator is unchanged,
-- so published-event rescheduling retains its established strict venue rules.
create function campuslink_private.validate_requested_event_arrangements(
 p_title text,p_description text,p_audience text,p_campus_kind text,
 p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_location text,
 p_attendance integer,p_capacity integer,p_mode text,p_fee numeric,p_requested_venue text
) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform campuslink_private.validate_event_concept(p_title,p_description,p_audience,p_campus_kind,p_mode,p_fee);
 if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
   or p_starts_at<=clock_timestamp() or p_ends_at<=p_starts_at
   or p_attendance is null or p_capacity is null or p_attendance<1 or p_capacity<p_attendance then
   raise exception using errcode='22023',message='Provide a future valid schedule and participant capacity.';
 end if;
 if p_requested_venue is not null and (char_length(btrim(p_requested_venue)) not between 1 and 300 or p_requested_venue !~ '[^[:space:]]') then
   raise exception using errcode='22023',message='Requested university venue must contain 1–300 characters.';
 end if;
 if (p_campus_kind='on_campus' and (p_location is not null or (p_venue_id is null and p_requested_venue is null)))
   or (p_campus_kind='off_campus' and (p_requested_venue is not null or p_venue_id is not null or p_location is null
     or char_length(btrim(p_location)) not between 1 and 1000 or p_location !~ '[^[:space:]]')) then
   raise exception using errcode='22023',message='Provide a consistent requested or registered university venue, or an off-campus location.';
 end if;
end $$;
revoke all on function campuslink_private.validate_requested_event_arrangements(text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text)
 from public,anon,authenticated,service_role;
create function public.save_club_event_arrangements_request(
  p_plan_id uuid,p_expected_version bigint,p_title text,p_description text,p_audience text,
  p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,
  p_external_location text,p_expected_attendance integer,p_capacity integer,
  p_registration_mode text,p_fee_myr numeric,p_requested_venue text
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare p public.club_event_plans%rowtype; d public.club_event_arrangement_drafts%rowtype; at_time timestamptz;
begin
  p := campuslink_private.lock_initial_event_plan(p_plan_id,false);
  if p_expected_version is distinct from p.version then
    raise exception using errcode='PT409',message='This plan changed. Reload before saving.';
  end if;
  perform campuslink_private.validate_requested_event_arrangements(p_title,p_description,p_audience,p_campus_kind,
    p_starts_at,p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,p_requested_venue);
  if p_campus_kind='on_campus' and p_venue_id is not null and not exists(select 1 from public.club_event_venues v where v.id=p_venue_id and v.enabled) then
    raise exception using errcode='22023',message='Choose an enabled university venue.';
  end if;
  select * into d from public.club_event_arrangement_drafts where plan_id=p_plan_id for update;
  at_time := greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  insert into public.club_event_arrangement_drafts(plan_id,title,description,audience,campus_kind,venue_id,
    external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,updated_at,requested_venue)
  values(p_plan_id,btrim(p_title),p_description,p_audience,p_campus_kind,p_venue_id,p_external_location,
    p_starts_at,p_ends_at,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,at_time,case when p_campus_kind='on_campus' then nullif(btrim(p_requested_venue),'') end)
  on conflict(plan_id) do update set title=excluded.title,description=excluded.description,audience=excluded.audience,
    campus_kind=excluded.campus_kind,venue_id=excluded.venue_id,external_location=excluded.external_location,
    starts_at=excluded.starts_at,ends_at=excluded.ends_at,expected_attendance=excluded.expected_attendance,
    capacity=excluded.capacity,registration_mode=excluded.registration_mode,fee_myr=excluded.fee_myr,
    submitted_revision_id=null,submitted_plan_version=null,updated_at=excluded.updated_at,requested_venue=excluded.requested_venue;
  update public.club_event_plans set version=version+1,updated_at=at_time where id=p_plan_id;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,before_data,after_data,recorded_at)
    select p_plan_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      'arrangements_saved',to_jsonb(d),to_jsonb(current_d),at_time
    from public.club_event_arrangement_drafts current_d where current_d.plan_id=p_plan_id;
  return p.version+1;
end;
$$;
-- Existing clients still save registered venues/off-campus locations through
-- the same signature. Delegate with NULL request text so mode switches clear an
-- earlier typed request, rather than failing the new location-shape constraint.
create or replace function public.save_club_event_arrangements(
 p_plan_id uuid,p_expected_version bigint,p_title text,p_description text,p_audience text,
 p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,
 p_external_location text,p_expected_attendance integer,p_capacity integer,p_registration_mode text,p_fee_myr numeric
) returns bigint language plpgsql security definer set search_path='' as $$
begin
 return public.save_club_event_arrangements_request(p_plan_id,p_expected_version,p_title,p_description,p_audience,p_campus_kind,
   p_starts_at,p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,null);
end $$;
create or replace function campuslink_private.snapshot_event_arrangements(
  p public.club_event_plans,d public.club_event_arrangement_drafts
)
returns public.club_event_revisions language plpgsql security invoker set search_path = '' as $$
declare r public.club_event_revisions%rowtype; previous_id uuid; sequence_number integer; leader_revision uuid;
begin
  if not campuslink_private.is_verified_student() or not exists(
    select 1 from public.clubs where id=p.club_id and status='active' and leader_id=auth.uid()) then
    raise exception using errcode='42501',message='Current verified Leader authorization required.';
  end if;
  perform campuslink_private.validate_requested_event_arrangements(d.title,d.description,d.audience,d.campus_kind,
    d.starts_at,d.ends_at,d.venue_id,d.external_location,d.expected_attendance,d.capacity,d.registration_mode,d.fee_myr,d.requested_venue);
  select id,revision_number into previous_id,sequence_number from public.club_event_revisions
    where plan_id=p.id order by revision_number desc limit 1;
  select leadership_revision into leader_revision from public.clubs where id=p.club_id;
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,
    campus_kind,venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,
    submitted_by,leader_id_snapshot,leadership_revision,requested_venue)
  values(p.id,coalesce(sequence_number,0)+1,previous_id,d.title,d.description,d.audience,d.campus_kind,d.venue_id,
    d.external_location,d.starts_at,d.ends_at,d.expected_attendance,d.capacity,d.registration_mode,d.fee_myr,
    auth.uid(),auth.uid(),leader_revision,d.requested_venue) returning * into r;
  return r;
end;
$$;
create or replace function public.submit_club_event_arrangements(p_plan_id uuid,p_expected_version bigint)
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
  if d.venue_id is not null and not exists(select 1 from public.club_event_venues where id=d.venue_id and enabled) then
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
create or replace function public.get_club_event_review_queue(p_limit integer default 20,p_offset integer default 0)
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
    'requested_venue',r.requested_venue,'venue_id',r.venue_id,'venue_name',coalesce(v.name,r.requested_venue,'Venue resolution required'),'venue_capacity',v.capacity,
    'starts_at',r.starts_at,'ends_at',r.ends_at,'expected_attendance',r.expected_attendance,'capacity',r.capacity,
    'can_review',c.status='active' and c.leader_id is not null and campuslink_private.is_verified_student(c.leader_id)
      and c.leader_id=r.leader_id_snapshot
      and c.leadership_revision=r.leadership_revision and d.submitted_plan_version=p.version)
  from public.club_event_arrangement_drafts d join public.club_event_plans p on p.id=d.plan_id
    join public.club_event_revisions r on r.id=d.submitted_revision_id join public.clubs c on c.id=p.club_id
    left join public.club_event_venues v on v.id=r.venue_id
  where p.status='arrangements' and r.campus_kind='on_campus'
    and not exists(select 1 from public.club_event_reviews v where v.revision_id=r.id)
  order by r.submitted_at,r.id limit p_limit offset p_offset;
end;
$$;
-- Resolution creates a NEW immutable revision; the submitted request is never edited.
create function public.review_club_event_venue_request(
 p_revision_id uuid,p_expected_version bigint,p_resolved_venue_id uuid,p_decision text,p_reason text,
 p_availability_reference text default null,p_availability_confirmed boolean default false,
 p_alternative_venue_id uuid default null,p_alternative_starts_at timestamptz default null,p_alternative_ends_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.club_event_plans; r public.club_event_revisions; resolved public.club_event_revisions; d public.club_event_arrangement_drafts; result uuid; next_revision integer; approved public.club_event_reviews;
begin
 if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator review required.'; end if;
 select * into r from public.club_event_revisions where id=p_revision_id;
 if not found then raise exception using errcode='42501',message='Submission unavailable.'; end if;
 p:=campuslink_private.lock_initial_event_plan(r.plan_id,true);
 select * into d from public.club_event_arrangement_drafts where plan_id=p.id for update;
 if not found or r.campus_kind<>'on_campus' or p.version is distinct from p_expected_version or d.submitted_revision_id is distinct from r.id or d.submitted_plan_version is distinct from p.version
   or exists(select 1 from public.club_event_reviews where revision_id=r.id)
   or not exists(select 1 from public.clubs c where c.id=p.club_id and c.leader_id=r.leader_id_snapshot and c.leadership_revision=r.leadership_revision) then
   raise exception using errcode='PT409',message='Submission changed; request resubmission.';
 end if;
 if p_decision is null or p_decision not in ('approved','rejected','changes_requested') then
   raise exception using errcode='22023',message='Choose a valid review decision.';
 end if;
 if p_decision='approved' and r.venue_id is not null and p_resolved_venue_id is not null and p_resolved_venue_id<>r.venue_id then
   raise exception using errcode='22023',message='An existing registered venue cannot be substituted during review. Request a new submission.';
 end if;
 -- Rejection/change requests keep the original review-ID return semantics.
 -- A non-NULL result alone does not mean that publication occurred.
 if p_decision<>'approved' or r.venue_id is not null then
   return public.review_club_event_arrangements(r.id,p.version,p_decision,p_reason,p_availability_reference,p_availability_confirmed,p_alternative_venue_id,p_alternative_starts_at,p_alternative_ends_at);
 end if;
 if p_resolved_venue_id is null or not exists(select 1 from public.club_event_venues where id=p_resolved_venue_id and enabled) then
   raise exception using errcode='PT422',message='Resolve the request to a registered venue.';
 end if;
 -- All supported revision writers serialize on the club/plan locks. Allocate
 -- from the whole immutable history, not merely the selected revision number.
 select coalesce(max(revision_number),0)+1 into next_revision from public.club_event_revisions where plan_id=p.id;
 insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision,requested_venue)
 values(r.plan_id,next_revision,r.id,r.title,r.description,r.audience,r.campus_kind,p_resolved_venue_id,null,r.starts_at,r.ends_at,r.expected_attendance,r.capacity,r.registration_mode,r.fee_myr,r.submitted_by,r.leader_id_snapshot,r.leadership_revision,r.requested_venue) returning * into resolved;
 update public.club_event_arrangement_drafts set submitted_revision_id=resolved.id,venue_id=p_resolved_venue_id where plan_id=p.id;
 result:=public.review_club_event_arrangements(resolved.id,p.version,p_decision,p_reason,p_availability_reference,p_availability_confirmed,p_alternative_venue_id,p_alternative_starts_at,p_alternative_ends_at);
 -- One decision per revision: copy the actual normalized approval metadata.
 -- There are two distinct immutable revisions, hence two linked approval rows.
 select * into strict approved from public.club_event_reviews where revision_id=resolved.id and decision='approved';
 insert into public.club_event_reviews(revision_id,decision,reviewer_id,reviewer_name_snapshot,reason,availability_checked_at,availability_reference,reviewed_at)
 values(r.id,approved.decision,approved.reviewer_id,approved.reviewer_name_snapshot,approved.reason,approved.availability_checked_at,approved.availability_reference,approved.reviewed_at);
 insert into public.club_event_audit(plan_id,event_id,actor_id,actor_name_snapshot,action,reason,after_data)
 values(p.id,result,auth.uid(),approved.reviewer_name_snapshot,'reviewed',approved.reason,jsonb_build_object('requested_revision_id',r.id,'resolved_revision_id',resolved.id,'resolved_venue_id',p_resolved_venue_id,'requested_venue',r.requested_venue));
 return result;
end $$;
create function public.get_club_event_venue_request_features() returns boolean language sql stable security definer set search_path='' as $$ select campuslink_private.is_verified_student() $$;
revoke all on function public.save_club_event_arrangements_request(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text),public.review_club_event_venue_request(uuid,bigint,uuid,text,text,text,boolean,uuid,timestamptz,timestamptz),public.get_club_event_venue_request_features() from public,anon,authenticated,service_role;
grant execute on function public.save_club_event_arrangements_request(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text),public.review_club_event_venue_request(uuid,bigint,uuid,text,text,text,boolean,uuid,timestamptz,timestamptz),public.get_club_event_venue_request_features() to authenticated;
commit;
