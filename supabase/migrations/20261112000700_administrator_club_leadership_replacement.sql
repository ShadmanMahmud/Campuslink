-- Run as postgres after the existing Clubs & Societies migrations.
begin;

set local lock_timeout = '5s';

create table public.club_leadership_history (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id),
  -- Retain historical Auth UUIDs if an account is deleted.
  previous_leader_id uuid,
  new_leader_id uuid not null,
  administrator_id uuid not null,
  reason text not null check (
    char_length(reason) between 1 and 1000 and reason ~ '[^[:space:]]'
  ),
  external_authorization text not null check (
    char_length(external_authorization) between 1 and 2000
    and external_authorization ~ '[^[:space:]]'
  ),
  changed_at timestamptz not null default clock_timestamp(),
  constraint club_leadership_history_leader_changed
    check (previous_leader_id is distinct from new_leader_id)
);

create index club_leadership_history_club_changed_idx
  on public.club_leadership_history (club_id, changed_at desc, id);

alter table public.club_leadership_history enable row level security;
revoke all on table public.club_leadership_history from public, anon, authenticated, service_role;
grant select on table public.club_leadership_history to authenticated;

create policy club_leadership_history_admin_read
  on public.club_leadership_history for select to authenticated
  using ((select campuslink_private.is_platform_administrator()));

create function public.search_club_leader_candidates(p_search text)
returns table (student_uuid uuid, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  search_term text := regexp_replace(p_search, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  exact_id uuid;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can look up leadership candidates.';
  end if;

  if search_term is null or char_length(search_term) not between 3 and 120 then
    raise exception using errcode = '22023',
      message = 'Enter 3 to 120 characters or an exact Auth UUID.';
  end if;

  if search_term ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    exact_id := search_term::uuid;

    return query
    select student.id, nullif(btrim(profile.full_name), '')
    from auth.users as student
    left join public.profiles as profile on profile.id = student.id
    where student.id = exact_id
      and campuslink_private.is_verified_student(student.id);

    return;
  end if;

  return query
  select profile.id, btrim(profile.full_name)
  from public.profiles as profile
  where strpos(lower(profile.full_name), lower(search_term)) > 0
    and campuslink_private.is_verified_student(profile.id)
  order by lower(btrim(profile.full_name)), profile.id
  limit 15;
end;
$$;

create function public.replace_club_leader(
  p_club_id uuid,
  p_expected_leader_id uuid,
  p_new_leader_id uuid,
  p_reason text,
  p_external_authorization text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_leader_id uuid;
  change_reason text := btrim(p_reason);
  authorization_details text := btrim(p_external_authorization);
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can replace a club leader.';
  end if;

  if change_reason is null or char_length(change_reason) > 1000
    or change_reason !~ '[^[:space:]]' then
    raise exception using errcode = '22023',
      message = 'Provide a reason of 1 to 1000 characters.';
  end if;

  if authorization_details is null or char_length(authorization_details) > 2000
    or authorization_details !~ '[^[:space:]]' then
    raise exception using errcode = '22023',
      message = 'Provide external authorization details of 1 to 2000 characters.';
  end if;

  select club.leader_id into previous_leader_id
  from public.clubs as club
  where club.id = p_club_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Club not found.';
  end if;

  if previous_leader_id is distinct from p_expected_leader_id then
    raise exception using errcode = 'PT409',
      message = 'The club leader has changed. Refresh before trying again.';
  end if;

  if p_new_leader_id is null or p_new_leader_id is not distinct from previous_leader_id then
    raise exception using errcode = '22023',
      message = 'Select a different verified Taylor''s student.';
  end if;

  if not campuslink_private.is_verified_student(p_new_leader_id) then
    raise exception using errcode = '22023',
      message = 'The replacement must have a confirmed Taylor''s student email.';
  end if;

  update public.clubs
  set leader_id = p_new_leader_id
  where id = p_club_id;

  insert into public.club_leadership_history (
    club_id, previous_leader_id, new_leader_id, administrator_id, reason, external_authorization
  )
  values (
    p_club_id, previous_leader_id, p_new_leader_id, auth.uid(), change_reason, authorization_details
  );
end;
$$;

revoke execute on function public.search_club_leader_candidates(text),
  public.replace_club_leader(uuid, uuid, uuid, text, text)
  from public, anon, authenticated, service_role;

grant execute on function public.search_club_leader_candidates(text),
  public.replace_club_leader(uuid, uuid, uuid, text, text)
  to authenticated;

notify pgrst, 'reload schema';

commit;
