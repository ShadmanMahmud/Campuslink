-- Phase 5: lifecycle only. Manual project-owner execution after Phases 1-4.
begin;
set local lock_timeout='5s';

-- Phase 1 assumed every administrator approval concerned a university venue.
-- Replace only that blanket check: approval history now also covers transitions
-- to off-campus arrangements, without inventing an availability verification.
do $$
declare constraint_name text; matches integer;
begin
  select count(*),min(conname) into matches,constraint_name from pg_constraint
    where conrelid='public.club_event_reviews'::regclass and contype='c'
      and pg_get_constraintdef(oid) like '%availability_checked_at%';
  if matches<>1 then raise exception 'Expected exactly one review availability constraint; inspect schema before applying.'; end if;
  execute format('alter table public.club_event_reviews drop constraint %I',constraint_name);
end;
$$;
create function campuslink_private.guard_event_review_availability()
returns trigger language plpgsql security invoker set search_path='' as $$
declare campus text;
begin
  if new.decision='approved' then
    select campus_kind into strict campus from public.club_event_revisions where id=new.revision_id;
    if campus='on_campus' then
      if new.availability_checked_at is null or new.availability_reference is null
        or btrim(new.availability_reference)='' or new.availability_reference !~ '[^[:space:]]' then
        raise exception using errcode='23514',message='University venue approval requires recorded external availability verification.';
      end if;
    elsif new.availability_checked_at is not null or new.availability_reference is not null then
      raise exception using errcode='23514',message='Off-campus approval must not claim university venue availability verification.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function campuslink_private.guard_event_review_availability() from public,anon,authenticated,service_role;
create trigger club_event_review_availability before insert on public.club_event_reviews
  for each row execute function campuslink_private.guard_event_review_availability();

create table public.club_event_change_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.club_events(id),
  revision_id uuid not null unique references public.club_event_revisions(id),
  base_revision_id uuid not null references public.club_event_revisions(id),
  expected_event_version bigint not null check(expected_event_version>0),
  requires_administrator boolean not null,
  requested_by uuid not null,
  reason text not null check(char_length(btrim(reason)) between 1 and 2000),
  requested_at timestamptz not null default clock_timestamp()
);
create index club_event_change_queue on public.club_event_change_requests(requested_at,id);
create table public.club_event_lifecycle_authorizations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.club_events(id),
  expected_event_version bigint not null check(expected_event_version>0),
  operation text not null check(operation in ('freeze','unfreeze','reschedule')),
  administrator_id uuid not null,
  administrator_name text,
  reason text not null check(char_length(btrim(reason)) between 1 and 2000),
  from_frozen_at timestamptz,
  from_deadline timestamptz,
  to_deadline timestamptz,
  target_revision_id uuid not null references public.club_event_revisions(id),
  authorized_at timestamptz not null default clock_timestamp(),
  unique(event_id,expected_event_version),
  check((from_frozen_at is null)=(from_deadline is null)),
  check(to_deadline is null or isfinite(to_deadline))
);
alter table public.club_events
  add column lifecycle_authorization_id uuid references public.club_event_lifecycle_authorizations(id),
  add column inactive_club_deadline timestamptz check(inactive_club_deadline is null or isfinite(inactive_club_deadline));
alter table public.club_event_audit drop constraint club_event_audit_action_check;
alter table public.club_event_audit add constraint club_event_audit_action_check check(action in (
  'concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled','submitted','reviewed',
  'published','revision_activated','invitation_issued','invitation_closed','registered','registration_cancelled',
  'participant_removed','frozen','resumed','cancelled','completed','arrangements_saved','revision_requested',
  'club_paused','club_resumed'
));
alter table public.club_event_status_history drop constraint club_event_status_history_status_check;
alter table public.club_event_status_history add constraint club_event_status_history_status_check check(status in (
  'active','frozen','resumed','cancelled','completed','arrangements_changed','club_paused','club_resumed'
));
alter table public.club_event_change_requests enable row level security;
alter table public.club_event_lifecycle_authorizations enable row level security;
revoke all on public.club_event_change_requests,public.club_event_lifecycle_authorizations from public,anon,authenticated,service_role;
create trigger club_event_change_request_immutable before update or delete on public.club_event_change_requests
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_lifecycle_authorization_immutable before update or delete on public.club_event_lifecycle_authorizations
  for each row execute function campuslink_private.club_event_immutable_record();

