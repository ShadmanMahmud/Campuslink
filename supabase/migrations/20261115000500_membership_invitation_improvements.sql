begin;
create function public.issue_club_membership_invitation(
  p_club_id uuid, p_recipient_id uuid, p_purpose text, p_renewal_months integer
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
  offered_months integer;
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

  offered_months := settings.duration_months;
  if p_renewal_months is not null then
    if p_purpose <> 'renew' or p_renewal_months not between 1 and greatest(36, settings.duration_months) then
      raise exception using errcode = '22023', message = 'Invalid duration for this membership invitation.';
    end if;
    offered_months := p_renewal_months;
  end if;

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
    offered_months, settings.fee_myr, issue_time, issue_time + interval '336 hours'
  )
  returning id into invitation_id;

  return invitation_id;
end;
$$;

-- Keep the original three-argument endpoint for clients using standard terms.
create or replace function public.issue_club_membership_invitation(
  p_club_id uuid, p_recipient_id uuid, p_purpose text
)
returns uuid
language sql security invoker set search_path = ''
as $$
  select public.issue_club_membership_invitation(p_club_id, p_recipient_id, p_purpose, null::integer);
$$;

create function public.search_club_invite_candidates_with_restrictions(
  p_club_id uuid, p_search text, p_mode text
)
returns table (student_uuid uuid, display_name text, restricted boolean, ambiguous_name boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  search_term text := lower(regexp_replace(p_search, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  exact_id uuid;
begin
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  if search_term is null or char_length(search_term) not between 1 and 120
    or p_mode is null or p_mode not in ('name', 'student_id')
    or (p_mode = 'name' and char_length(search_term) < 3) then
    raise exception using errcode = '22023', message = 'Invalid invitation search parameters.';
  end if;

  if p_mode = 'student_id' then
    -- Resolve ambiguity before filtering by verification or club restrictions.
    select case when count(*) = 1 then (array_agg(matches.id))[1] end
    into exact_id
    from (
      select profile.id
      from public.profiles as profile
      where lower(regexp_replace(profile.student_id, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = search_term
      limit 2
    ) as matches;
  end if;

  return query
  select profile.id, nullif(btrim(profile.full_name), ''),
    restriction.student_id is not null,
    p_mode = 'name' and count(*) over (partition by lower(btrim(profile.full_name))) > 1
  from public.profiles as profile
  left join public.club_rejoin_restrictions as restriction
    on restriction.club_id = p_club_id and restriction.student_id = profile.id
  where profile.id <> auth.uid()
    and campuslink_private.is_verified_student(profile.id)
    and (
      (p_mode = 'name' and strpos(lower(profile.full_name), search_term) > 0)
      or (p_mode = 'student_id' and profile.id = exact_id)
    )
  order by lower(btrim(profile.full_name)), profile.id
  limit 15;
end;
$$;

create function public.get_club_pending_invitation_offers(
  p_club_id uuid, p_limit integer default 21, p_offset integer default 0
)
returns table (
  invitation_id uuid, recipient_name text, purpose text, duration_months integer,
  expires_at timestamptz, milliseconds_until_expiry double precision
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  return query
  select invitation.id, nullif(btrim(profile.full_name), ''), invitation.purpose,
    invitation.duration_months, invitation.expires_at,
    (extract(epoch from (invitation.expires_at - statement_timestamp())) * 1000)::double precision
  from public.club_membership_invitations as invitation
  left join public.profiles as profile on profile.id = invitation.recipient_id
  where invitation.club_id = p_club_id and invitation.status = 'pending'
    and invitation.expires_at > statement_timestamp()
  order by invitation.issued_at desc, invitation.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.issue_club_membership_invitation(uuid, uuid, text, integer),
  public.search_club_invite_candidates_with_restrictions(uuid, text, text),
  public.get_club_pending_invitation_offers(uuid, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function public.issue_club_membership_invitation(uuid, uuid, text, integer),
  public.search_club_invite_candidates_with_restrictions(uuid, text, text),
  public.get_club_pending_invitation_offers(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
