-- Preserve existing resource and student-role checks while authorizing independent administrators.

begin;
set local lock_timeout = '5s';

create function campuslink_private.lock_club_for_administration(p_club_id uuid,p_active_only boolean)
returns uuid language plpgsql set search_path='' as $$
declare c public.clubs%rowtype;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Administrator access denied.';
  end if;
  select * into c from public.clubs where id=p_club_id for update;
  if not found or (p_active_only and c.status<>'active')
     or campuslink_private.lock_administrator_authority(auth.uid()) is null then
    raise exception using errcode='42501',message='Administrator access denied.';
  end if;
  return c.leader_id;
end;
$$;

create function campuslink_private.lock_administrator_event(p_event_id uuid)
returns public.club_events language plpgsql security invoker set search_path='' as $$
declare e public.club_events%rowtype;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event access denied.'; end if;
  perform campuslink_private.lock_club_for_administration(e.club_id,false);
  perform 1 from public.club_events where id=p_event_id for update;
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Event access denied.'; end if;
  perform campuslink_private.maintain_event_locked(p_event_id,clock_timestamp());
  select * into strict e from public.club_events where id=p_event_id;
  return e;
end;
$$;

revoke all on function campuslink_private.lock_club_for_administration(uuid,boolean), campuslink_private.lock_administrator_event(uuid) from public, anon, authenticated, service_role;

create or replace function campuslink_private.lock_initial_event_plan(p_plan_id uuid,p_admin boolean)
returns public.club_event_plans language plpgsql security invoker set search_path = '' as $$
declare plan public.club_event_plans%rowtype; leader uuid;
begin
  if p_admin is null then raise exception using errcode='22023',message='Choose an authorization mode.'; end if;
  if (p_admin and not campuslink_private.is_platform_administrator()) or (not p_admin and not campuslink_private.is_verified_student()) then
    raise exception using errcode='42501',message='Event arrangements access denied.';
  end if;
  select p.* into plan from public.club_event_plans p where p.id=p_plan_id;
  if not found then raise exception using errcode='42501',message='Event arrangements access denied.'; end if;
  leader := case when p_admin then campuslink_private.lock_club_for_administration(plan.club_id,true)
    else campuslink_private.lock_club_for_membership(plan.club_id,true,true) end;
  select p.* into strict plan from public.club_event_plans p where p.id=p_plan_id for update;
  if leader is null or not campuslink_private.is_verified_student(leader) or (p_admin and not campuslink_private.is_platform_administrator())
    or (not p_admin and (not campuslink_private.is_verified_student() or leader is distinct from auth.uid())) then
    raise exception using errcode='42501',message='A current club Leader and appropriate authorization are required.';
  end if;
  if plan.status <> 'arrangements' then
    raise exception using errcode='PT409',message='This plan is not awaiting initial arrangements. Reload it.';
  end if;
  return plan;
end;
$$;

create or replace function public.get_club_event_venues(p_include_disabled boolean default false,p_limit integer default 20,p_offset integer default 0)
returns table(venue_id uuid,name text,capacity integer,enabled boolean,version bigint,availability_source text,availability_reference text)
language plpgsql stable security definer set search_path = '' as $$
declare is_admin boolean := campuslink_private.is_platform_administrator();
begin
  if not (is_admin or (campuslink_private.is_verified_student() and exists(
    select 1 from public.clubs where leader_id=auth.uid() and status='active')))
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

