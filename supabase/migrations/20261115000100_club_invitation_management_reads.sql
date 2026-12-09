begin;

create function public.get_club_invitation_eligibility(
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

create function public.get_club_pending_invitations(
  p_club_id uuid, p_limit integer default 21, p_offset integer default 0
)
returns table (
  invitation_id uuid, recipient_name text, purpose text, expires_at timestamptz,
  milliseconds_until_expiry double precision
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform campuslink_private.require_club_invitation_authority(p_club_id);

  return query
  select invitation.id, nullif(btrim(profile.full_name), ''), invitation.purpose,
    invitation.expires_at,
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

revoke execute on function public.get_club_invitation_eligibility(uuid, uuid),
  public.get_club_pending_invitations(uuid, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function public.get_club_invitation_eligibility(uuid, uuid),
  public.get_club_pending_invitations(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
