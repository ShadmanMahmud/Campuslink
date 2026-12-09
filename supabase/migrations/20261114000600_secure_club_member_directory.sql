-- Run as postgres after automatic club leader membership.
begin;

-- Internal roster shared by both API functions. Keep the eligibility
-- predicates aligned with campuslink_private.is_active_club_member.
create function campuslink_private.club_directory_members(p_club_id uuid)
returns table (member_uuid uuid, position_label text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  leader_uuid uuid;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Club member directory access denied.';
  end if;

  select club.leader_id into leader_uuid
  from public.clubs as club
  where club.id = p_club_id and club.status = 'active' and club.leader_id = auth.uid();

  if not found then
    raise exception using errcode = '42501', message = 'Club member directory access denied.';
  end if;

  return query
  select member.id, case when member.id = leader_uuid then 'Club Leader' else 'Member' end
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

create function public.get_club_member_directory(
  p_club_id uuid, p_limit integer default 20, p_offset integer default 0
)
returns table (member_uuid uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset < 0 then
    raise exception using errcode = '22023', message = 'Invalid pagination parameters.';
  end if;

  return query
  select member.member_uuid, nullif(btrim(profile.full_name), ''), member.position_label
  from campuslink_private.club_directory_members(p_club_id) as member
  left join public.profiles as profile on profile.id = member.member_uuid
  order by (member.position_label = 'Club Leader') desc,
    lower(nullif(btrim(profile.full_name), '')) nulls last, member.member_uuid
  limit p_limit offset p_offset;
end;
$$;

create function public.search_club_members(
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

revoke execute on function campuslink_private.club_directory_members(uuid),
  public.get_club_member_directory(uuid, integer, integer),
  public.search_club_members(uuid, text, text)
  from public, anon, authenticated, service_role;

grant execute on function public.get_club_member_directory(uuid, integer, integer),
  public.search_club_members(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