create function campuslink_private.event_cancellation_due(e public.club_events,p_at timestamptz)
returns timestamptz language sql immutable security invoker set search_path='' as $$
  select min(t) from (values
    (case when e.frozen_at is not null and e.freeze_cancellation_at<=p_at then greatest(e.published_at,e.frozen_at,e.freeze_cancellation_at) end),
    (case when e.inactive_club_deadline<=p_at then greatest(e.published_at,e.inactive_club_deadline) end)
  ) d(t);
$$;
create or replace function campuslink_private.event_participation_state(p_event_id uuid,p_at timestamptz)
returns text language sql stable security invoker set search_path='' as $$
  select case when e.status='cancelled' or campuslink_private.event_cancellation_due(e,p_at) is not null then 'cancelled'
    when e.status='completed' then 'completed' when e.frozen_at is not null then 'frozen'
    when r.ends_at<=p_at then 'completed' when r.starts_at<=p_at then 'started' else 'active' end
  from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id where e.id=p_event_id;
$$;

-- No GUC, role-label or caller-supplied administrator bypass. A ticket is scoped
-- to the exact prior Event version/episode and must be used in the same actor's
-- currently authorized transaction. Terminal Events cannot be revived.
create or replace function campuslink_private.guard_club_event_freeze_deadline()
returns trigger language plpgsql security invoker set search_path='' as $$
declare a public.club_event_lifecycle_authorizations%rowtype; start_time timestamptz;
begin
  if old.status in ('cancelled','completed') and row(new.status,new.effective_revision_id,new.frozen_at,new.freeze_cancellation_at,new.inactive_club_deadline)
    is distinct from row(old.status,old.effective_revision_id,old.frozen_at,old.freeze_cancellation_at,old.inactive_club_deadline) then
    raise exception using errcode='23514',message='Terminal Event history cannot be revived or rewritten.';
  end if;
  if old.status='published' and campuslink_private.event_cancellation_due(old,clock_timestamp()) is not null and new.status<>'cancelled' then
    raise exception using errcode='PT422',message='This Event is effectively cancelled and cannot be resumed.';
  end if;
  if old.frozen_at is not null and new.status='completed' then
    raise exception using errcode='23514',message='A frozen Event cannot be marked completed.';
  end if;
  if row(new.frozen_at,new.freeze_cancellation_at) is distinct from row(old.frozen_at,old.freeze_cancellation_at) then
    select * into a from public.club_event_lifecycle_authorizations where id=new.lifecycle_authorization_id;
    if not found or not campuslink_private.is_platform_administrator() or a.administrator_id is distinct from auth.uid()
      or a.event_id<>old.id or a.expected_event_version<>old.version or new.version<>old.version+1
      or new.lifecycle_authorization_id is not distinct from old.lifecycle_authorization_id
      or row(a.from_frozen_at,a.from_deadline) is distinct from row(old.frozen_at,old.freeze_cancellation_at)
      or a.target_revision_id<>new.effective_revision_id then
      raise exception using errcode='42501',message='An exact administrator lifecycle authorization is required.';
    end if;
    select starts_at into strict start_time from public.club_event_revisions where id=new.effective_revision_id;
    if not coalesce((
      (a.operation='freeze' and old.frozen_at is null and new.frozen_at=a.authorized_at
        and new.freeze_cancellation_at=start_time and a.to_deadline=start_time and new.effective_revision_id=old.effective_revision_id)
      or (a.operation='unfreeze' and old.frozen_at is not null and new.frozen_at is null and new.freeze_cancellation_at is null
        and a.to_deadline is null and new.effective_revision_id=old.effective_revision_id)
      or (a.operation='reschedule' and old.frozen_at is not null and new.frozen_at=old.frozen_at
        and new.freeze_cancellation_at=start_time and a.to_deadline=start_time)
    ),false) then raise exception using errcode='42501',message='Lifecycle authorization does not match the requested transition.'; end if;
  end if;
  return new;
end;
$$;

create function campuslink_private.lifecycle_audit(e public.club_events,p_action text,p_reason text,p_before jsonb,p_after jsonb,p_system boolean)
returns void language sql security invoker set search_path='' as $$
  insert into public.club_event_audit(plan_id,event_id,actor_id,actor_name_snapshot,actor_is_system,action,reason,before_data,after_data)
  values(e.plan_id,e.id,case when not p_system then auth.uid() end,
    case when not p_system then (select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()) end,
    p_system,p_action,p_reason,p_before,p_after);
