-- Run as postgres after invitation lookup and issuance.
begin;

create function public.respond_to_club_membership_invitation(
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
  ) or current_leader is distinct from invitation.issuer_id
    or not campuslink_private.is_verified_student(invitation.issuer_id)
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

create function public.cancel_club_membership_invitation(p_invitation_id uuid, p_reason text)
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
  where i.id = p_invitation_id and club.leader_id = actor;
  if not found then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;

  -- The helper checks leadership on the locked row. Recheck verification
  -- here as well, since it may have changed while the caller waited.
  -- Keep the active-only flag off so the leader can cancel while suspended.
  current_leader := campuslink_private.lock_club_for_membership(target_club, true, false);
  if current_leader is distinct from auth.uid() or not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Invitation access denied.';
  end if;

  select i.* into invitation
  from public.club_membership_invitations as i
  where i.id = p_invitation_id and i.club_id = target_club for update;
  if not found or invitation.status <> 'pending' then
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

revoke execute on function public.respond_to_club_membership_invitation(uuid, text),
  public.cancel_club_membership_invitation(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.respond_to_club_membership_invitation(uuid, text),
  public.cancel_club_membership_invitation(uuid, text) to authenticated;

-- Ignore scheduled terms cancelled before they started when choosing a renewal source.
create or replace function public.issue_club_membership_invitation(
  p_club_id uuid, p_recipient_id uuid, p_purpose text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  issuer uuid := auth.uid();
  current_leader uuid;
  settings public.club_membership_settings%rowtype;
  latest_term public.club_membership_terms%rowtype;
  renewal_term uuid;
  issue_time timestamptz;
  invitation_id uuid;
begin
  -- Check access before locking, then recheck under the club lock. Existing
  -- status, settings, leadership and membership writes take the same lock.
  perform campuslink_private.require_club_invitation_authority(p_club_id);
  current_leader := campuslink_private.lock_club_for_membership(p_club_id, false, true);
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  if p_purpose is null or p_purpose not in ('join', 'renew') then
    raise exception using errcode = '22023', message = 'Choose join or renew.';
  end if;

  if p_recipient_id is null or p_recipient_id = issuer or p_recipient_id = current_leader
    or not campuslink_private.is_verified_student(p_recipient_id)
    or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = p_club_id and restriction.student_id = p_recipient_id
    ) then
    raise exception using errcode = '22023', message = 'This student is not eligible for an invitation to this club.';
  end if;

  issue_time := clock_timestamp();
  select * into settings from public.club_membership_settings where club_id = p_club_id;

  if exists (
    select 1 from public.club_membership_terms as term
    where term.club_id = p_club_id and term.student_id = p_recipient_id
      and term.started_at > issue_time and term.ended_at is null
  ) then
    raise exception using errcode = '22023', message = 'This student already has a scheduled membership term.';
  end if;

  if p_purpose = 'join' then
    if exists (
      select 1 from public.club_membership_terms as term
      where term.club_id = p_club_id and term.student_id = p_recipient_id
        and term.started_at <= issue_time
        and (term.ended_at is null or term.ended_at > issue_time)
        and (term.expires_at is null or term.expires_at > issue_time)
    ) then
      raise exception using errcode = '22023', message = 'This student already has a current membership.';
    end if;
  else
    select term.* into latest_term
    from public.club_membership_terms as term
    where term.club_id = p_club_id and term.student_id = p_recipient_id
      and (term.ended_at is null or term.ended_at >= term.started_at)
    order by term.started_at desc, term.id desc
    limit 1;

    if not found or latest_term.expires_at is null or latest_term.started_at > issue_time
      or (latest_term.ended_at is not null and (
        latest_term.end_reason is distinct from 'expired' or latest_term.expires_at > issue_time
      )) then
      raise exception using errcode = '22023', message = 'This student has no eligible membership term to renew.';
    end if;
    renewal_term := latest_term.id;
  end if;

  update public.club_membership_invitations
  set status = 'expired', decided_at = issue_time
  where club_id = p_club_id and recipient_id = p_recipient_id
    and status = 'pending' and expires_at <= issue_time;

  if exists (
    select 1 from public.club_membership_invitations as invitation
    where invitation.club_id = p_club_id and invitation.recipient_id = p_recipient_id
      and invitation.status = 'pending'
  ) then
    raise exception using errcode = 'PT409', message = 'This student already has a pending invitation for this club.';
  end if;

  insert into public.club_membership_invitations (
    club_id, recipient_id, issuer_id, purpose, renewal_term_id,
    duration_months, fee_myr, issued_at, expires_at
  )
  values (
    p_club_id, p_recipient_id, issuer, p_purpose, renewal_term,
    settings.duration_months, settings.fee_myr, issue_time, issue_time + interval '336 hours'
  )
  returning id into invitation_id;

  return invitation_id;
end;
$$;

notify pgrst, 'reload schema';

commit;
