-- Run as postgres after the club membership invitation schema migration.
begin;

-- Shared authorization for lookup and issuance. Future officer permissions
-- belong here, scoped to this club and the authenticated caller.
create function campuslink_private.require_club_invitation_authority(p_club_id uuid)
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() or not exists (
    select 1
    from public.clubs as club
    join public.club_membership_settings as settings on settings.club_id = club.id
    where club.id = p_club_id
      and club.leader_id = auth.uid()
      and club.status = 'active'
      and settings.mode = 'restricted'
  ) then
    raise exception using errcode = '42501',
      message = 'Only the current verified leader of an active Restricted club can manage invitations.';
  end if;
end;
$$;

create function public.search_club_invite_candidates(
  p_club_id uuid, p_search text, p_mode text default 'name'
)
returns table (student_uuid uuid, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  search_term text := lower(regexp_replace(p_search, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  exact_id uuid;
begin
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  if search_term is null or char_length(search_term) not between 1 and 120
    or p_mode is null or p_mode not in ('name', 'student_id', 'uuid')
    or (p_mode = 'name' and char_length(search_term) < 3)
    or (p_mode = 'uuid' and search_term !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then
    raise exception using errcode = '22023', message = 'Invalid invitation search parameters.';
  end if;

  if p_mode = 'student_id' then
    -- Resolve uniqueness before filtering eligibility. Never choose among
    -- multiple profiles with the same normalized Student ID.
    select case when count(*) = 1 then (array_agg(matches.id))[1] end
    into exact_id
    from (
      select profile.id
      from public.profiles as profile
      where lower(regexp_replace(profile.student_id, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = search_term
      limit 2
    ) as matches;
  elsif p_mode = 'uuid' then
    exact_id := search_term::uuid;
  end if;

  if p_mode = 'name' then
    return query
    select profile.id, nullif(btrim(profile.full_name), '')
    from public.profiles as profile
    where strpos(lower(profile.full_name), search_term) > 0
      and profile.id <> auth.uid()
      and not exists (
        select 1 from public.clubs as club
        where club.id = p_club_id and club.leader_id = profile.id
      )
      and campuslink_private.is_verified_student(profile.id)
      and not exists (
        select 1 from public.club_rejoin_restrictions as restriction
        where restriction.club_id = p_club_id and restriction.student_id = profile.id
      )
    order by lower(btrim(profile.full_name)), profile.id
    limit 15;
  elsif exact_id is not null and exact_id <> auth.uid()
    and not exists (
      select 1 from public.clubs as club
      where club.id = p_club_id and club.leader_id = exact_id
    )
    and campuslink_private.is_verified_student(exact_id)
    and not exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = p_club_id and restriction.student_id = exact_id
    ) then
    -- An exact UUID can identify an eligible student without a profile.
    return query
    select exact_id, (
      select nullif(btrim(profile.full_name), '')
      from public.profiles as profile where profile.id = exact_id
    );
  end if;
end;
$$;

create function public.issue_club_membership_invitation(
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

revoke execute on function campuslink_private.require_club_invitation_authority(uuid),
  public.search_club_invite_candidates(uuid, text, text),
  public.issue_club_membership_invitation(uuid, uuid, text)
  from public, anon, authenticated, service_role;

grant execute on function public.search_club_invite_candidates(uuid, text, text),
  public.issue_club_membership_invitation(uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