$$;
create function campuslink_private.lifecycle_notice(p_event uuid,p_status text,p_notice text,p_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare notice_id uuid;
begin
  insert into public.club_event_status_history(event_id,status,effective_at,student_notice)
    values(p_event,p_status,p_at,p_notice) returning id into notice_id;
  insert into public.club_event_notification_outbox(event_id,recipient_id,status_history_id)
    select p_event,student,notice_id from (
      select student_id student from public.club_event_registrations where event_id=p_event and status='confirmed'
      union select recipient_id from public.club_event_invitations where event_id=p_event and status='pending' and expires_at>p_at
      union select student_id from public.club_event_cancellation_cohort where event_id=p_event
    ) recipients on conflict(status_history_id,recipient_id) do nothing;
end;
$$;
create function campuslink_private.cancel_event_locked(p_event uuid,p_at timestamptz,p_reason text,p_notice text,p_system boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare e public.club_events%rowtype; i public.club_event_invitations%rowtype; before_data jsonb;
begin
  select * into strict e from public.club_events where id=p_event;
  if e.status<>'published' then return; end if;
  before_data:=to_jsonb(e); p_at:=greatest(p_at,e.published_at);
  perform 1 from public.club_event_invitations where event_id=e.id order by id for update;
  perform 1 from public.club_event_registrations where event_id=e.id order by id for update;
  insert into public.club_event_cancellation_cohort(event_id,student_id,category,registration_id,effective_at)
    select e.id,student_id,'confirmed_participant',id,p_at from public.club_event_registrations
    where event_id=e.id and confirmed_at<=p_at and (ended_at is null or ended_at>p_at);
  -- Historical pending records are NOT confirmed participants. Use decision
  -- timestamps, never a delayed reconciler's current status, for as-of history.
  insert into public.club_event_cancellation_cohort(event_id,student_id,category,invitation_id,effective_at)
    select e.id,recipient_id,'pending_invitee',id,p_at from public.club_event_invitations
    where event_id=e.id and issued_at<=p_at and expires_at>p_at and (decided_at is null or decided_at>p_at);
  update public.club_event_reservations set state='released',closed_at=greatest(clock_timestamp(),created_at)
    where event_id=e.id and state='active';
  update public.club_events set status='cancelled',cancelled_at=p_at,cancellation_reason=p_reason,
    cancelled_by_system=p_system,cancellation_actor_id=case when not p_system then auth.uid() end,version=version+1 where id=e.id;
  for i in select * from public.club_event_invitations where event_id=e.id and status='pending' order by id loop
    if i.expires_at<=p_at then
      update public.club_event_invitations set status='expired',decided_at=greatest(clock_timestamp(),i.expires_at) where id=i.id;
    else
      update public.club_event_invitations set status='invalidated',decided_at=greatest(clock_timestamp(),i.issued_at),
        closed_by_system=true,internal_reason='Event cancelled.' where id=i.id;
    end if;
  end loop;
  perform campuslink_private.lifecycle_audit(e,'cancelled',p_reason,before_data,
    (select to_jsonb(v) from public.club_events v where id=e.id),p_system);
  perform campuslink_private.lifecycle_notice(e.id,'cancelled',p_notice,p_at);
end;
$$;
create function campuslink_private.maintain_event_locked(p_event uuid,p_now timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare e public.club_events%rowtype; due_at timestamptz; end_time timestamptz;
begin
  select * into strict e from public.club_events where id=p_event;
  if e.status<>'published' then return; end if;
  due_at:=campuslink_private.event_cancellation_due(e,p_now);
  if due_at is not null then
    perform campuslink_private.cancel_event_locked(e.id,due_at,'Automatic lifecycle deadline cancellation.',
      'Event cancelled. Discuss any external refund arrangements with the organizers.',true);
    return;
  end if;
  select ends_at into strict end_time from public.club_event_revisions where id=e.effective_revision_id;
  if e.frozen_at is null and end_time<=p_now then
    update public.club_event_reservations set state='released',closed_at=greatest(clock_timestamp(),created_at)
      where event_id=e.id and state='active';
    update public.club_events set status='completed',version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'completed',null,to_jsonb(e),
      (select to_jsonb(v) from public.club_events v where id=e.id),true);
    perform campuslink_private.lifecycle_notice(e.id,'completed','Event completed.',end_time);
  end if;
end;
$$;

-- Existing participation APIs inherit maintenance without signature/grant changes.
create or replace function campuslink_private.lock_participation_event(p_event_id uuid)
returns public.club_events language plpgsql security invoker set search_path='' as $$
declare e public.club_events%rowtype;
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event access denied.'; end if;
  perform campuslink_private.lock_club_for_membership(e.club_id,false,false);
  perform 1 from public.club_events where id=p_event_id for update;
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Event access denied.'; end if;
  perform campuslink_private.maintain_event_locked(p_event_id,clock_timestamp());
  select * into strict e from public.club_events where id=p_event_id;
  return e;
end;
$$;
create or replace function campuslink_private.reconcile_event_invitations(p_event_id uuid,p_at timestamptz,p_recipient_id uuid default null)
returns void language plpgsql security invoker set search_path='' as $$
declare i public.club_event_invitations%rowtype;
begin
  perform campuslink_private.maintain_event_locked(p_event_id,p_at);
  for i in select * from public.club_event_invitations where event_id=p_event_id and status='pending'
    and (p_recipient_id is null or recipient_id=p_recipient_id) order by id for update loop
    if i.expires_at<=p_at then update public.club_event_invitations set status='expired',decided_at=greatest(p_at,issued_at) where id=i.id;
    elsif not campuslink_private.event_invitation_valid(i,p_at) then
      update public.club_event_invitations set status='invalidated',decided_at=greatest(p_at,issued_at),closed_by_system=true,
        internal_reason='Event or recipient eligibility no longer permits admission.' where id=i.id;
    end if;
  end loop;
end;
$$;

create function campuslink_private.validate_lifecycle_text(p_text text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_text is null or char_length(btrim(p_text)) not between 1 and 2000 or p_text !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide a reason or notice of 1–2000 characters.';
  end if;
end;
$$;
create function campuslink_private.require_lifecycle_actor(e public.club_events,p_admin boolean,p_version bigint)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_admin is null or not campuslink_private.is_verified_student() or (p_admin and not campuslink_private.is_platform_administrator())
    or (not p_admin and not exists(select 1 from public.clubs where id=e.club_id and status='active' and leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Current Leader or administrator authorization required.';
  end if;
  if e.status<>'published' or p_version is distinct from e.version then
    raise exception using errcode='PT409',message='Event changed or is terminal. Reload it.';
  end if;
end;
$$;
create function campuslink_private.lifecycle_ticket(e public.club_events,p_operation text,p_target uuid,p_deadline timestamptz,p_reason text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare result uuid;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator authorization required.'; end if;
  insert into public.club_event_lifecycle_authorizations(event_id,expected_event_version,operation,administrator_id,
    administrator_name,reason,from_frozen_at,from_deadline,to_deadline,target_revision_id)
  values(e.id,e.version,p_operation,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
    p_reason,e.frozen_at,e.freeze_cancellation_at,p_deadline,p_target) returning id into result;
  return result;
end;
$$;
create function public.freeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event temporarily frozen by CampusLink.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; ticket uuid; cutoff timestamptz; frozen_time timestamptz;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  if e.frozen_at is not null then raise exception using errcode='PT409',message='Event is already frozen.'; end if;
  select starts_at into strict cutoff from public.club_event_revisions where id=e.effective_revision_id;
  ticket:=campuslink_private.lifecycle_ticket(e,'freeze',e.effective_revision_id,cutoff,p_reason);
  select authorized_at into frozen_time from public.club_event_lifecycle_authorizations where id=ticket;
  update public.club_events set frozen_at=frozen_time,freeze_cancellation_at=cutoff,lifecycle_authorization_id=ticket,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'frozen',p_reason,to_jsonb(e),jsonb_build_object('authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'frozen',p_student_notice,frozen_time);
  perform campuslink_private.maintain_event_locked(e.id,clock_timestamp());
  return jsonb_build_object('event_id',e.id,'status',campuslink_private.event_participation_state(e.id,clock_timestamp()));
end;
$$;
create function public.unfreeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event resumed.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; ticket uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  if e.frozen_at is null then raise exception using errcode='PT409',message='Event is not frozen.'; end if;
  ticket:=campuslink_private.lifecycle_ticket(e,'unfreeze',e.effective_revision_id,null,p_reason);
  update public.club_events set frozen_at=null,freeze_cancellation_at=null,lifecycle_authorization_id=ticket,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'resumed',p_reason,to_jsonb(e),jsonb_build_object('authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'resumed',p_student_notice,clock_timestamp());
  return jsonb_build_object('event_id',e.id,'status','active');
end;
$$;
create function public.cancel_published_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event cancelled. Discuss external refunds with the organizers.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,false,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  perform campuslink_private.maintain_event_locked(e.id,clock_timestamp());
  select * into strict e from public.club_events where id=e.id;
  if e.status<>'published' then return jsonb_build_object('event_id',e.id,'status',e.status); end if;
  perform campuslink_private.cancel_event_locked(e.id,clock_timestamp(),p_reason,p_student_notice,false);
  return jsonb_build_object('event_id',e.id,'status','cancelled');
end;
$$;

-- Full immutable revision submission; no mutation of an existing snapshot.
create function public.revise_published_club_event(p_event_id uuid,p_expected_version bigint,p_title text,p_description text,
  p_audience text,p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_external_location text,
  p_expected_attendance integer,p_capacity integer,p_registration_mode text,p_fee_myr numeric,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; old_r public.club_event_revisions%rowtype; r public.club_event_revisions%rowtype;
  needs_review boolean; schedule_change boolean; request_id uuid; n integer; leader_revision uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,false,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason);
  select * into strict old_r from public.club_event_revisions where id=e.effective_revision_id;
  if old_r.starts_at<=clock_timestamp() then raise exception using errcode='PT422',message='Arrangement changes must be made before Event start.'; end if;
  perform campuslink_private.validate_initial_event_arrangements(p_title,p_description,p_audience,p_campus_kind,p_starts_at,
    p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr);
  if exists(select 1 from public.club_event_invitations where event_id=e.id)
    or exists(select 1 from public.club_event_registrations where event_id=e.id) then
    if row(p_audience,p_registration_mode,p_fee_myr) is distinct from row(old_r.audience,old_r.registration_mode,old_r.fee_myr) then
      raise exception using errcode='PT422',message='Audience, fee and admission mode are fixed after participation activity.';
    end if;
  end if;
  if p_capacity<campuslink_private.event_occupied(e.id,clock_timestamp()) then
    raise exception using errcode='PT422',message='Capacity cannot be below occupied places.';
  end if;
  if p_campus_kind='on_campus' and not exists(select 1 from public.club_event_venues where id=p_venue_id and enabled) then
    raise exception using errcode='22023',message='Choose an enabled university venue.';
  end if;
  schedule_change:=row(p_starts_at,p_ends_at,p_campus_kind,p_venue_id) is distinct from row(old_r.starts_at,old_r.ends_at,old_r.campus_kind,old_r.venue_id);
  needs_review:=old_r.campus_kind='on_campus' or p_campus_kind='on_campus' or (e.frozen_at is not null and schedule_change);
  select max(revision_number)+1 into n from public.club_event_revisions where plan_id=e.plan_id;
  select leadership_revision into leader_revision from public.clubs where id=e.club_id;
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
    venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision)
  values(e.plan_id,n,old_r.id,btrim(p_title),p_description,p_audience,p_campus_kind,p_venue_id,p_external_location,p_starts_at,p_ends_at,
    p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,auth.uid(),auth.uid(),leader_revision) returning * into r;
  insert into public.club_event_change_requests(event_id,revision_id,base_revision_id,expected_event_version,requires_administrator,requested_by,reason)
    values(e.id,r.id,old_r.id,e.version+1,needs_review,auth.uid(),p_reason) returning id into request_id;
  if needs_review then
    update public.club_events set version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'revision_requested',p_reason,to_jsonb(old_r),to_jsonb(r),false);
    return jsonb_build_object('status','awaiting_administrator','request_id',request_id,'version',e.version+1);
  end if;
  update public.club_events set effective_revision_id=r.id,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'revision_activated',p_reason,to_jsonb(old_r),to_jsonb(r),false);
  perform campuslink_private.lifecycle_notice(e.id,'arrangements_changed','Event arrangements changed. Review your attendance details.',clock_timestamp());
  return jsonb_build_object('status','applied','request_id',request_id,'version',e.version+1);
end;
$$;

create function public.review_club_event_revision(p_request_id uuid,p_expected_version bigint,p_decision text,p_reason text,
  p_availability_reference text default null,p_availability_confirmed boolean default false,p_authorize_frozen_reschedule boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.club_event_change_requests%rowtype; e public.club_events%rowtype; r public.club_event_revisions%rowtype;
  old_r public.club_event_revisions%rowtype; v public.club_event_venues%rowtype; ticket uuid; schedule_change boolean;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator review required.'; end if;
  select * into q from public.club_event_change_requests where id=p_request_id;
  if not found then raise exception using errcode='42501',message='Change request access denied.'; end if;
  e:=campuslink_private.lock_participation_event(q.event_id);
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
      values(r.id,p_decision,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),p_reason);
    update public.club_events set version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'reviewed',p_reason,null,jsonb_build_object('request_id',q.id,'decision',p_decision),false);
    return jsonb_build_object('status',p_decision,'version',e.version+1);
  end if;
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
    values(r.id,'approved',auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),p_reason,
      case when r.campus_kind='on_campus' then clock_timestamp() end,
      case when r.campus_kind='on_campus' then p_availability_reference end);
  ticket:=campuslink_private.lifecycle_ticket(e,'reschedule',r.id,
    case when e.frozen_at is not null then r.starts_at end,p_reason);
  update public.club_event_reservations set state='superseded',closed_at=greatest(clock_timestamp(),created_at) where event_id=e.id and state='active';
  if r.campus_kind='on_campus' then
    insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
      values(e.id,e.plan_id,r.id,r.venue_id,r.starts_at,r.ends_at,'active');
  end if;
  update public.club_events set effective_revision_id=r.id,version=version+1,lifecycle_authorization_id=ticket,
    freeze_cancellation_at=case when e.frozen_at is not null then r.starts_at end where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'revision_activated',p_reason,to_jsonb(old_r),
    jsonb_build_object('revision',to_jsonb(r),'authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'arrangements_changed','Approved Event arrangements changed. Your registration remains valid.',clock_timestamp());
  return jsonb_build_object('status','applied','version',e.version+1);
exception when exclusion_violation or unique_violation then
  raise exception using errcode='PT409',message='Booking or review conflicts with another operation. Reload the Event.';
end;
$$;

-- Suspension is independent of administrator freeze. Reactivation before the
-- captured start clears this pause; at/after that boundary cancellation is final.
create function campuslink_private.event_lifecycle_on_club_status()
returns trigger language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; start_time timestamptz; at_time timestamptz:=clock_timestamp();
begin
  for e in select * from public.club_events where club_id=new.id and status='published' order by id for update loop
    perform campuslink_private.maintain_event_locked(e.id,at_time);
    select * into strict e from public.club_events where id=e.id;
    if e.status<>'published' then continue; end if;
    if tg_when='AFTER' and new.status in ('suspended','archived') and e.inactive_club_deadline is null then
      select starts_at into strict start_time from public.club_event_revisions where id=e.effective_revision_id;
      update public.club_events set inactive_club_deadline=greatest(start_time,at_time),version=version+1 where id=e.id;
      perform campuslink_private.lifecycle_audit(e,'club_paused','Club became inactive.',null,null,true);
      perform campuslink_private.lifecycle_notice(e.id,'club_paused','Club activity is paused. Existing attendance records are preserved.',at_time);
      perform campuslink_private.maintain_event_locked(e.id,at_time);
    elsif tg_when='BEFORE' and new.status='active' and e.inactive_club_deadline is not null then
      update public.club_events set inactive_club_deadline=null,version=version+1 where id=e.id;
      perform campuslink_private.lifecycle_audit(e,'club_resumed','Club reactivated before Event deadline.',null,null,true);
      perform campuslink_private.lifecycle_notice(e.id,'club_resumed','Club activity resumed.',at_time);
    end if;
  end loop;
  if tg_when='BEFORE' then return new; end if;
  return null;
end;
$$;
create trigger a_event_lifecycle_before_club_reactivation before update of status on public.clubs
  for each row when (old.status is distinct from new.status and new.status='active')
  execute function campuslink_private.event_lifecycle_on_club_status();
create trigger a_event_lifecycle_after_club_inactive after update of status on public.clubs
  for each row when (old.status is distinct from new.status and new.status in ('suspended','archived'))
  execute function campuslink_private.event_lifecycle_on_club_status();

-- Owner-only scheduler entry point: no JWT or service-role key is required.
create function campuslink_private.reconcile_event_lifecycle_batch(p_limit integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item record; processed integer:=0;
begin
  if p_limit is null or p_limit not between 1 and 50 then raise exception using errcode='22023',message='Choose a maintenance limit of 1–50.'; end if;
  for item in select e.id,e.club_id from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id
    where e.status='published' and (r.ends_at<=clock_timestamp() or campuslink_private.event_cancellation_due(e,clock_timestamp()) is not null)
    order by e.club_id,e.id limit p_limit loop
    perform 1 from public.clubs where id=item.club_id for update skip locked;
    if not found then continue; end if;
    perform 1 from public.club_events where id=item.id for update skip locked;
    if not found then continue; end if;
    perform campuslink_private.maintain_event_locked(item.id,clock_timestamp()); processed:=processed+1;
  end loop;
  return jsonb_build_object('processed',processed);
end;
$$;
create function public.reconcile_club_event_lifecycles(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator maintenance authorization required.'; end if;
  return campuslink_private.reconcile_event_lifecycle_batch(p_limit);
end;
$$;

-- Include already-inactive clubs at upgrade. Historical status records establish
-- the inactive interval; if none exist, use migration time rather than inventing
-- an earlier suspension. This creates no delivery service or scheduled job.
do $$
declare item record; e public.club_events%rowtype; since_time timestamptz; last_active timestamptz; start_time timestamptz;
begin
  for item in select v.id,v.club_id from public.club_events v join public.clubs c on c.id=v.club_id
    where v.status='published' and c.status in ('suspended','archived') order by v.club_id,v.id loop
    perform 1 from public.clubs where id=item.club_id for update;
    perform 1 from public.club_events where id=item.id for update;
    perform campuslink_private.maintain_event_locked(item.id,clock_timestamp());
    select * into strict e from public.club_events where id=item.id;
    if e.status<>'published' then continue; end if;
    select max(changed_at) into last_active from public.club_status_history where club_id=item.club_id and new_status='active';
    select min(changed_at) into since_time from public.club_status_history where club_id=item.club_id and new_status in ('suspended','archived')
      and (last_active is null or changed_at>last_active);
    select starts_at into strict start_time from public.club_event_revisions where id=e.effective_revision_id;
    update public.club_events set inactive_club_deadline=greatest(start_time,e.published_at,coalesce(since_time,clock_timestamp())),version=version+1 where id=e.id;
    perform campuslink_private.maintain_event_locked(e.id,clock_timestamp());
  end loop;
end;
$$;

create function public.get_club_event_lifecycle(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; c public.clubs%rowtype; privileged boolean;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found or not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Lifecycle access denied.'; end if;
  select * into strict c from public.clubs where id=e.club_id;
  privileged:=campuslink_private.is_platform_administrator();
  if not privileged and c.leader_id is distinct from auth.uid() then raise exception using errcode='42501',message='Lifecycle access denied.'; end if;
  return jsonb_build_object('event_id',e.id,'version',e.version,'club_status',c.status,
    'status',campuslink_private.event_participation_state(e.id,statement_timestamp()),'frozen_at',e.frozen_at,
    'freeze_deadline',e.freeze_cancellation_at,'inactive_club_deadline',e.inactive_club_deadline,
    'effective_cancelled_at',coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,statement_timestamp())),
    'arrangements',case when privileged or c.status='active' then
      (select to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision' from public.club_event_revisions r where id=e.effective_revision_id) end);
end;
$$;
create function public.get_club_event_revision_requests(p_event_id uuid default null,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=campuslink_private.is_platform_administrator();
begin
  if not campuslink_private.is_verified_student() or not (admin or exists(select 1 from public.club_events e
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
    'current',e.status='published' and e.version=q.expected_event_version and e.effective_revision_id=q.base_revision_id)
  from public.club_event_change_requests q join public.club_events e on e.id=q.event_id join public.club_event_revisions r on r.id=q.revision_id
  where (p_event_id is null or e.id=p_event_id)
  order by q.requested_at desc,q.id desc limit p_limit offset p_offset;
end;
$$;
create function public.get_club_event_cancellation_snapshot(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_verified_student() or not (campuslink_private.is_platform_administrator() or exists(
    select 1 from public.club_events e join public.clubs c on c.id=e.club_id where e.id=p_event_id and c.status='active' and c.leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Cancellation history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('category',h.category,'effective_at',h.effective_at,
    'name',coalesce(r.student_name_snapshot,i.recipient_name_snapshot,'Name unavailable'),
    'issuer_name',i.issuer_name_snapshot,'invitation_issued_at',i.issued_at,'invitation_expires_at',i.expires_at)
  from public.club_event_cancellation_cohort h left join public.club_event_registrations r on r.id=h.registration_id
    left join public.club_event_invitations i on i.id=h.invitation_id
  where h.event_id=p_event_id order by h.category,h.id limit p_limit offset p_offset;
end;
$$;
create function public.get_club_event_status_history(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then perform campuslink_private.event_participation_details(p_event_id); end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('status',h.status,'effective_at',h.effective_at,'notice',h.student_notice)
    from public.club_event_status_history h where h.event_id=p_event_id order by h.effective_at desc,h.id desc limit p_limit offset p_offset;
end;
$$;
create function public.get_my_club_event_notifications(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Student access denied.'; end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('notification_id',o.id,'event_id',o.event_id,'status',h.status,'notice',h.student_notice,
    'effective_at',h.effective_at,'event',campuslink_private.event_participation_details(o.event_id))
  from public.club_event_notification_outbox o join public.club_event_status_history h on h.id=o.status_history_id
  where o.recipient_id=auth.uid() order by o.created_at desc,o.id desc limit p_limit offset p_offset;
end;
$$;

-- Preserve Phase 4 privacy projection; extend effective cancellation timestamps.
create or replace function campuslink_private.event_participation_details(p_event_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare e public.club_events%rowtype; r public.club_event_revisions%rowtype; c public.clubs%rowtype;
  at_time timestamptz:=statement_timestamp(); organizer boolean; full_read boolean; affected boolean; live_essential boolean;
  historical_revision uuid; result jsonb;
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
  select * into strict c from public.clubs where id=e.club_id;
  organizer:=c.status='active' and campuslink_private.club_event_role_eligible(c.id,auth.uid(),at_time);
  full_read:=organizer or (c.status='active' and e.frozen_at is null
    and campuslink_private.event_participation_state(e.id,at_time)<>'cancelled'
    and campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time));
  affected:=exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=auth.uid())
    or exists(select 1 from public.club_event_invitations where event_id=e.id and recipient_id=auth.uid());
  if not full_read and not affected then raise exception using errcode='42501',message='Event access denied.'; end if;
  live_essential:=exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=auth.uid() and status='confirmed')
    or exists(select 1 from public.club_event_invitations i where i.event_id=e.id and i.recipient_id=auth.uid()
      and campuslink_private.event_invitation_valid(i,at_time));
  if not full_read and not live_essential then
    select h.revision_id into historical_revision from (
      select registered_revision_id revision_id,confirmed_at at_time,id from public.club_event_registrations
        where event_id=e.id and student_id=auth.uid() and registered_revision_id is not null
      union all select offered_revision_id,issued_at,id from public.club_event_invitations
        where event_id=e.id and recipient_id=auth.uid()
    ) h order by h.at_time desc,h.id desc limit 1;
    if historical_revision is null then
      return jsonb_build_object('event_id',e.id,'club_id',c.id,'club_name',c.name,'title','Your previous event',
        'status',campuslink_private.event_participation_state(e.id,at_time),'essential_only',true,'historical_details_unavailable',true);
    end if;
    select * into strict r from public.club_event_revisions where id=historical_revision;
  end if;
  result:=jsonb_build_object('event_id',e.id,'club_id',c.id,'club_name',c.name,'title',r.title,
    'starts_at',r.starts_at,'ends_at',r.ends_at,'location',coalesce(r.external_location,(select name from public.club_event_venues where id=r.venue_id)),
    'fee_myr',r.fee_myr,'status',campuslink_private.event_participation_state(e.id,at_time),'club_status',c.status,
    'frozen_at',e.frozen_at,'effective_cancelled_at',coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,at_time)),
    'essential_only',not full_read);
  if full_read then result:=result||jsonb_build_object('description',r.description,'audience',r.audience,
    'registration_mode',r.registration_mode,'capacity',r.capacity,'occupied',campuslink_private.event_occupied(e.id,at_time)); end if;
  return result;
end;
$$;

revoke all on function campuslink_private.event_cancellation_due(public.club_events,timestamptz),
  campuslink_private.lifecycle_audit(public.club_events,text,text,jsonb,jsonb,boolean),
  campuslink_private.lifecycle_notice(uuid,text,text,timestamptz),campuslink_private.cancel_event_locked(uuid,timestamptz,text,text,boolean),
  campuslink_private.maintain_event_locked(uuid,timestamptz),campuslink_private.validate_lifecycle_text(text),
  campuslink_private.reconcile_event_lifecycle_batch(integer),
  campuslink_private.require_lifecycle_actor(public.club_events,boolean,bigint),
  campuslink_private.lifecycle_ticket(public.club_events,text,uuid,timestamptz,text),campuslink_private.event_lifecycle_on_club_status()
  from public,anon,authenticated,service_role;
revoke all on function public.freeze_club_event(uuid,bigint,text,text),public.unfreeze_club_event(uuid,bigint,text,text),
  public.cancel_published_club_event(uuid,bigint,text,text),
  public.revise_published_club_event(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text),
  public.review_club_event_revision(uuid,bigint,text,text,text,boolean,boolean),public.reconcile_club_event_lifecycles(integer),
  public.get_club_event_lifecycle(uuid),public.get_club_event_revision_requests(uuid,integer,integer),
  public.get_club_event_cancellation_snapshot(uuid,integer,integer),public.get_club_event_status_history(uuid,integer,integer),
  public.get_my_club_event_notifications(integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.freeze_club_event(uuid,bigint,text,text),public.unfreeze_club_event(uuid,bigint,text,text),
  public.cancel_published_club_event(uuid,bigint,text,text),
  public.revise_published_club_event(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text),
  public.review_club_event_revision(uuid,bigint,text,text,text,boolean,boolean),public.reconcile_club_event_lifecycles(integer),
  public.get_club_event_lifecycle(uuid),public.get_club_event_revision_requests(uuid,integer,integer),
  public.get_club_event_cancellation_snapshot(uuid,integer,integer),public.get_club_event_status_history(uuid,integer,integer),
  public.get_my_club_event_notifications(integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
