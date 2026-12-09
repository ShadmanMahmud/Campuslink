begin;

set local lock_timeout = '5s';

create table public.club_officer_appointments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  student_id uuid not null,
  membership_term_id uuid not null,
  appointed_by uuid not null,
  title text not null check (char_length(title) <= 100 and title ~ '[^[:space:]]'),
  manage_invitations boolean not null default false,
  manage_members boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'dismissed')),
  appointed_at timestamptz not null default clock_timestamp(),
  accepted_at timestamptz,
  closed_at timestamptz,
  foreign key (membership_term_id, club_id, student_id)
    references public.club_membership_terms(id, club_id, student_id),
  check (student_id <> appointed_by),
  check ((status in ('pending', 'accepted')) = (closed_at is null)),
  check (status <> 'accepted' or accepted_at is not null),
  check (accepted_at is null or status in ('accepted', 'dismissed')),
  check (accepted_at is null or accepted_at >= appointed_at),
  check (closed_at is null or closed_at >= coalesce(accepted_at, appointed_at))
);

create unique index club_officer_one_open_appointment
  on public.club_officer_appointments(club_id, student_id)
  where status in ('pending', 'accepted');

create table public.club_officer_appointment_audit (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.club_officer_appointments(id),
  actor_id uuid,
  event_type text not null check (event_type in (
    'appointed', 'accepted', 'declined', 'permissions_changed', 'dismissed', 'membership_ended', 'leadership_changed'
  )),
  manage_invitations boolean not null,
  manage_members boolean not null,
  recorded_at timestamptz not null default clock_timestamp(),
  check (actor_id is not null or event_type in ('leadership_changed', 'membership_ended'))
);
create index club_officer_audit_appointment
  on public.club_officer_appointment_audit(appointment_id, recorded_at, id);

alter table public.club_officer_appointments enable row level security;
alter table public.club_officer_appointment_audit enable row level security;
revoke all on public.club_officer_appointments, public.club_officer_appointment_audit
  from public, anon, authenticated, service_role;

alter table public.club_rejoin_restrictions add column imposed_by uuid;
revoke select on public.club_rejoin_restrictions from authenticated;
grant select (club_id, student_id) on public.club_rejoin_restrictions to authenticated;
-- Recover attribution from the latest recorded removal where available.
update public.club_rejoin_restrictions as restriction
set imposed_by = (
  select action.actor_id from public.club_membership_action_history as action
  where action.club_id = restriction.club_id and action.student_id = restriction.student_id
    and action.action = 'removed'
  order by action.recorded_at desc, action.id desc limit 1
);

