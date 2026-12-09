begin;

create or replace function campuslink_private.require_club_invitation_authority(p_club_id uuid)
returns void
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not campuslink_private.has_club_management_permission(
    p_club_id, auth.uid(), 'manage_invitations', clock_timestamp()
  ) or not exists (
    select 1 from public.club_membership_settings
    where club_id = p_club_id and mode = 'restricted'
  ) then
    raise exception using errcode = '42501', message = 'Membership invitation access denied.';
  end if;
end;
$$;

create or replace function public.respond_to_club_membership_invitation(
  p_invitation_id uuid, p_response text
)
returns table (invitation_status text, membership_term_id uuid, already_accepted boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient uuid := auth.uid();
  target_club uuid;
  current_leader uuid;
  invitation public.club_membership_invitations%rowtype;
  latest_term public.club_membership_terms%rowtype;
  decision_time timestamptz;
  term_start timestamptz;
  term_end timestamptz;
  new_term_id uuid;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;
  if p_response is null or p_response not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Choose accept or decline.';
  end if;

  -- Discover the club without taking an invitation lock first.
  select i.club_id into target_club
  from public.club_membership_invitations as i
  where i.id = p_invitation_id and i.recipient_id = recipient;
  if not found then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;

  current_leader := campuslink_private.lock_club_for_membership(target_club, false, false);

  select i.* into invitation
  from public.club_membership_invitations as i
  where i.id = p_invitation_id and i.club_id = target_club and i.recipient_id = recipient
  for update;
  if not found or not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;

  if invitation.status = 'accepted' and p_response = 'accept' then
    return query select 'accepted'::text, (
      select term.id from public.club_membership_terms as term
      where term.source_invitation_id = invitation.id
    ), true;
    return;
  end if;

  if invitation.status <> 'pending' then
    raise exception using errcode = 'PT409', message = 'This invitation is no longer pending.';
  end if;

  decision_time := greatest(clock_timestamp(), invitation.issued_at);
  if invitation.expires_at <= decision_time then
    update public.club_membership_invitations
    set status = 'expired', decided_at = decision_time where id = invitation.id;
    return query select 'expired'::text, null::uuid, false;
    return;
  end if;

  if p_response = 'decline' then
    update public.club_membership_invitations
    set status = 'declined', decided_at = decision_time where id = invitation.id;
    return query select 'declined'::text, null::uuid, false;
    return;
  end if;

  if not exists (
    select 1
    from public.clubs as club
    join public.club_membership_settings as settings on settings.club_id = club.id
    where club.id = target_club and club.status = 'active' and settings.mode = 'restricted'
  ) or not campuslink_private.has_club_management_permission(target_club, invitation.issuer_id, 'manage_invitations', decision_time)
    or current_leader = recipient
    or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = target_club and restriction.student_id = recipient
    ) then
    raise exception using errcode = 'PT422', message = 'This invitation is no longer eligible for acceptance.';
  end if;

  -- Other membership writers are serialized by the club lock. The latest
  -- term is also locked before it can be closed for renewal.
  select term.* into latest_term
  from public.club_membership_terms as term
  where term.club_id = target_club and term.student_id = recipient
    and (term.ended_at is null or term.ended_at >= term.started_at)
  order by term.started_at desc, term.id desc
  limit 1 for update;

  term_start := decision_time;
  if invitation.purpose = 'renew' then
    if latest_term.id is distinct from invitation.renewal_term_id
      or latest_term.expires_at is null or latest_term.started_at > decision_time
      or (latest_term.ended_at is not null and (
        latest_term.end_reason is distinct from 'expired'
        or latest_term.expires_at > decision_time
      )) then
      raise exception using errcode = 'PT409', message = 'This membership term can no longer be renewed. Request a fresh invitation.';
    end if;
    term_start := greatest(decision_time, latest_term.expires_at);
  end if;

  -- An effective or scheduled term must end by the new start boundary.
  if exists (
    select 1 from public.club_membership_terms as term
    where term.club_id = target_club and term.student_id = recipient
      and (term.ended_at is null or term.ended_at > greatest(term.started_at, term_start))
      and (term.expires_at is null or term.expires_at > term_start)
  ) then
    raise exception using errcode = 'PT409', message = 'A current or scheduled membership conflicts with this invitation.';
  end if;

  -- Keep the Kuala Lumpur local time and clamp to the target month's last
  -- day when the original day is absent (31 January + one month → 28/29 February).
  term_end := ((term_start at time zone 'Asia/Kuala_Lumpur')
    + make_interval(months => invitation.duration_months)) at time zone 'Asia/Kuala_Lumpur';

  update public.club_membership_terms
  set ended_at = expires_at,
      end_reason = case when expires_at > decision_time then 'renewed' else 'expired' end
  where club_id = target_club and student_id = recipient
    and ended_at is null and expires_at <= term_start;

  -- Duration determines the term dates. The immutable invitation stores
  -- the offered fee, available through the unique source reference.
  insert into public.club_membership_terms (
    club_id, student_id, started_at, expires_at, source_invitation_id
  )
  values (target_club, recipient, term_start, term_end, invitation.id)
  returning id into new_term_id;

  update public.club_membership_invitations
  set status = 'accepted', decided_at = decision_time where id = invitation.id;

  return query select 'accepted'::text, new_term_id, false;
