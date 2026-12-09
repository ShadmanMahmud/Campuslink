begin;

create function public.get_club_officer_management(
  p_club_id uuid, p_limit integer default 21, p_offset integer default 0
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
    select 1 from public.clubs where id = p_club_id and status = 'active' and leader_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'Officer management access denied.';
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
  order by officer.appointed_at desc, officer.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- Roles are explicit. Custom titles never determine permissions or target protections.
create function public.get_club_member_role_directory(
  p_club_id uuid, p_role text, p_latest_first boolean,
  p_limit integer default 21, p_offset integer default 0, p_member_id uuid default null
)
returns table (
  member_uuid uuid, full_name text, position_label text, role_kind text,
  joined_at timestamptz, manage_invitations boolean, manage_members boolean,
  can_post boolean, can_remove boolean
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer_is_leader boolean;
  viewer_can_manage boolean;
  viewer_can_see_permissions boolean;
begin
  if p_role is null or p_role not in ('leader', 'officer', 'member') then
    raise exception using errcode = '22023', message = 'Invalid directory group.';
  end if;
  if not campuslink_private.is_active_club_member(p_club_id) then
    raise exception using errcode = '42501', message = 'Club directory access denied.';
  end if;
  select leader_id = auth.uid() into viewer_is_leader from public.clubs where id = p_club_id;
  viewer_can_manage := campuslink_private.has_club_management_permission(
    p_club_id, auth.uid(), 'manage_members', statement_timestamp()
  );
  viewer_can_see_permissions := campuslink_private.has_club_management_permission(
    p_club_id, auth.uid(), 'post_public', statement_timestamp()
  );
  return query
  select member.member_uuid, nullif(btrim(profile.full_name), ''), member.position_label,
    case when club.leader_id = member.member_uuid then 'leader'
      when officer.id is not null then 'officer' else 'member' end,
    membership.joined_at,
    case when viewer_can_see_permissions and officer.id is not null then officer.manage_invitations or officer.manage_members end,
    case when viewer_can_see_permissions and officer.id is not null then officer.manage_members end,
    case when viewer_can_see_permissions and officer.id is not null then club.leader_id is not null end,
    viewer_can_manage and member.member_uuid is distinct from club.leader_id
      and (viewer_is_leader or (officer.id is null and member.member_uuid <> auth.uid()))
  from campuslink_private.club_directory_members(p_club_id) as member
  join public.clubs as club on club.id = p_club_id
  left join public.profiles as profile on profile.id = member.member_uuid
  left join public.club_officer_appointments as officer
    on officer.club_id = p_club_id and officer.student_id = member.member_uuid
    and officer.status = 'accepted'
    and campuslink_private.officer_membership_current(
      p_club_id, member.member_uuid, officer.membership_term_id, statement_timestamp()
    )
  left join lateral (
    -- Follow only uninterrupted early renewals. A late renewal or rejoin
    -- starts a new period of membership and therefore a new join date.
    with recursive continuous_terms(started_at) as (
      (
        select term.started_at
        from public.club_membership_terms as term
        where term.club_id = p_club_id and term.student_id = member.member_uuid
          and term.started_at <= statement_timestamp()
          and (term.ended_at is null or term.ended_at > statement_timestamp())
          and (term.expires_at is null or term.expires_at > statement_timestamp())
        order by term.started_at desc, term.id
        limit 1
      )
      union
      select prior.started_at
      from public.club_membership_terms as prior
      join continuous_terms as successor on prior.ended_at = successor.started_at
      where prior.club_id = p_club_id and prior.student_id = member.member_uuid
        and prior.end_reason = 'renewed' and prior.started_at < successor.started_at
    )
    select min(started_at) as joined_at from continuous_terms
  ) as membership on true
  where (p_member_id is null or member.member_uuid = p_member_id)
    and p_role = case when club.leader_id = member.member_uuid then 'leader'
      when officer.id is not null then 'officer' else 'member' end
  order by
    case when p_latest_first then membership.joined_at end desc nulls last,
    case when not p_latest_first then membership.joined_at end asc nulls last,
    member.member_uuid
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.search_club_officer_candidates(p_club_id uuid, p_search text, p_mode text default 'name')
returns table (member_uuid uuid, full_name text, position_label text, ambiguous_name boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  search_term text := lower(btrim(p_search));
begin
  if not campuslink_private.is_verified_student() or not exists (
    select 1 from public.clubs where id = p_club_id and status = 'active' and leader_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'Officer management access denied.';
  end if;
  if search_term is null or char_length(search_term) not between 1 and 120
    or p_mode is null or p_mode not in ('name', 'student_id')
    or (p_mode = 'name' and char_length(search_term) < 3) then
    raise exception using errcode = '22023', message = 'Enter a valid member search.';
  end if;
  return query
  select member.member_uuid, nullif(btrim(profile.full_name), ''), member.position_label,
    p_mode = 'name' and count(*) over (partition by lower(btrim(profile.full_name))) > 1
  from campuslink_private.club_directory_members(p_club_id) as member
  join public.profiles as profile on profile.id = member.member_uuid
  where member.member_uuid <> auth.uid()
    and (
      (p_mode = 'name' and strpos(lower(profile.full_name), search_term) > 0)
      or (p_mode = 'student_id' and member.member_uuid in (
        select match.member_uuid from public.search_club_members(p_club_id, p_search, 'student_id') as match
      ))
    )
    and not exists (
      select 1 from public.club_officer_appointments as officer
      where officer.club_id = p_club_id and officer.student_id = member.member_uuid
        and officer.status in ('pending', 'accepted')
        and campuslink_private.officer_membership_current(
          p_club_id, member.member_uuid, officer.membership_term_id, statement_timestamp()
        )
    )
  order by lower(btrim(profile.full_name)), member.member_uuid
  limit 15;
end;
$$;

revoke execute on function public.get_club_officer_management(uuid, integer, integer),
  public.search_club_officer_candidates(uuid, text, text),
  public.get_club_member_role_directory(uuid, text, boolean, integer, integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_club_officer_management(uuid, integer, integer),
  public.search_club_officer_candidates(uuid, text, text),
  public.get_club_member_role_directory(uuid, text, boolean, integer, integer, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
