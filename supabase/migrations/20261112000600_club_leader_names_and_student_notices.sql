-- Run as postgres after administrator club status management.
begin;

set local lock_timeout = '5s';

alter table public.club_status_history
  add column student_notice text,
  add constraint club_status_history_student_notice_check check (
    student_notice is null
    or (
      new_status in ('suspended', 'archived')
      and char_length(student_notice) between 1 and 1000
      and student_notice ~ '[^[:space:]]'
    )
  );

create function public.get_club_leader_names(p_club_ids uuid[])
returns table (club_id uuid, leader_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501',
      message = 'A verified Taylor''s student account is required.';
  end if;

  if p_club_ids is null or cardinality(p_club_ids) > 50 then
    raise exception using errcode = '22023',
      message = 'Provide an array of up to 50 club IDs.';
  end if;

  return query
  select club.id, nullif(btrim(profile.full_name), '')
  from public.clubs as club
  left join public.profiles as profile on profile.id = club.leader_id
  where club.id = any(p_club_ids)
    and (
      club.status = 'active'
      or club.leader_id = (select auth.uid())
      or (select campuslink_private.is_platform_administrator())
    );
end;
$$;

create function public.get_club_inactive_notice(p_club_id uuid)
returns table (status text, student_notice text, effective_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select club.status, latest.student_notice, latest.changed_at
  from public.clubs as club
  left join lateral (
    select history.new_status, history.student_notice, history.changed_at
    from public.club_status_history as history
    where history.club_id = club.id
    order by history.changed_at desc, history.id desc
    limit 1
  ) as latest on latest.new_status = club.status
  where club.id = p_club_id
    and club.status in ('suspended', 'archived')
    and (select campuslink_private.is_verified_student())
    and (
      club.leader_id = (select auth.uid())
      or (select campuslink_private.is_platform_administrator())
    );
$$;

-- Replace the old signature so every suspension and archive uses the new check.
-- The default keeps four-argument reactivation calls compatible.
drop function public.change_club_status(uuid, text, text, text);

create function public.change_club_status(
  p_club_id uuid,
  p_expected_status text,
  p_new_status text,
  p_reason text,
  p_student_notice text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_status text;
  change_reason text := btrim(p_reason);
  notice_text text := btrim(p_student_notice);
  transition_time timestamptz;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can change club status.';
  end if;

  if change_reason is null or char_length(change_reason) > 1000
    or change_reason !~ '[^[:space:]]' then
    raise exception using errcode = '22023',
      message = 'Provide a private audit reason of 1 to 1000 characters.';
  end if;

  select club.status into previous_status
  from public.clubs as club
  where club.id = p_club_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Club not found.';
  end if;

  if previous_status is distinct from p_expected_status then
    raise exception using errcode = 'PT409',
      message = 'The club status has changed. Refresh before trying again.';
  end if;

  if p_new_status is null or not (
    (previous_status = 'active' and p_new_status in ('suspended', 'archived'))
    or (previous_status = 'suspended' and p_new_status in ('active', 'archived'))
  ) then
    raise exception using errcode = '22023', message = 'This club status change is not allowed.';
  end if;

  if p_new_status in ('suspended', 'archived') and (
    notice_text is null or char_length(notice_text) > 1000
    or notice_text !~ '[^[:space:]]'
  ) then
    raise exception using errcode = '22023',
      message = 'Provide a student-facing explanation of 1 to 1000 characters.';
  end if;

  -- Keep transition ordering under the club lock even if the clock moves back.
  select greatest(clock_timestamp(), (
    select history.changed_at + interval '1 microsecond'
    from public.club_status_history as history
    where history.club_id = p_club_id
    order by history.changed_at desc, history.id desc
    limit 1
  )) into transition_time;

  update public.clubs
  set status = p_new_status
  where id = p_club_id;

  insert into public.club_status_history (
    club_id, previous_status, new_status, administrator_id, reason, student_notice, changed_at
  )
  values (
    p_club_id, previous_status, p_new_status, auth.uid(), change_reason,
    case when p_new_status in ('suspended', 'archived') then notice_text end,
    transition_time
  );
end;
$$;

revoke execute on function public.get_club_leader_names(uuid[]),
  public.get_club_inactive_notice(uuid),
  public.change_club_status(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;

grant execute on function public.get_club_leader_names(uuid[]),
  public.get_club_inactive_notice(uuid),
  public.change_club_status(uuid, text, text, text, text)
  to authenticated;

notify pgrst, 'reload schema';

commit;