end;
$$;

create or replace function public.cancel_club_membership_invitation(p_invitation_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target_club uuid;
  current_leader uuid;
  invitation public.club_membership_invitations%rowtype;
  reason text := btrim(p_reason);
  decision_time timestamptz;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;

  select i.club_id into target_club
  from public.club_membership_invitations as i
  join public.clubs as club on club.id = i.club_id
  where i.id = p_invitation_id and (
    club.leader_id = actor or (
      i.issuer_id = actor
      and campuslink_private.has_club_management_permission(club.id, actor, 'manage_invitations', clock_timestamp())
    )
  );
  if not found then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;

  current_leader := campuslink_private.lock_club_for_membership(target_club, false, false);
  select i.* into invitation
  from public.club_membership_invitations as i
  where i.id = p_invitation_id and i.club_id = target_club for update;

  -- Preserve current leader cancellation in an inactive club.
  if not campuslink_private.is_verified_student() or (
    current_leader is distinct from actor and (
      invitation.issuer_id is distinct from actor
      or not campuslink_private.has_club_management_permission(target_club, actor, 'manage_invitations', clock_timestamp())
    )
  ) then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;
  if invitation.status is distinct from 'pending' then
    raise exception using errcode = 'PT409', message = 'This invitation is no longer pending.';
  end if;

  decision_time := greatest(clock_timestamp(), invitation.issued_at);
  if invitation.expires_at <= decision_time then
    update public.club_membership_invitations
    set status = 'expired', decided_at = decision_time where id = invitation.id;
    return 'expired';
  end if;

  if reason is null or char_length(reason) > 1000 or reason !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide a cancellation reason of 1 to 1000 characters.';
  end if;

  update public.club_membership_invitations
  set status = 'cancelled', decided_at = decision_time,
      cancelled_by = actor, cancellation_reason = reason
  where id = invitation.id;

  return 'cancelled';
end;
$$;

create or replace function campuslink_private.club_directory_members(p_club_id uuid)
returns table (member_uuid uuid, position_label text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  leader_uuid uuid;
begin
  if not campuslink_private.is_active_club_member(p_club_id) then
    raise exception using errcode = '42501', message = 'Club member directory access denied.';
  end if;

  select club.leader_id into leader_uuid
  from public.clubs as club
  where club.id = p_club_id and club.status = 'active';

  if not found then
    raise exception using errcode = '42501', message = 'Club member directory access denied.';
  end if;

  return query
  select member.id, case when member.id = leader_uuid then 'Club Leader'
    else coalesce((
      select officer.title from public.club_officer_appointments as officer
      where officer.club_id = p_club_id and officer.student_id = member.id
        and officer.status = 'accepted'
        and campuslink_private.officer_membership_current(
          p_club_id, member.id, officer.membership_term_id, statement_timestamp()
        )
    ), 'Member') end
  from (
    select leader_uuid as id
    union
    select term.student_id
    from public.club_membership_terms as term
    where term.club_id = p_club_id
      and term.started_at <= statement_timestamp()
      and (term.ended_at is null or term.ended_at > statement_timestamp())
      and (term.expires_at is null or term.expires_at > statement_timestamp())
  ) as member
  where campuslink_private.is_verified_student(member.id)
    and not exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = p_club_id and restriction.student_id = member.id
    );
end;
$$;

create or replace function public.search_club_members(
  p_club_id uuid, p_search text, p_mode text default 'name'
)
returns table (member_uuid uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term text := lower(regexp_replace(p_search, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
begin
  if p_mode = 'student_id' and not campuslink_private.has_club_management_permission(
    p_club_id, auth.uid(), 'manage_members', statement_timestamp()
  ) then
    raise exception using errcode = '42501', message = 'Club member search access denied.';
  end if;
  if p_mode = 'name' and char_length(term) between 3 and 120 then
    return query
    select member.member_uuid, btrim(profile.full_name), member.position_label
    from campuslink_private.club_directory_members(p_club_id) as member
    join public.profiles as profile on profile.id = member.member_uuid
    where strpos(lower(profile.full_name), term) > 0
    order by lower(btrim(profile.full_name)), member.member_uuid
    limit 15;
  elsif p_mode = 'student_id' and char_length(term) between 1 and 120 then
    return query
    with matches as materialized (
      select member.member_uuid, nullif(btrim(profile.full_name), '') as name, member.position_label
      from campuslink_private.club_directory_members(p_club_id) as member
      join public.profiles as profile on profile.id = member.member_uuid
      where lower(regexp_replace(profile.student_id, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = term
      limit 2
    )
    select candidate.member_uuid, candidate.name, candidate.position_label
    from matches as candidate
    where (select count(*) from matches) = 1;
  else
    raise exception using errcode = '22023', message = 'Invalid member search parameters.';
  end if;
end;
$$;

create function public.get_club_pending_invitation_offers_with_issuer(
  p_club_id uuid, p_limit integer default 21, p_offset integer default 0
)
returns table (
  invitation_id uuid, recipient_name text, purpose text, duration_months integer,
  expires_at timestamptz, milliseconds_until_expiry double precision, issuer_name text, can_cancel boolean
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  return query
  select invitation.id, nullif(btrim(profile.full_name), ''), invitation.purpose,
    invitation.duration_months, invitation.expires_at,
    (extract(epoch from (invitation.expires_at - statement_timestamp())) * 1000)::double precision,
    nullif(btrim(issuer.full_name), ''),
    invitation.issuer_id = auth.uid() or club.leader_id = auth.uid()
  from public.club_membership_invitations as invitation
  left join public.profiles as profile on profile.id = invitation.recipient_id
  left join public.profiles as issuer on issuer.id = invitation.issuer_id
  join public.clubs as club on club.id = invitation.club_id
  where invitation.club_id = p_club_id and invitation.status = 'pending'
    and invitation.expires_at > statement_timestamp()
  order by invitation.issued_at desc, invitation.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.remove_club_member(p_club_id uuid, p_student_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  leader uuid;
  removed_at timestamptz;
begin
  leader := campuslink_private.lock_club_for_membership(p_club_id, false, true);
  removed_at := clock_timestamp();
  if not campuslink_private.has_club_management_permission(p_club_id, actor, 'manage_members', removed_at) then
    raise exception using errcode = '42501', message = 'Club member removal access denied.';
  end if;
  if p_student_id = leader or (actor <> leader and (
    p_student_id = actor or exists (
      select 1 from public.club_officer_appointments as officer
      where officer.club_id = p_club_id and officer.student_id = p_student_id and officer.status = 'accepted'
        and campuslink_private.officer_membership_current(p_club_id, p_student_id, officer.membership_term_id, removed_at)
    )
  )) then
    raise exception using errcode = 'PT422', message = 'The requested member cannot be removed by this actor.';
  end if;

  update public.club_membership_terms
  set ended_at = removed_at, end_reason = 'removed'
  where club_id = p_club_id and student_id = p_student_id
    and (ended_at is null or ended_at > removed_at)
    and (expires_at is null or expires_at > removed_at);
  if not found then
    raise exception using errcode = 'P0002', message = 'No active membership was found for this club.';
  end if;

  insert into public.club_rejoin_restrictions (club_id, student_id, imposed_by)
  values (p_club_id, p_student_id, actor);

  insert into public.club_membership_action_history (club_id, student_id, actor_id, action, recorded_at)
  values (p_club_id, p_student_id, actor, 'removed', removed_at);
end;
$$;

create or replace function public.lift_club_rejoin_restriction(p_club_id uuid, p_student_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  leader uuid;
begin
  leader := campuslink_private.lock_club_for_membership(p_club_id, false, true);
  if not campuslink_private.has_club_management_permission(p_club_id, actor, 'manage_members', clock_timestamp()) then
    raise exception using errcode = '42501', message = 'Club restriction access denied.';
  end if;

  delete from public.club_rejoin_restrictions
  where club_id = p_club_id and student_id = p_student_id and (leader = actor or imposed_by = actor);
  if found then
    insert into public.club_membership_action_history (club_id, student_id, actor_id, action)
    values (p_club_id, p_student_id, actor, 'restriction_lifted');
  elsif exists (select 1 from public.club_rejoin_restrictions where club_id = p_club_id and student_id = p_student_id) then
    raise exception using errcode = '42501', message = 'Only the leader or the officer who imposed this restriction can lift it.';
  end if;
end;
$$;

create function public.get_club_rejoin_restrictions_with_actor(
  p_club_id uuid, p_limit integer, p_offset integer
)
returns table (student_uuid uuid, full_name text, imposed_by_name text, can_lift boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not campuslink_private.has_club_management_permission(
    p_club_id, auth.uid(), 'manage_members', statement_timestamp()
  ) then
    raise exception using errcode = '42501', message = 'Club restriction access denied.';
  end if;

  return query
  select restriction.student_id, nullif(btrim(profile.full_name), ''),
    nullif(btrim(actor.full_name), ''),
    club.leader_id = auth.uid() or restriction.imposed_by is not distinct from auth.uid()
  from public.club_rejoin_restrictions as restriction
  left join public.profiles as profile on profile.id = restriction.student_id
  left join public.profiles as actor on actor.id = restriction.imposed_by
  join public.clubs as club on club.id = restriction.club_id
  where restriction.club_id = p_club_id
  order by lower(nullif(btrim(profile.full_name), '')) nulls last, restriction.student_id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.get_club_invitation_eligibility(
  p_club_id uuid, p_recipient_id uuid
)
returns table (membership_status text, purpose text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  checked_at timestamptz := statement_timestamp();
  latest_term public.club_membership_terms%rowtype;
  is_current boolean;
  can_renew boolean;
begin
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  if p_recipient_id is null or p_recipient_id = auth.uid()
    or exists (select 1 from public.clubs where id = p_club_id and leader_id = p_recipient_id)
    or not campuslink_private.is_verified_student(p_recipient_id)
    or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = p_club_id and restriction.student_id = p_recipient_id
    ) then
    return query select 'not_eligible'::text, null::text;
    return;
  end if;

  if exists (
    select 1 from public.club_membership_invitations as invitation
    where invitation.club_id = p_club_id and invitation.recipient_id = p_recipient_id
      and invitation.status = 'pending' and invitation.expires_at > checked_at
  ) then
    return query select 'pending'::text, null::text;
    return;
  end if;

  if exists (
    select 1 from public.club_membership_terms as term
    where term.club_id = p_club_id and term.student_id = p_recipient_id
      and term.started_at > checked_at and term.ended_at is null
  ) then
    return query select 'scheduled'::text, null::text;
    return;
  end if;

  select exists (
    select 1 from public.club_membership_terms as term
    where term.club_id = p_club_id and term.student_id = p_recipient_id
      and term.started_at <= checked_at
      and (term.ended_at is null or term.ended_at > checked_at)
      and (term.expires_at is null or term.expires_at > checked_at)
  ) into is_current;

  -- Match issuance's renewal candidate and validation exactly.
  select term.* into latest_term
  from public.club_membership_terms as term
  where term.club_id = p_club_id and term.student_id = p_recipient_id
    and (term.ended_at is null or term.ended_at >= term.started_at)
  order by term.started_at desc, term.id desc
  limit 1;

  can_renew := found and latest_term.expires_at is not null
    and latest_term.started_at <= checked_at
    and (latest_term.ended_at is null or (
      latest_term.end_reason = 'expired' and latest_term.expires_at <= checked_at
    ));

  if is_current then
    return query select 'current'::text, case when can_renew then 'renew'::text end;
  elsif can_renew then
    return query select 'expired'::text, 'renew'::text;
  else
    return query select 'not_a_member'::text, 'join'::text;
  end if;
end;
$$;

revoke execute on function public.get_club_rejoin_restrictions_with_actor(uuid, integer, integer),
  public.get_club_pending_invitation_offers_with_issuer(uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_club_rejoin_restrictions_with_actor(uuid, integer, integer),
  public.get_club_pending_invitation_offers_with_issuer(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
