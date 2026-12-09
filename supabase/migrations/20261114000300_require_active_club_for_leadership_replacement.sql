-- Run as postgres after the leadership history names migration.
begin;

set local lock_timeout = '5s';

-- Keep the existing signature, ownership, and execution grants.
create or replace function public.replace_club_leader(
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
  current_club_status text;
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

  select club.leader_id, club.status into previous_leader_id, current_club_status
  from public.clubs as club
  where club.id = p_club_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Club not found.';
  end if;

  if current_club_status is distinct from 'active' then
    raise exception using errcode = 'PT422',
      message = 'Leadership replacement is only allowed for active clubs.';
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
    club_id, previous_leader_id, new_leader_id, administrator_id, reason, external_authorization,
    previous_leader_name, new_leader_name, administrator_name
  )
  select p_club_id, previous_leader_id, p_new_leader_id, auth.uid(),
    change_reason, authorization_details,
    case when previous_leader_id is null then 'Unassigned'
      else coalesce(nullif(btrim(outgoing.full_name), ''), 'Name unavailable') end,
    coalesce(nullif(btrim(incoming.full_name), ''), 'Name unavailable'),
    coalesce(nullif(btrim(reviewer.full_name), ''), 'Name unavailable')
  from (select auth.uid() as administrator_id) as actor
  left join public.profiles as outgoing on outgoing.id = previous_leader_id
  left join public.profiles as incoming on incoming.id = p_new_leader_id
  left join public.profiles as reviewer on reviewer.id = actor.administrator_id;
end;
$$;

notify pgrst, 'reload schema';

commit;
