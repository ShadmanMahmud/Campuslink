begin;

-- Filter before pagination so current officers and pending invitations have
-- independent pages. Null preserves the original combined read contract.
create function public.get_club_officer_management_by_status(
  p_club_id uuid, p_status text, p_limit integer default 21, p_offset integer default 0
)
returns table (
  appointment_id uuid, student_uuid uuid, full_name text, title text, status text,
  manage_invitations boolean, manage_members boolean, appointed_at timestamptz,
  eligible_now boolean
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() or not exists (
    select 1 from public.clubs as club
    where club.id = p_club_id and club.status = 'active' and club.leader_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'Officer management access denied.';
  end if;
  if p_status is not null and p_status not in ('pending', 'accepted') then
    raise exception using errcode = '22023', message = 'Invalid officer appointment status.';
  end if;
  return query
  select officer.id, officer.student_id, nullif(btrim(profile.full_name), ''),
    officer.title, officer.status, officer.manage_invitations, officer.manage_members, officer.appointed_at,
    campuslink_private.is_verified_student(officer.student_id)
      and campuslink_private.officer_membership_current(
        p_club_id, officer.student_id, officer.membership_term_id, statement_timestamp()
      )
  from public.club_officer_appointments as officer
  left join public.profiles as profile on profile.id = officer.student_id
  where officer.club_id = p_club_id and officer.status in ('pending', 'accepted')
    and (p_status is null or officer.status = p_status)
  order by officer.appointed_at desc, officer.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- Preserve the existing RPC signature and output columns while removing the
-- ambiguous reference to the output variable named status.
create or replace function public.get_club_officer_management(
  p_club_id uuid, p_limit integer default 21, p_offset integer default 0
)
returns table (
  appointment_id uuid, student_uuid uuid, full_name text, title text, status text,
  manage_invitations boolean, manage_members boolean, appointed_at timestamptz,
  eligible_now boolean
)
language sql stable security definer set search_path = ''
as $$
  select result.* from public.get_club_officer_management_by_status(
    p_club_id, null::text, p_limit, p_offset
  ) as result;
$$;

revoke execute on function public.get_club_officer_management_by_status(uuid, text, integer, integer),
  public.get_club_officer_management(uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_club_officer_management_by_status(uuid, text, integer, integer),
  public.get_club_officer_management(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
