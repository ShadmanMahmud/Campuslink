begin;

-- Use the database clock for current terms, including the handoff from an
-- early-renewed predecessor to its scheduled successor. Existing RLS applies.
create function public.get_my_club_membership_terms(
  p_club_id uuid default null,
  p_history boolean default false,
  p_limit integer default 21,
  p_offset integer default 0
)
returns table (
  id uuid, club_id uuid, started_at timestamptz, expires_at timestamptz,
  ended_at timestamptz, end_reason text, clubs jsonb, as_of timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select term.id, term.club_id, term.started_at, term.expires_at,
    term.ended_at, term.end_reason,
    case when club.id is not null then jsonb_build_object(
      'id', club.id, 'name', club.name, 'status', club.status, 'leader_id', club.leader_id
    ) end,
    statement_timestamp()
  from public.club_membership_terms as term
  left join public.clubs as club on club.id = term.club_id
  where term.student_id = (select auth.uid())
    and (p_club_id is null or term.club_id = p_club_id)
    and (p_history is true or (
      -- Keep the current term of an inactive club visible so its owner can leave.
      (p_club_id is not null or club.leader_id is distinct from (select auth.uid()))
      and term.started_at <= statement_timestamp()
      and (term.ended_at is null or term.ended_at > statement_timestamp())
      and (term.expires_at is null or term.expires_at > statement_timestamp())
      and not exists (
        select 1 from public.club_rejoin_restrictions as restriction
        where restriction.club_id = term.club_id and restriction.student_id = term.student_id
      )
    ))
  order by term.started_at desc, term.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- Separate RPC preserves the existing directory API for older clients.
create function public.get_club_member_directory_by_join_date(
  p_club_id uuid, p_latest_first boolean, p_limit integer, p_offset integer
)
returns table (
  member_uuid uuid, full_name text, position_label text, joined_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select member.member_uuid, nullif(btrim(profile.full_name), ''),
    member.position_label, membership.joined_at
  from campuslink_private.club_directory_members(p_club_id) as member
  left join public.profiles as profile on profile.id = member.member_uuid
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
  order by
    case when p_latest_first is true then membership.joined_at end desc nulls last,
    case when p_latest_first is not true then membership.joined_at end asc nulls last,
    member.member_uuid
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_club_rejoin_restrictions(
  p_club_id uuid, p_limit integer, p_offset integer
)
returns table (student_uuid uuid, full_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() or not exists (
    select 1 from public.clubs as club
    where club.id = p_club_id and club.status = 'active' and club.leader_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'Club restriction access denied.';
  end if;

  return query
  select restriction.student_id, nullif(btrim(profile.full_name), '')
  from public.club_rejoin_restrictions as restriction
  left join public.profiles as profile on profile.id = restriction.student_id
  where restriction.club_id = p_club_id
  order by lower(nullif(btrim(profile.full_name), '')) nulls last, restriction.student_id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.get_my_club_membership_terms(uuid, boolean, integer, integer),
  public.get_club_member_directory_by_join_date(uuid, boolean, integer, integer),
  public.get_club_rejoin_restrictions(uuid, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function public.get_my_club_membership_terms(uuid, boolean, integer, integer),
  public.get_club_member_directory_by_join_date(uuid, boolean, integer, integer),
  public.get_club_rejoin_restrictions(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