create or replace function public.get_club_event_submission(p_revision_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.club_event_revisions%rowtype; p public.club_event_plans%rowtype; is_admin boolean;
begin
  is_admin := campuslink_private.is_platform_administrator();
  select * into r from public.club_event_revisions where id=p_revision_id;
  if not found then raise exception using errcode='42501',message='Submission access denied.'; end if;
  select * into strict p from public.club_event_plans where id=r.plan_id;
  if not ((is_admin and r.campus_kind='on_campus') or (campuslink_private.is_verified_student() and exists(
    select 1 from public.clubs where id=p.club_id and leader_id=auth.uid() and status='active'))) then
    raise exception using errcode='42501',message='Submission access denied.';
  end if;
  return jsonb_build_object('revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
    'review',(select to_jsonb(v)-'reviewer_id' from public.club_event_reviews v where v.revision_id=r.id),
    'plan_id',p.id,'plan_version',p.version,'origin',p.origin,'proposer_name',coalesce(p.proposer_name_snapshot,'Name unavailable'),
    'is_current_submission',exists(select 1 from public.club_event_arrangement_drafts d where d.plan_id=p.id
      and d.submitted_revision_id=r.id and d.submitted_plan_version=p.version and p.status='arrangements'));
end;
$$;

create or replace function public.get_club_event_submissions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare is_leader boolean; is_admin boolean := campuslink_private.is_platform_administrator();
begin
  select campuslink_private.is_verified_student() and exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id
    where p.id=p_plan_id and c.leader_id=auth.uid() and c.status='active') into is_leader;
  if not (is_leader or (is_admin and exists(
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

create or replace function public.get_club_event_review_display(p_revision_ids uuid[])
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare administrator boolean;
begin
 if not (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) then
   raise exception using errcode='42501',message='Verified student access required.';
 end if;
 if p_revision_ids is null or cardinality(p_revision_ids)>50 or coalesce(array_ndims(p_revision_ids),1)<>1 then
   raise exception using errcode='22023',message='Provide at most 50 revisions.';
 end if;
 if array_position(p_revision_ids,null) is not null then
   raise exception using errcode='22023',message='Revision IDs must not be null.';
 end if;
 -- Empty verified requests disclose nothing and have no record authorization.
 if cardinality(p_revision_ids)=0 then return;end if;
 administrator:=campuslink_private.is_platform_administrator();
 -- Administrators see only official submissions, never unpublished private
 -- proposals/drafts, including dual-role administrator/Leader accounts.
 -- Non-administrator current Leaders retain own active-club plan access.
 if exists(select 1 from unnest(p_revision_ids) requested(id) where not exists(
   select 1 from public.club_event_revisions r join public.club_event_plans p on p.id=r.plan_id
   join public.clubs c on c.id=p.club_id where r.id=requested.id and
   ((not administrator and c.leader_id=auth.uid() and c.status='active') or
    (administrator and campuslink_private.official_event_revision(r.id))))) then
   raise exception using errcode='42501',message='Review record unavailable.';
 end if;
 -- Explicit contract allowlists: future columns must never become public just
 -- because they were added to either underlying table.
 return query select jsonb_build_object('revision',jsonb_build_object(
   'id',r.id,'plan_id',r.plan_id,'revision_number',r.revision_number,'base_revision_id',r.base_revision_id,
   'title',r.title,'description',r.description,'audience',r.audience,'campus_kind',r.campus_kind,
   'venue_id',r.venue_id,'requested_venue',r.requested_venue,'external_location',r.external_location,
   'starts_at',r.starts_at,'ends_at',r.ends_at,'expected_attendance',r.expected_attendance,'capacity',r.capacity,
   'registration_mode',r.registration_mode,'fee_myr',r.fee_myr,'submitted_at',r.submitted_at),
   'club_name',c.name,'original_venue_name',coalesce(v.name,r.requested_venue,r.external_location),
   'alternative_venue_name',av.name,
   'review',case when h.id is null then null else jsonb_build_object(
     'revision_id',h.revision_id,'decision',h.decision,'reviewer_name_snapshot',h.reviewer_name_snapshot,
     'reason',h.reason,'alternative_venue_id',h.alternative_venue_id,
     'alternative_starts_at',h.alternative_starts_at,'alternative_ends_at',h.alternative_ends_at,
     'reviewed_at',h.reviewed_at) end,
   'reviewer_name',coalesce(nullif(btrim(h.reviewer_name_snapshot),''),'University Administrator'))
 from public.club_event_revisions r join public.club_event_plans p on p.id=r.plan_id
 join public.clubs c on c.id=p.club_id left join public.club_event_reviews h on h.revision_id=r.id
 left join public.club_event_venues v on v.id=r.venue_id
 left join public.club_event_venues av on av.id=h.alternative_venue_id
 where r.id=any(p_revision_ids) order by r.submitted_at desc,r.id;
end $$;

create or replace function campuslink_private.require_lifecycle_actor(e public.club_events,p_admin boolean,p_version bigint)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_admin is null or (p_admin and campuslink_private.lock_administrator_authority(auth.uid()) is null)
    or (not p_admin and (not campuslink_private.is_verified_student() or not exists(select 1 from public.clubs where id=e.club_id and status='active' and leader_id=auth.uid()))) then
    raise exception using errcode='42501',message='Current Leader or administrator authorization required.';
  end if;
  if e.status<>'published' or p_version is distinct from e.version then
    raise exception using errcode='PT409',message='Event changed or is terminal. Reload it.';
  end if;
end;
$$;

create or replace function campuslink_private.lifecycle_ticket(e public.club_events,p_operation text,p_target uuid,p_deadline timestamptz,p_reason text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare result uuid;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator authorization required.'; end if;
  insert into public.club_event_lifecycle_authorizations(event_id,expected_event_version,operation,administrator_id,
    administrator_name,reason,from_frozen_at,from_deadline,to_deadline,target_revision_id)
  values(e.id,e.version,p_operation,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    p_reason,e.frozen_at,e.freeze_cancellation_at,p_deadline,p_target) returning id into result;
  return result;
end;
$$;

create or replace function public.review_club_event_revision(p_request_id uuid,p_expected_version bigint,p_decision text,p_reason text,
  p_availability_reference text default null,p_availability_confirmed boolean default false,p_authorize_frozen_reschedule boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.club_event_change_requests%rowtype; e public.club_events%rowtype; r public.club_event_revisions%rowtype;
  old_r public.club_event_revisions%rowtype; v public.club_event_venues%rowtype; ticket uuid; schedule_change boolean;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator review required.'; end if;
  select * into q from public.club_event_change_requests where id=p_request_id;
  if not found then raise exception using errcode='42501',message='Change request access denied.'; end if;
  e:=campuslink_private.lock_administrator_event(q.event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  select * into strict r from public.club_event_revisions where id=q.revision_id;
  select * into strict old_r from public.club_event_revisions where id=e.effective_revision_id;
  if not q.requires_administrator or q.expected_event_version<>e.version or q.base_revision_id<>e.effective_revision_id
    or exists(select 1 from public.club_event_reviews where revision_id=r.id)
    or not exists(select 1 from public.clubs c where c.id=e.club_id and c.status='active' and c.leader_id=r.leader_id_snapshot
      and c.leadership_revision=r.leadership_revision and campuslink_private.is_verified_student(c.leader_id)) then
    raise exception using errcode='PT409',message='Change request or Leader endorsement is stale. Request a new submission.';
  end if;
  perform campuslink_private.validate_lifecycle_text(p_reason);
  if p_decision is null or p_decision not in ('approved','rejected','changes_requested') then
    raise exception using errcode='22023',message='Choose an approval decision.';
  end if;
  if p_decision<>'approved' then
    insert into public.club_event_reviews(revision_id,decision,reviewer_id,reviewer_name_snapshot,reason)
      values(r.id,p_decision,auth.uid(),campuslink_private.account_actor_name(auth.uid()),p_reason);
    update public.club_events set version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'reviewed',p_reason,null,jsonb_build_object('request_id',q.id,'decision',p_decision),false);
    return jsonb_build_object('status',p_decision,'version',e.version+1);
  end if;
  IF EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Arrangements cannot change after actual commencement.';
  END IF;
  if old_r.starts_at<=clock_timestamp() or r.starts_at<=clock_timestamp() or r.capacity<campuslink_private.event_occupied(e.id,clock_timestamp()) then
    raise exception using errcode='PT422',message='Check the future schedule and occupied capacity.';
  end if;
  if (exists(select 1 from public.club_event_invitations where event_id=e.id)
    or exists(select 1 from public.club_event_registrations where event_id=e.id))
    and row(r.audience,r.registration_mode,r.fee_myr) is distinct from row(old_r.audience,old_r.registration_mode,old_r.fee_myr) then
    raise exception using errcode='PT422',message='Participation began after submission; audience, fee and admission mode cannot change.';
  end if;
  schedule_change:=row(r.starts_at,r.ends_at,r.campus_kind,r.venue_id) is distinct from row(old_r.starts_at,old_r.ends_at,old_r.campus_kind,old_r.venue_id);
  if e.frozen_at is not null and schedule_change and p_authorize_frozen_reschedule is distinct from true then
    raise exception using errcode='PT422',message='Frozen rescheduling requires separate explicit administrator authorization.';
  end if;
  IF campuslink_private.event_venue_reclaimed(e) AND NOT schedule_change THEN
    RAISE EXCEPTION USING errcode='PT422',message='Replacement approval requires a change to the schedule or location.';
  END IF;
  if r.campus_kind='on_campus' then
    select * into strict v from public.club_event_venues where id=r.venue_id for update;
    if not campuslink_private.is_platform_administrator() or not campuslink_private.is_verified_student(r.leader_id_snapshot) then
      raise exception using errcode='42501',message='Current review authorization required.';
    end if;
    if not v.enabled or (v.capacity is not null and r.capacity>v.capacity) then raise exception using errcode='PT422',message='Venue capacity or enabled status prevents approval.'; end if;
    if p_availability_confirmed is distinct from true then raise exception using errcode='22023',message='Confirm external university availability.'; end if;
    perform campuslink_private.validate_lifecycle_text(p_availability_reference);
    if char_length(p_availability_reference)>1000 then raise exception using errcode='22023',message='Availability reference is too long.'; end if;
  end if;
  if old_r.starts_at<=clock_timestamp() or r.starts_at<=clock_timestamp()
    or campuslink_private.event_cancellation_due(e,clock_timestamp()) is not null
    or r.capacity<campuslink_private.event_occupied(e.id,clock_timestamp()) then
    raise exception using errcode='PT422',message='Event deadline or occupied capacity changed while waiting for approval locks.';
  end if;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,reviewer_name_snapshot,reason,availability_checked_at,availability_reference)
    values(r.id,'approved',auth.uid(),campuslink_private.account_actor_name(auth.uid()),p_reason,
      case when r.campus_kind='on_campus' then clock_timestamp() end,
      case when r.campus_kind='on_campus' then p_availability_reference end);
  ticket:=campuslink_private.lifecycle_ticket(e,'reschedule',r.id,
    case when e.frozen_at is not null then case when campuslink_private.event_reclamation_episode(e) then e.freeze_cancellation_at else r.starts_at end end,p_reason);
  update public.club_event_reservations set state='superseded',closed_at=greatest(clock_timestamp(),created_at) where event_id=e.id and state='active';
  if r.campus_kind='on_campus' then
    insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
      values(e.id,e.plan_id,r.id,r.venue_id,r.starts_at,r.ends_at,'active');
  end if;
  update public.club_events set effective_revision_id=r.id,version=version+1,lifecycle_authorization_id=ticket,
    freeze_cancellation_at=case when e.frozen_at is not null then case when campuslink_private.event_reclamation_episode(e) then e.freeze_cancellation_at else r.starts_at end end where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'revision_activated',p_reason,to_jsonb(old_r),
    jsonb_build_object('revision',to_jsonb(r),'authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'arrangements_changed',CASE WHEN campuslink_private.event_reclamation_episode(e)
      THEN 'Replacement arrangements were approved. The Event remains frozen until the university resumes it.'
      ELSE 'Approved Event arrangements changed. Your registration remains valid.' END,clock_timestamp());
  return jsonb_build_object('status','applied','version',e.version+1);
exception when exclusion_violation or unique_violation then
  raise exception using errcode='PT409',message='Booking or review conflicts with another operation. Reload the Event.';
end;
$$;

create or replace function public.unfreeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event resumed.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; ticket uuid;
begin
  e:=campuslink_private.lock_administrator_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  if e.frozen_at is null then raise exception using errcode='PT409',message='Event is not frozen.'; end if;
  IF campuslink_private.event_reclamation_episode(e)
    AND NOT campuslink_private.event_reclamation_can_resume(e,clock_timestamp()) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Resume before the replacement start and original freeze deadline with approved arrangements and an active club.';
  END IF;
  ticket:=campuslink_private.lifecycle_ticket(e,'unfreeze',e.effective_revision_id,null,p_reason);
  update public.club_events set frozen_at=null,freeze_cancellation_at=null,lifecycle_authorization_id=ticket,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'resumed',p_reason,to_jsonb(e),jsonb_build_object('authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'resumed',p_student_notice,clock_timestamp());
  return jsonb_build_object('event_id',e.id,'status',campuslink_private.event_participation_state(e.id,clock_timestamp()));
end;
$$;

create or replace function public.freeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event temporarily frozen by CampusLink.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; ticket uuid; cutoff timestamptz; frozen_time timestamptz;
begin
  e:=campuslink_private.lock_administrator_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  if e.frozen_at is not null then raise exception using errcode='PT409',message='Event is already frozen.'; end if;
  cutoff:=campuslink_private.event_freeze_cutoff(e);
  ticket:=campuslink_private.lifecycle_ticket(e,'freeze',e.effective_revision_id,cutoff,p_reason);
  select authorized_at into frozen_time from public.club_event_lifecycle_authorizations where id=ticket;
  update public.club_events set frozen_at=frozen_time,freeze_cancellation_at=cutoff,lifecycle_authorization_id=ticket,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'frozen',p_reason,to_jsonb(e),jsonb_build_object('authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'frozen',p_student_notice,frozen_time);
  perform campuslink_private.maintain_event_locked(e.id,clock_timestamp());
  return jsonb_build_object('event_id',e.id,'status',campuslink_private.event_participation_state(e.id,clock_timestamp()));
end;
$$;

create or replace function public.reclaim_club_event_venue(p_event_id uuid,p_expected_version bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; booking public.club_event_reservations; at_time timestamptz;
BEGIN
  e:=campuslink_private.lock_administrator_event(p_event_id);
  PERFORM campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  IF EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Venue reclamation is unavailable after actual commencement.';
  END IF;
  PERFORM campuslink_private.validate_lifecycle_text(p_reason);
  IF campuslink_private.event_participation_state(e.id,clock_timestamp())<>'frozen' THEN
    RAISE EXCEPTION USING errcode='PT422',message='Only a currently frozen Event can have its venue reclaimed.';
  END IF;
  SELECT * INTO booking FROM public.club_event_reservations
    WHERE event_id=e.id AND revision_id=e.effective_revision_id AND state='active';
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='PT409',message='There is no current confirmed booking to reclaim.'; END IF;
  -- Venue settings and booking creation lock the venue before the booking row.
  PERFORM 1 FROM public.club_event_venues WHERE id=booking.venue_id FOR UPDATE;
  SELECT * INTO STRICT booking FROM public.club_event_reservations WHERE id=booking.id FOR UPDATE;
  PERFORM campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  at_time:=clock_timestamp();
  IF booking.state<>'active' OR campuslink_private.event_participation_state(e.id,at_time)<>'frozen' THEN
    RAISE EXCEPTION USING errcode='PT409',message='The booking or freeze deadline changed. Reload the Event.';
  END IF;
  INSERT INTO public.club_event_venue_reclamations(reservation_id,event_id,revision_id,frozen_at,freeze_deadline,event_version,reclaimed_by,venue_name_snapshot,reason,reclaimed_at)
    VALUES(booking.id,e.id,e.effective_revision_id,e.frozen_at,e.freeze_cancellation_at,e.version,auth.uid(),(SELECT name FROM public.club_event_venues WHERE id=booking.venue_id),btrim(p_reason),at_time);
  UPDATE public.club_event_reservations SET state='released',closed_at=greatest(at_time,created_at) WHERE id=booking.id;
  DELETE FROM public.club_event_venue_buffer_holds WHERE reservation_id=booking.id;
  UPDATE public.club_events SET version=version+1 WHERE id=e.id;
  PERFORM campuslink_private.lifecycle_audit(e,'venue_reclaimed',btrim(p_reason),NULL,
    jsonb_build_object('reservation_id',booking.id,'revision_id',e.effective_revision_id,'freeze_deadline',e.freeze_cancellation_at),false);
  PERFORM campuslink_private.lifecycle_notice(e.id,'venue_reclaimed','The university reclaimed this venue. The Event is frozen while replacement arrangements are considered.',at_time);
  RETURN jsonb_build_object('event_id',e.id,'status','frozen');
END;
$$;

create or replace function public.get_club_event_lifecycle(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; c public.clubs%rowtype; privileged boolean;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found or not (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) then raise exception using errcode='42501',message='Lifecycle access denied.'; end if;
  select * into strict c from public.clubs where id=e.club_id;
  privileged:=campuslink_private.is_platform_administrator();
  if not privileged and c.leader_id is distinct from auth.uid() then raise exception using errcode='42501',message='Lifecycle access denied.'; end if;
  return jsonb_build_object('event_id',e.id,'version',e.version,'club_status',c.status,
    'status',campuslink_private.event_participation_state(e.id,statement_timestamp()),'frozen_at',e.frozen_at,
    'freeze_deadline',e.freeze_cancellation_at,'inactive_club_deadline',e.inactive_club_deadline,
    'effective_cancelled_at',coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,statement_timestamp())),
    'venue_reclaimed',campuslink_private.event_venue_reclaimed(e),
    'reclamation_active_episode',campuslink_private.event_reclamation_episode(e),
    'can_resume',privileged AND CASE WHEN campuslink_private.event_reclamation_episode(e)
      THEN campuslink_private.event_reclamation_can_resume(e,statement_timestamp())
      ELSE campuslink_private.event_participation_state(e.id,statement_timestamp())='frozen' END,
    'can_admin_cancel',privileged AND campuslink_private.event_participation_state(e.id,statement_timestamp()) IN ('active','started','frozen'),
    'operational_freeze',EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id),
    'actual_start',(SELECT x.started_at FROM campuslink_private.event_execution x WHERE x.event_id=e.id),
    'booking_active',EXISTS(SELECT FROM public.club_event_reservations b WHERE b.event_id=e.id AND b.state='active'),
    'can_reclaim_venue',privileged AND NOT EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) AND campuslink_private.event_participation_state(e.id,statement_timestamp())='frozen'
      AND EXISTS(SELECT FROM public.club_event_reservations b WHERE b.event_id=e.id AND b.revision_id=e.effective_revision_id AND b.state='active'),
    'freeze_reason',(SELECT a.reason FROM public.club_event_lifecycle_authorizations a
      WHERE a.event_id=e.id AND a.operation='freeze' AND a.authorized_at=e.frozen_at),
    'reclamation',campuslink_private.event_reclamation_summary(e.id),
    'arrangements',case when privileged or c.status='active' then
      (select to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision' from public.club_event_revisions r where id=e.effective_revision_id) end);
end;
$$;

create or replace function public.get_club_event_cancellation_snapshot(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) or not (campuslink_private.is_platform_administrator() or exists(
    select 1 from public.club_events e join public.clubs c on c.id=e.club_id where e.id=p_event_id and c.status='active' and c.leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Cancellation history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('category',h.category,'effective_at',h.effective_at,
    'name',coalesce(r.student_name_snapshot,i.recipient_name_snapshot,'Name unavailable'),
    'issuer_name',i.issuer_name_snapshot,'invitation_issued_at',i.issued_at,'invitation_expires_at',campuslink_private.event_invitation_expiry(i))
  from public.club_event_cancellation_cohort h left join public.club_event_registrations r on r.id=h.registration_id
    left join public.club_event_invitations i on i.id=h.invitation_id
  where h.event_id=p_event_id order by h.category,h.id limit p_limit offset p_offset;
end;
$$;

create or replace function public.get_club_event_revision_requests(p_event_id uuid default null,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=campuslink_private.is_platform_administrator();
begin
  if not (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) or not (admin or exists(select 1 from public.club_events e
    join public.clubs c on c.id=e.club_id where e.id=p_event_id and c.status='active' and c.leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Revision history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('request_id',q.id,'event_id',e.id,'expected_event_version',q.expected_event_version,
    'current_event_version',e.version,'reason',q.reason,'requires_administrator',q.requires_administrator,
    'revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
    'review',(select to_jsonb(v)-'reviewer_id' from public.club_event_reviews v where v.revision_id=r.id),
    'applied',exists(select 1 from public.club_event_audit a where a.event_id=e.id and a.action='revision_activated'
      and (a.after_data->>'id'=r.id::text or a.after_data->'revision'->>'id'=r.id::text)),
    'superseded_by_commencement',q.requires_administrator AND EXISTS(
      SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id AND x.revision_id=q.base_revision_id
        AND x.started_version=q.expected_event_version AND x.started_at>=q.requested_at)
      AND NOT EXISTS(SELECT FROM public.club_event_reviews h WHERE h.revision_id=q.revision_id),
    'current',e.status='published' and e.version=q.expected_event_version and e.effective_revision_id=q.base_revision_id)
  from public.club_event_change_requests q join public.club_events e on e.id=q.event_id join public.club_event_revisions r on r.id=q.revision_id
  where (p_event_id is null or e.id=p_event_id)
  order by q.requested_at desc,q.id desc limit p_limit offset p_offset;
end;
$$;

create or replace function public.club_event_image_access(p_path text,p_action text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare i public.club_event_images; leader boolean; a timestamptz:=statement_timestamp();
begin
 if not (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) or p_action is null or p_action not in ('read','upload','delete') then return false; end if;
 select * into i from public.club_event_images where path=p_path;
 if not found then return false; end if;
 if i.retired_at is not null and p_action<>'delete' then return false; end if;
 leader:=exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id
   where p.id=i.plan_id and c.leader_id=auth.uid() and c.status='active');
 if p_action='upload' then
   return campuslink_private.is_verified_student() and leader and i.uploader_id=auth.uid() and i.created_at>a-interval '1 hour'
     and (exists(select 1 from public.club_event_plans where id=i.plan_id and status='arrangements')
       or exists(select 1 from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id where e.plan_id=i.plan_id and e.status='published' and r.starts_at>a and campuslink_private.event_participation_state(e.id,a)<>'cancelled'));
 elsif p_action='delete' then
   return i.retired_at is not null and (leader or i.uploader_id=auth.uid() or campuslink_private.is_platform_administrator())
     and not exists(select 1 from public.club_event_revision_images where image_id=i.id)
     and not exists(select 1 from public.club_event_arrangement_drafts where photo_ids @> array[i.id]);
 elsif p_action<>'read' then return false; end if;
 if campuslink_private.is_platform_administrator() and exists(
   select 1 from public.club_event_revision_images x where x.image_id=i.id
     and campuslink_private.official_event_revision(x.revision_id)) then return true; end if;
 if not campuslink_private.is_verified_student() then return false; end if;
  if leader and (not exists(select 1 from public.club_events where plan_id=i.plan_id)
   or exists(select 1 from public.club_events e where e.plan_id=i.plan_id and campuslink_private.event_participation_state(e.id,a)<>'cancelled')) then return true; end if;
 return exists(select 1 from public.club_event_revision_images x join public.club_events e on e.effective_revision_id=x.revision_id
   join public.clubs c on c.id=e.club_id
   where x.image_id=i.id and c.status='active'
   and campuslink_private.event_participation_state(e.id,a)<>'cancelled'
   and ((e.frozen_at is null and campuslink_private.event_recipient_eligible(e.id,auth.uid(),a))
     or EXISTS(SELECT FROM unnest(ARRAY['invite','withdraw','remove','walk_in','attendance']) action(permission)
       WHERE campuslink_private.event_officer_action(c.id,auth.uid(),action.permission,a))));
end $$;

create or replace function campuslink_private.finish_leadership_invitation(
  p_invitation_id uuid, p_status text, p_actor uuid, p_reason text, p_at timestamptz
)
returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  outcome text;
begin
  update public.club_leadership_invitations as invitation
  set status = case when invitation.expires_at <= p_at then 'expired' else p_status end,
      decided_at = p_at,
      cancellation_reason = case
        when invitation.expires_at > p_at and p_status = 'cancelled' then p_reason end
  where invitation.id = p_invitation_id and invitation.status = 'pending'
  returning invitation.status into strict outcome;

  insert into public.club_leadership_invitation_audit (
    invitation_id, event_type, actor_id, actor_name, recorded_at
  )
  values (
    p_invitation_id, outcome, p_actor,
    campuslink_private.account_actor_name(p_actor),
    p_at
  );
  return outcome;
end;
$$;

create or replace function public.nominate_club_leader(
  p_club_id uuid, p_expected_revision uuid, p_nominee_id uuid,
  p_reason text, p_external_authorization text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  club public.clubs%rowtype;
  pending public.club_leadership_invitations%rowtype;
  has_pending boolean;
  nomination public.club_leadership_invitations%rowtype;
  new_revision uuid := gen_random_uuid();
  issued timestamptz;
  reason_text text := btrim(p_reason);
  authorization_text text := btrim(p_external_authorization);
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if reason_text is null or char_length(reason_text) > 1000 or reason_text !~ '[^[:space:]]'
    or authorization_text is null or char_length(authorization_text) > 2000
    or authorization_text !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide a reason and external university authorization.';
  end if;

  select clubs.* into club from public.clubs where id = p_club_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Club not found.';
  end if;
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if club.status <> 'active' then
    raise exception using errcode = 'PT422', message = 'Only active clubs can receive leadership nominations.';
  end if;
  if club.leadership_revision is distinct from p_expected_revision then
    raise exception using errcode = 'PT409', message = 'Club leadership has changed. Refresh before nominating.';
  end if;
  if p_nominee_id is null or p_nominee_id = club.leader_id
    or not campuslink_private.is_verified_student(p_nominee_id)
    or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = p_club_id and restriction.student_id = p_nominee_id
    ) then
    raise exception using errcode = '22023', message = 'Select an eligible verified Taylor''s student.';
  end if;

  select invitation.* into pending from public.club_leadership_invitations as invitation
  where invitation.club_id = p_club_id and invitation.status = 'pending' for update;
  has_pending := found;
  if campuslink_private.lock_administrator_authority(actor) is null then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  issued := clock_timestamp();
  if has_pending then
    if pending.expires_at > issued then
      raise exception using errcode = 'PT409', message = 'A leadership nomination is already pending.';
    end if;
    perform campuslink_private.finish_leadership_invitation(pending.id, 'expired', actor, null, issued);
  end if;

  update public.clubs set leader_id = null, leadership_revision = new_revision where id = p_club_id;
  perform campuslink_private.invalidate_club_invitations(
    p_club_id, null, null, actor, 'Club leadership became vacant.'
  );

  insert into public.club_leadership_invitations (
    club_id, vacancy_token, nominee_id, administrator_id, outgoing_leader_id,
    club_name, nominee_name, administrator_name, outgoing_leader_name,
    reason, external_authorization, issued_at, expires_at
  )
  values (
    p_club_id, new_revision, p_nominee_id, actor, club.leader_id, club.name,
    (select nullif(btrim(full_name), '') from public.profiles where id = p_nominee_id),
    campuslink_private.account_actor_name(actor),
    (select nullif(btrim(full_name), '') from public.profiles where id = club.leader_id),
    reason_text, authorization_text, issued, issued + interval '336 hours'
  )
  returning * into nomination;

  insert into public.club_leadership_invitation_audit (
    invitation_id, event_type, actor_id, actor_name, recorded_at
  )
  values (nomination.id, 'nominated', actor, nomination.administrator_name, issued);
  if club.leader_id is not null then
    insert into public.club_leadership_invitation_audit (
      invitation_id, event_type, actor_id, actor_name, recorded_at
    )
    values (nomination.id, 'vacancy_opened', actor, nomination.administrator_name, issued);
  end if;
  return nomination.id;
end;
$$;

create or replace function public.cancel_club_leadership_nomination(p_invitation_id uuid, p_reason text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target_club uuid;
  club public.clubs%rowtype;
  invitation public.club_leadership_invitations%rowtype;
  outcome text;
  reason_text text := btrim(p_reason);
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if reason_text is null or char_length(reason_text) > 1000 or reason_text !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide a cancellation reason of 1 to 1000 characters.';
  end if;
  select offer.club_id into target_club from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Leadership invitation not found.';
  end if;

  select clubs.* into strict club from public.clubs where id = target_club for update;
  select offer.* into strict invitation from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id and offer.club_id = target_club for update;
  if campuslink_private.lock_administrator_authority(actor) is null then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if invitation.status <> 'pending' then
    return invitation.status;
  end if;
  if club.leader_id is not null or club.leadership_revision is distinct from invitation.vacancy_token then
    raise exception using errcode = 'PT409', message = 'This leadership invitation is no longer current.';
  end if;
  outcome := campuslink_private.finish_leadership_invitation(
    invitation.id, 'cancelled', actor, reason_text, greatest(clock_timestamp(), invitation.issued_at)
  );
  update public.clubs set leadership_revision = gen_random_uuid() where id = target_club;
  return outcome;
end;
$$;

create or replace function public.respond_to_club_leadership_invitation(p_invitation_id uuid, p_response text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target_club uuid;
  club public.clubs%rowtype;
  invitation public.club_leadership_invitations%rowtype;
  decided timestamptz;
  outcome text;
begin
  if p_response is null or p_response not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Choose accept or decline.';
  end if;
  select offer.club_id into target_club from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id and offer.nominee_id = actor;
  if not found or not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Leadership invitation access denied.';
  end if;

  select clubs.* into strict club from public.clubs where id = target_club for update;
  select offer.* into invitation from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id and offer.club_id = target_club and offer.nominee_id = actor for update;
  if not found or not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Leadership invitation access denied.';
  end if;
  if invitation.status <> 'pending' then
    return invitation.status;
  end if;
  if club.leader_id is not null or club.leadership_revision is distinct from invitation.vacancy_token then
    raise exception using errcode = 'PT409', message = 'This leadership invitation is no longer current.';
  end if;

  decided := greatest(clock_timestamp(), invitation.issued_at);
  if p_response = 'accept' and decided < invitation.expires_at then
    if club.status <> 'active' or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = target_club and restriction.student_id = actor
    ) then
      raise exception using errcode = 'PT422', message = 'This leadership invitation is no longer eligible for acceptance.';
    end if;
    -- Serialize acceptance against deletion of the initiating admin assignment.
    if campuslink_private.lock_administrator_authority(invitation.administrator_id) is null then
      raise exception using errcode = 'PT422', message = 'This leadership invitation is no longer eligible for acceptance.';
    end if;
    if not campuslink_private.is_verified_student() then
      raise exception using errcode = '42501', message = 'Leadership invitation access denied.';
    end if;
    decided := greatest(clock_timestamp(), invitation.issued_at);
  end if;

  outcome := campuslink_private.finish_leadership_invitation(
    invitation.id, case when p_response = 'accept' then 'accepted' else 'declined' end,
    actor, null, decided
  );
  update public.clubs
  set leader_id = case when outcome = 'accepted' then actor end,
      leadership_revision = gen_random_uuid()
  where id = target_club;

  if outcome = 'accepted' then
    insert into public.club_leadership_history (
      club_id, previous_leader_id, new_leader_id, administrator_id, reason, external_authorization,
      previous_leader_name, new_leader_name, administrator_name, changed_at, leadership_invitation_id
    )
    values (
      target_club, null, actor, invitation.administrator_id, invitation.reason, invitation.external_authorization,
      'Unassigned', coalesce(
        (select nullif(btrim(full_name), '') from public.profiles where id = actor),
        invitation.nominee_name, 'Name unavailable'
      ), invitation.administrator_name, decided, invitation.id
    );
  end if;
  return outcome;
end;
$$;

create or replace function public.get_club_leader_names(p_club_ids uuid[])
returns table (club_id uuid, leader_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (campuslink_private.is_platform_administrator() or campuslink_private.is_verified_student()) then
    raise exception using errcode = '42501',
      message = 'A verified Taylor''s student account is required.';
  end if;

  if p_club_ids is null or cardinality(p_club_ids) > 50 then
    raise exception using errcode = '22023',
      message = 'Provide an array of up to 50 club IDs.';
  end if;

  return query
  select club.id, nullif(btrim(profile.full_name), '')
  from public.clubs as club
  left join public.profiles as profile on profile.id = club.leader_id
  where club.id = any(p_club_ids)
    and (
      club.status = 'active'
      or club.leader_id = (select auth.uid())
      or (select campuslink_private.is_platform_administrator())
    );
end;
$$;

create or replace function public.get_admin_club_application_history(
  p_decision text default null, p_search text default '',
  p_limit integer default 20, p_offset integer default 0
) returns table(
  application_id uuid, name text, description text, applicant_name text,
  submitted_at timestamptz, decision text, administrator_name text,
  reviewed_at timestamptz, rejection_reason text, club_id uuid, club_name text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  -- Existing helper verifies both the student account and platform admin list.
  -- Club leadership/officer permissions provide no administrator authority.
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501', message='Administrator application history access required.';
  end if;
  if (p_decision is not null and p_decision not in ('approved','rejected'))
    or char_length(coalesce(p_search,''))>160
    or p_limit is null or p_limit not between 1 and 50
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023', message='Provide valid history filters and pagination.';
  end if;
  return query
  select a.id,a.name,a.description,
    coalesce(nullif(btrim(applicant.full_name),''),'Name unavailable'),
    a.submitted_at,a.status,
    coalesce(campuslink_private.account_actor_name(a.reviewed_by),'Name unavailable'),
    a.reviewed_at,a.rejection_reason,c.id,c.name
  from public.club_applications a
    left join public.profiles applicant on applicant.id=a.applicant_id
    left join public.clubs c on c.application_id=a.id
  where a.status in ('approved','rejected')
    and (p_decision is null or a.status=p_decision)
    and strpos(lower(concat_ws(' ',a.name,a.description,applicant.full_name,campuslink_private.account_actor_name(a.reviewed_by))),
      lower(btrim(coalesce(p_search,''))))>0
  order by a.reviewed_at desc,a.id desc limit p_limit offset p_offset;
end;
$$;

create or replace function public.club_post_image_access(p_path text, p_action text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (campuslink_private.is_verified_student() or (p_action in ('read','delete') and campuslink_private.is_platform_administrator())) and exists (
    select 1 from public.club_post_images as image
    left join public.club_posts as post on post.id = image.post_id
    left join public.clubs as club on club.id = image.club_id
    where image.path = p_path and case p_action
      when 'read' then image.post_id is not null
        and (campuslink_private.is_platform_administrator()
          or campuslink_private.can_read_club_post(image.post_id, auth.uid(), statement_timestamp()))
      when 'upload' then image.post_id is null and image.detached_at is null
        and image.uploader_id = auth.uid() and image.created_at > statement_timestamp() - interval '1 hour'
        and campuslink_private.has_club_management_permission(image.club_id, auth.uid(), 'post_public', statement_timestamp())
      when 'delete' then
        (image.post_id is null and image.detached_at is not null and (image.uploader_id = auth.uid() or image.cleanup_by = auth.uid()
          or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator()))
        or (post.is_deleted and (image.uploader_id = auth.uid() or post.author_id = auth.uid()
          or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator()))
      else false end
  );
$$;

create or replace function public.moderate_club_post(p_post_id uuid,p_expected_version bigint,p_archive boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare post public.club_posts%rowtype; club uuid; at_time timestamptz;
begin
  perform campuslink_private.require_university_moderator();
  if p_archive is null or p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 or p_reason !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide an archive decision and a moderation reason of 1–2000 characters.';
  end if;
  select club_id into club from public.club_posts where id=p_post_id;
  if not found then raise exception using errcode='42501',message='Announcement access denied.'; end if;
  perform 1 from public.clubs where id=club for update;
  select * into strict post from public.club_posts where id=p_post_id for update;
  perform campuslink_private.require_university_moderator();
  if post.version is distinct from p_expected_version or post.is_archived=p_archive then
    raise exception using errcode='PT409',message='Announcement changed. Reload before moderating.';
  end if;
  if post.is_deleted then raise exception using errcode='PT422',message='Deleted announcements cannot be archived or restored.'; end if;
  at_time:=greatest(clock_timestamp(),post.updated_at);
  update public.club_posts set is_archived=p_archive,version=version+1,updated_at=at_time where id=post.id;
  insert into public.club_post_moderation_history(post_id,administrator_id,administrator_name_snapshot,action,reason,previous_version,new_version,recorded_at)
    values(post.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
      case when p_archive then 'archived' else 'unarchived' end,btrim(p_reason),post.version,post.version+1,at_time);
  return jsonb_build_object('post_id',post.id,'is_archived',p_archive,'version',post.version+1);
end;
$$;

create or replace function campuslink_private.lifecycle_audit(e public.club_events,p_action text,p_reason text,p_before jsonb,p_after jsonb,p_system boolean)
returns void language sql security invoker set search_path='' as $$
  insert into public.club_event_audit(plan_id,event_id,actor_id,actor_name_snapshot,actor_is_system,action,reason,before_data,after_data)
  values(e.plan_id,e.id,case when not p_system then auth.uid() end,
    case when not p_system then campuslink_private.account_actor_name(auth.uid()) end,
    p_system,p_action,p_reason,p_before,p_after);
$$;

create or replace function public.review_club_event_arrangements(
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
  values(r.id,p_decision,auth.uid(),campuslink_private.account_actor_name(auth.uid()),reason,
    p_alternative_venue_id,p_alternative_starts_at,p_alternative_ends_at,
    case when p_decision='approved' then at_time end,case when p_decision='approved' then availability end,at_time)
  returning id into result_id;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,reason,after_data,recorded_at)
    values(p.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
      'reviewed',reason,jsonb_build_object('revision_id',r.id,'decision',p_decision),at_time);
  if p_decision='approved' then return campuslink_private.publish_initial_club_event(p,r); end if;
  update public.club_event_plans set version=version+1,updated_at=at_time where id=p.id;
  return result_id;
exception when exclusion_violation or unique_violation then
  raise exception using errcode='PT409',message='The venue booking or submission conflicts with another committed operation. Reload and review again.';
end;
$$;

create or replace function public.save_club_event_venue(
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
    values(v.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),reason,to_jsonb(old_v),to_jsonb(v));
  return v.id;
end;
$$;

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
  'can_withdraw',administrator AND requested_by=auth.uid() AND state='pending',
  'current_event_version',current_event_version,'resolution_at',effective_at,'resolution_reason',resolution_reason,
  'resolution_actor',resolution_actor,'resolution_revision_id',resolution_revision_id,'resolution_revision_number',resolution_revision_number)
 FROM scoped WHERE NOT p_pending_only OR state='pending'
 ORDER BY (state='pending') DESC,requested_at DESC,id DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

create or replace function public.reconcile_club_event_cancellation_requests(p_limit integer DEFAULT 50,p_event_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; result text; examined integer:=0; resolved integer:=0; terminal integer:=0;
BEGIN
 IF NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access required.'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING errcode='22023',message='Invalid reconciliation limit.'; END IF;
 FOR item IN SELECT p.event_id FROM campuslink_private.club_event_pending_cancellation_requests p JOIN public.club_events e ON e.id=p.event_id WHERE p_event_id IS NULL OR p.event_id=p_event_id ORDER BY e.club_id,e.id LIMIT p_limit LOOP
  IF campuslink_private.lock_administrator_authority(auth.uid()) is null THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access revoked.'; END IF;
  result:=campuslink_private.reconcile_cancellation_request(item.event_id);examined:=examined+1;
  IF result='resolved_by_reschedule' THEN resolved:=resolved+1; ELSIF result IN ('cancelled','completed') THEN terminal:=terminal+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('examined',examined,'resolved_by_reschedule',resolved,'closed_terminal',terminal);
END;
$$;

create or replace function public.withdraw_club_event_cancellation_request(p_request_id uuid,p_expected_event_version bigint,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.club_event_cancellation_requests; e public.club_events; c uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access required.'; END IF;
 SELECT * INTO r FROM public.club_event_cancellation_requests WHERE id=p_request_id;
 IF r.id IS NULL OR r.requested_by<>auth.uid() THEN RAISE EXCEPTION USING errcode='42501',message='Only the requesting administrator may withdraw.'; END IF;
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

create or replace function public.request_club_event_cancellation(p_event_id uuid,p_expected_version bigint,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; club uuid; request_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT campuslink_private.is_platform_administrator() THEN
    RAISE EXCEPTION USING errcode='42501',message='University administrator access required.';
  END IF;
  SELECT club_id INTO club FROM public.club_events WHERE id=p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='42501',message='Event unavailable.'; END IF;
  PERFORM 1 FROM public.clubs WHERE id=club FOR UPDATE;
  SELECT * INTO STRICT e FROM public.club_events WHERE id=p_event_id FOR UPDATE;
  IF campuslink_private.lock_administrator_authority(auth.uid()) is null THEN
    RAISE EXCEPTION USING errcode='42501',message='University administrator access required.';
  END IF;
  IF p_expected_version IS DISTINCT FROM e.version THEN
    RAISE EXCEPTION USING errcode='PT409',message='Event changed. Reload before requesting cancellation.';
  END IF;
  IF e.status<>'published' OR campuslink_private.event_participation_state(e.id,clock_timestamp()) NOT IN ('active','started','frozen') THEN
    RAISE EXCEPTION USING errcode='PT422',message='Only a currently published Event can receive a cancellation request.';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION USING errcode='22023',message='A cancellation reason of 1 to 2000 characters is required.';
  END IF;
  IF EXISTS (SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT409',message='A cancellation request is already recorded for this Event.';
  END IF;
  INSERT INTO public.club_event_cancellation_requests(event_id,revision_id,expected_event_version,requested_by,
    administrator_name_snapshot,event_title_snapshot,reason)
  SELECT e.id,e.effective_revision_id,e.version,auth.uid(),
    campuslink_private.account_actor_name(auth.uid()),r.title,btrim(p_reason)
  FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id RETURNING id INTO request_id;
  RETURN request_id;
END;
$$;

create or replace function public.save_university_announcement(p_id uuid,p_version integer,p_action text,
  p_title text default null,p_body text default null,p_reason text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  current campuslink_private.university_announcements;
  action_at timestamptz;
  next_status text;
  actor uuid := auth.uid();
begin
  if campuslink_private.lock_administrator_authority(actor) is null then
    raise exception using errcode='42501',message='Announcement management access denied.';
  end if;
  if p_id is null or p_version is null or p_version<0 or p_action is null or p_action not in ('draft','publish','edit','archive') then
    raise exception using errcode='22023',message='Invalid announcement action.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,18024));
  select * into current from campuslink_private.university_announcements where id=p_id for update;
  if current.id is not null and p_version=0 and current.author=actor and current.version=1
      and current.status=(case when p_action='publish' then 'published' else 'draft' end)
      and current.title=btrim(p_title) and current.body=btrim(p_body) and p_action in ('draft','publish') then
    return p_id;
  end if;
  if (current.id is null and (p_version<>0 or p_action not in ('draft','publish')))
     or (current.id is not null and (current.version<>p_version or current.status='archived'
         or (p_action='draft' and current.status<>'draft') or (p_action='publish' and current.status<>'draft')
         or (p_action='archive' and current.status<>'published') or (p_action='edit' and current.status<>'published'))) then
    raise exception using errcode='PT409',message='The announcement has changed. Refresh and try again.';
  end if;
  action_at := clock_timestamp();
  if p_action='archive' then
    if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
      raise exception using errcode='22023',message='Provide an archive reason of 1–500 characters.';
    end if;
    update campuslink_private.university_announcements set status='archived',version=version+1,updated_at=action_at where id=p_id;
  else
    if p_title is null or char_length(btrim(p_title)) not between 3 and 160
       or p_body is null or char_length(btrim(p_body)) not between 3 and 12000 then
      raise exception using errcode='22023',message='Enter a title and announcement content.';
    end if;
    next_status := case when p_action in ('publish','edit') then 'published' else 'draft' end;
    if current.id is null then
      insert into campuslink_private.university_announcements(id,author,title,body,status,published_at)
      values(p_id,actor,btrim(p_title),btrim(p_body),next_status,case when next_status='published' then action_at end);
    else
      update campuslink_private.university_announcements set title=btrim(p_title),body=btrim(p_body),status=next_status,
        updated_at=action_at,version=version+1,published_at=case when next_status='published' then coalesce(published_at,action_at) end
        where id=p_id;
    end if;
  end if;
  insert into campuslink_private.university_announcement_audit(announcement_id,version,actor,action,reason)
  values(p_id,p_version+1,actor,p_action,case when p_action='archive' then btrim(p_reason) end);
  return p_id;
end;
$$;

create or replace function public.campuslink_admin_students(p_search text default '',p_course text default null,
  p_sort text default 'name',p_offset integer default 0,p_id uuid default null)
returns table(id uuid,name text,student_id text,course text,university text,email text,account_state text,can_message boolean)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Student directory access denied.';
  end if;
  if char_length(term)>120 or p_sort is null or p_sort not in ('name','name_desc') then
    raise exception using errcode='22023',message='Invalid student directory filters.';
  end if;
  return query select u.id,nullif(btrim(p.full_name),''),p.student_id,p.course,p.university,
    case when p_id is not null then u.email::text end,
    case when not campuslink_private.is_verified_student(u.id) then 'unverified'
      when not campuslink_private.student_profile_complete(u.id) then 'incomplete' else 'verified' end,
    u.id<>auth.uid()
      and campuslink_private.student_profile_complete(u.id)
  from auth.users u left join public.profiles p on p.id=u.id
  where u.email ~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$'
    and not exists (select from campuslink_private.account_identities i where i.user_id=u.id and i.category='administrative')
    and (p_id is null or u.id=p_id)
    and (p_course is null or lower(btrim(p.course))=lower(btrim(p_course)))
    and (term='' or strpos(lower(p.full_name),term)>0 or lower(btrim(p.student_id))=term)
  order by case when p_sort='name' then lower(p.full_name) end asc nulls last,
    case when p_sort='name_desc' then lower(p.full_name) end desc nulls last,u.id
  limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;

create or replace function public.campuslink_admin_audit(p_search text default '',p_category text default null,
  p_from timestamptz default null,p_to timestamptz default null,p_offset integer default 0,p_announcement uuid default null)
returns table(key text,category text,action text,entity text,actor text,recorded_at timestamptz,outcome text,destination text)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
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

commit;