-- Follow only uninterrupted early renewals. A later rejoin does not restore powers.
create function campuslink_private.officer_membership_current(
  p_club_id uuid, p_student_id uuid, p_term_id uuid, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  with recursive continuous_terms(id, started_at) as (
    select term.id, term.started_at
    from public.club_membership_terms as term
    where term.club_id = p_club_id and term.student_id = p_student_id
      and term.started_at <= p_at
      and (term.ended_at is null or term.ended_at > p_at)
      and (term.expires_at is null or term.expires_at > p_at)
    union
    select prior.id, prior.started_at
    from public.club_membership_terms as prior
    join continuous_terms as successor on prior.ended_at = successor.started_at
    where prior.club_id = p_club_id and prior.student_id = p_student_id
      and prior.end_reason = 'renewed' and prior.started_at < successor.started_at
  )
  select exists (select 1 from continuous_terms where id = p_term_id)
    and not exists (
      select 1 from public.club_rejoin_restrictions
      where club_id = p_club_id and student_id = p_student_id
    );
$$;

create function campuslink_private.has_club_management_permission(
  p_club_id uuid, p_actor uuid, p_permission text, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select campuslink_private.is_verified_student(p_actor)
    and exists (
      select 1 from public.clubs as club
      where club.id = p_club_id and club.status = 'active' and club.leader_id is not null
        and p_permission in ('manage_invitations', 'manage_members', 'post_public', 'post_club', 'post_officers')
        and (club.leader_id = p_actor or exists (
          select 1 from public.club_officer_appointments as officer
          where officer.club_id = club.id and officer.student_id = p_actor
            and officer.status = 'accepted'
            and campuslink_private.officer_membership_current(club.id, p_actor, officer.membership_term_id, p_at)
            and case p_permission
              when 'manage_invitations' then officer.manage_invitations or officer.manage_members
              when 'manage_members' then officer.manage_members
              else true
            end
        ))
    );
$$;

-- Selective invalidation preserves invitations issued by other actors.
-- A system action has no Auth user. Record it explicitly rather than inventing one.
alter table public.club_membership_invitations
  add column cancelled_by_system boolean not null default false;

do $$
declare
  cancellation_constraint text;
begin
  select constraint_record.conname into strict cancellation_constraint
  from pg_catalog.pg_constraint as constraint_record
  where constraint_record.conrelid = 'public.club_membership_invitations'::regclass
    and constraint_record.contype = 'c'
    and pg_catalog.pg_get_constraintdef(constraint_record.oid) like '%cancelled_by%'
    and pg_catalog.pg_get_constraintdef(constraint_record.oid) like '%cancellation_reason%';
  execute format('alter table public.club_membership_invitations drop constraint %I', cancellation_constraint);
end;
$$;

alter table public.club_membership_invitations
  add constraint membership_invitation_cancellation_actor check (
    (status = 'cancelled'
      and ((cancelled_by is not null and not cancelled_by_system)
        or (cancelled_by is null and cancelled_by_system))
      and cancellation_reason is not null
      and cancellation_reason ~ '[^[:space:]]' and char_length(cancellation_reason) <= 1000)
    or (status <> 'cancelled' and cancelled_by is null
      and not cancelled_by_system and cancellation_reason is null)
  );

create or replace function campuslink_private.invalidate_club_invitations(
  p_club_id uuid, p_recipient_id uuid, p_renewal_term_id uuid, p_actor uuid, p_reason text
)
returns void
language sql security invoker set search_path = ''
as $$
  with decision as materialized (select clock_timestamp() as at_time)
  update public.club_membership_invitations as invitation
  set status = case when invitation.expires_at <= decision.at_time then 'expired' else 'cancelled' end,
      decided_at = greatest(decision.at_time, invitation.issued_at),
      cancelled_by = case when invitation.expires_at > decision.at_time then p_actor end,
      cancelled_by_system = invitation.expires_at > decision.at_time and p_actor is null,
      cancellation_reason = case when invitation.expires_at > decision.at_time then p_reason end
  from decision
  where invitation.club_id = p_club_id and invitation.status = 'pending'
    and (p_recipient_id is null or invitation.recipient_id = p_recipient_id)
    and (p_renewal_term_id is null or invitation.renewal_term_id = p_renewal_term_id);
$$;

create function campuslink_private.invalidate_officer_membership_offers(
  p_club_id uuid, p_officer_id uuid, p_actor uuid
)
returns void
language sql security invoker set search_path = ''
as $$
  with decision as materialized (select clock_timestamp() as at_time)
  update public.club_membership_invitations as invitation
  set status = case when invitation.expires_at <= decision.at_time then 'expired' else 'cancelled' end,
      decided_at = greatest(decision.at_time, invitation.issued_at),
      cancelled_by = case when invitation.expires_at > decision.at_time then p_actor end,
      cancelled_by_system = invitation.expires_at > decision.at_time and p_actor is null,
      cancellation_reason = case when invitation.expires_at > decision.at_time then 'Issuer lost invitation authority.' end
  from decision
  where invitation.club_id = p_club_id and invitation.issuer_id = p_officer_id
    and invitation.status = 'pending';
$$;

create function campuslink_private.record_club_officer_event(
  p_appointment public.club_officer_appointments, p_event text
)
returns void
language sql security invoker set search_path = ''
as $$
  insert into public.club_officer_appointment_audit (
    appointment_id, actor_id, event_type, manage_invitations, manage_members
  )
  values (p_appointment.id, auth.uid(), p_event, p_appointment.manage_invitations, p_appointment.manage_members);
$$;

create function public.appoint_club_officer(
  p_club_id uuid, p_student_id uuid, p_title text, p_manage_invitations boolean, p_manage_members boolean
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  leader uuid;
  term_id uuid;
  appointment public.club_officer_appointments%rowtype;
  action_at timestamptz;
begin
  leader := campuslink_private.lock_club_for_membership(p_club_id, true, true);
  action_at := clock_timestamp();
  if p_student_id is null or p_student_id = leader
    or not campuslink_private.is_verified_student(p_student_id)
    or exists (select 1 from public.club_rejoin_restrictions
      where club_id = p_club_id and student_id = p_student_id) then
    raise exception using errcode = '22023', message = 'Select an eligible club member.';
  end if;
  select term.id into term_id from public.club_membership_terms as term
  where term.club_id = p_club_id and term.student_id = p_student_id
    and term.started_at <= action_at and (term.ended_at is null or term.ended_at > action_at)
    and (term.expires_at is null or term.expires_at > action_at)
  order by term.started_at desc, term.id desc limit 1;
  if not found then
    raise exception using errcode = '22023', message = 'Select an eligible club member.';
  end if;

  -- Release an expired appointment slot without reviving the old appointment.
  update public.club_officer_appointments as officer
  set status = 'dismissed', closed_at = greatest(action_at, officer.appointed_at, officer.accepted_at)
  where club_id = p_club_id and student_id = p_student_id and status in ('pending', 'accepted')
    and not campuslink_private.officer_membership_current(p_club_id, p_student_id, officer.membership_term_id, action_at)
  returning officer.* into appointment;
  if found then
    perform campuslink_private.record_club_officer_event(appointment, 'membership_ended');
    perform campuslink_private.invalidate_officer_membership_offers(p_club_id, p_student_id, auth.uid());
  end if;

  insert into public.club_officer_appointments (
    club_id, student_id, membership_term_id, appointed_by, title, manage_invitations, manage_members
  )
  values (p_club_id, p_student_id, term_id, auth.uid(), btrim(p_title), p_manage_invitations, p_manage_members)
  returning * into appointment;
  perform campuslink_private.record_club_officer_event(appointment, 'appointed');
  return appointment.id;
end;
$$;

create function public.respond_to_club_officer_appointment(p_appointment_id uuid, p_response text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target_club uuid;
  leader uuid;
  appointment public.club_officer_appointments%rowtype;
  action_at timestamptz;
begin
  if p_response is null or p_response not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Choose accept or decline.';
  end if;
  select club_id into target_club from public.club_officer_appointments
  where id = p_appointment_id and student_id = actor;
  if not found then
    raise exception using errcode = '42501', message = 'Officer appointment access denied.';
  end if;
  leader := campuslink_private.lock_club_for_membership(target_club, false, p_response = 'accept');
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Officer appointment access denied.';
  end if;
  select * into strict appointment from public.club_officer_appointments where id = p_appointment_id for update;
  if appointment.status <> 'pending' then return appointment.status; end if;
  action_at := greatest(clock_timestamp(), appointment.appointed_at);
  if p_response = 'accept' and (
    leader is null or leader = actor or leader <> appointment.appointed_by
    or not campuslink_private.officer_membership_current(target_club, actor, appointment.membership_term_id, action_at)
  ) then
    raise exception using errcode = 'PT422', message = 'This officer appointment is no longer eligible for acceptance.';
  end if;
  update public.club_officer_appointments
  set status = case when p_response = 'accept' then 'accepted' else 'declined' end,
      accepted_at = case when p_response = 'accept' then action_at end,
      closed_at = case when p_response = 'decline' then action_at end
  where id = p_appointment_id returning * into appointment;
  perform campuslink_private.record_club_officer_event(appointment, appointment.status);
  return appointment.status;
end;
$$;

create function public.set_club_officer_permissions(
  p_club_id uuid, p_appointment_id uuid, p_manage_invitations boolean, p_manage_members boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  appointment public.club_officer_appointments%rowtype;
  could_invite boolean;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, true, true);
  select * into appointment from public.club_officer_appointments
  where id = p_appointment_id and club_id = p_club_id and status = 'accepted' for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Accepted officer appointment not found.';
  end if;
  if (appointment.manage_invitations, appointment.manage_members) is not distinct from
    (p_manage_invitations, p_manage_members) then return; end if;
  could_invite := appointment.manage_invitations or appointment.manage_members;
  update public.club_officer_appointments
  set manage_invitations = p_manage_invitations, manage_members = p_manage_members
  where id = p_appointment_id returning * into appointment;
  perform campuslink_private.record_club_officer_event(appointment, 'permissions_changed');
  if could_invite and not (p_manage_invitations or p_manage_members) then
    perform campuslink_private.invalidate_officer_membership_offers(p_club_id, appointment.student_id, auth.uid());
  end if;
end;
$$;

create function public.dismiss_club_officer(p_club_id uuid, p_appointment_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  appointment public.club_officer_appointments%rowtype;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, true, true);
  update public.club_officer_appointments
  set status = 'dismissed', closed_at = greatest(clock_timestamp(), appointed_at, accepted_at)
  where id = p_appointment_id and club_id = p_club_id and status in ('pending', 'accepted')
  returning * into appointment;
  if not found then
    raise exception using errcode = 'P0002', message = 'Open officer appointment not found.';
  end if;
  perform campuslink_private.record_club_officer_event(appointment, 'dismissed');
  perform campuslink_private.invalidate_officer_membership_offers(p_club_id, appointment.student_id, auth.uid());
end;
$$;

create function campuslink_private.dismiss_officer_after_membership_ends()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  appointment public.club_officer_appointments%rowtype;
begin
  -- System writers must lock the club before updating its membership terms.
  -- Ordinary RPCs already follow that order.
  update public.club_officer_appointments
  set status = 'dismissed', closed_at = greatest(clock_timestamp(), appointed_at, accepted_at)
  where club_id = new.club_id and student_id = new.student_id and status in ('pending', 'accepted')
    and (new.end_reason in ('left', 'removed') or not campuslink_private.officer_membership_current(
      new.club_id, new.student_id, membership_term_id, clock_timestamp()
    ))
  returning * into appointment;
  if found then
    perform campuslink_private.record_club_officer_event(appointment, 'membership_ended');
    perform campuslink_private.invalidate_officer_membership_offers(new.club_id, new.student_id, auth.uid());
  end if;
  return new;
end;
$$;

create trigger dismiss_officer_after_membership_ends
  after update of end_reason on public.club_membership_terms
  for each row when (new.end_reason in ('left', 'removed', 'expired') and old.end_reason is distinct from new.end_reason)
  execute function campuslink_private.dismiss_officer_after_membership_ends();

-- Pending appointments were offered by the previous leader. Accepted officers
-- are paused by the permission helper during a vacancy.
create function campuslink_private.dismiss_pending_officers_after_leadership_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  appointment public.club_officer_appointments%rowtype;
begin
  for appointment in
    update public.club_officer_appointments
    set status = 'dismissed', closed_at = greatest(clock_timestamp(), appointed_at, accepted_at)
    where club_id = new.id and (status = 'pending' or (status = 'accepted' and student_id = new.leader_id))
    returning *
  loop
    insert into public.club_officer_appointment_audit (
      appointment_id, actor_id, event_type, manage_invitations, manage_members
    )
    values (appointment.id, auth.uid(), 'leadership_changed', appointment.manage_invitations, appointment.manage_members);
  end loop;
  return new;
end;
$$;

create trigger dismiss_pending_officers_after_leadership_change
  after update of leader_id on public.clubs
  for each row when (old.leader_id is distinct from new.leader_id)
  execute function campuslink_private.dismiss_pending_officers_after_leadership_change();

create function public.get_my_club_officer_permissions(p_club_id uuid)
returns table (manage_invitations boolean, manage_members boolean, can_post boolean)
language sql stable security definer set search_path = ''
as $$
  select
    campuslink_private.has_club_management_permission(p_club_id, auth.uid(), 'manage_invitations', statement_timestamp()),
    campuslink_private.has_club_management_permission(p_club_id, auth.uid(), 'manage_members', statement_timestamp()),
    campuslink_private.has_club_management_permission(p_club_id, auth.uid(), 'post_public', statement_timestamp());
$$;

create function public.get_my_club_officer_appointments(p_limit integer default 20, p_offset integer default 0)
returns table (
  appointment_id uuid, club_id uuid, club_name text, title text, status text,
  manage_invitations boolean, manage_members boolean, appointed_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select officer.id, officer.club_id, club.name, officer.title, officer.status,
    officer.manage_invitations, officer.manage_members, officer.appointed_at
  from public.club_officer_appointments as officer
  join public.clubs as club on club.id = officer.club_id
  where officer.student_id = auth.uid() and campuslink_private.is_verified_student()
  order by officer.appointed_at desc, officer.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke execute on function campuslink_private.officer_membership_current(uuid, uuid, uuid, timestamptz),
  campuslink_private.has_club_management_permission(uuid, uuid, text, timestamptz),
  campuslink_private.invalidate_officer_membership_offers(uuid, uuid, uuid),
  campuslink_private.record_club_officer_event(public.club_officer_appointments, text),
  campuslink_private.dismiss_officer_after_membership_ends(),
  campuslink_private.dismiss_pending_officers_after_leadership_change(),
  public.appoint_club_officer(uuid, uuid, text, boolean, boolean),
  public.respond_to_club_officer_appointment(uuid, text),
  public.set_club_officer_permissions(uuid, uuid, boolean, boolean),
  public.dismiss_club_officer(uuid, uuid),
  public.get_my_club_officer_permissions(uuid), public.get_my_club_officer_appointments(integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function public.appoint_club_officer(uuid, uuid, text, boolean, boolean),
  public.respond_to_club_officer_appointment(uuid, text),
  public.set_club_officer_permissions(uuid, uuid, boolean, boolean),
  public.dismiss_club_officer(uuid, uuid),
  public.get_my_club_officer_permissions(uuid), public.get_my_club_officer_appointments(integer, integer)
  to authenticated;

notify pgrst, 'reload schema';
commit;
