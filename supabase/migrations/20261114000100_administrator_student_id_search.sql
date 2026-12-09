-- Run as postgres after the existing Clubs & Societies migrations.
begin;

create function public.search_club_leader_by_student_id(p_student_id text)
returns table (student_uuid uuid, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_id text;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can look up leadership candidates.';
  end if;

  normalized_id := lower(regexp_replace(p_student_id, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  if normalized_id is null or normalized_id = '' then
    return;
  end if;

  -- Check ambiguity before checking eligibility. A duplicate profile still
  -- makes the identifier ambiguous even if its account is unverified.
  return query
  with matches as materialized (
    select profile.id, profile.full_name
    from public.profiles as profile
    where lower(regexp_replace(profile.student_id, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = normalized_id
    limit 2
  )
  select candidate.id, nullif(btrim(candidate.full_name), '')
  from matches as candidate
  where (select count(*) from matches) = 1
    and campuslink_private.is_verified_student(candidate.id);
end;
$$;

revoke execute on function public.search_club_leader_by_student_id(text)
  from public, anon, authenticated, service_role;
grant execute on function public.search_club_leader_by_student_id(text) to authenticated;

notify pgrst, 'reload schema';

commit;
