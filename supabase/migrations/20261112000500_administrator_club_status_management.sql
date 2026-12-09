-- Run as postgres after the club lifecycle status migration.
begin;

set local lock_timeout = '5s';

create table public.club_status_history (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id),
  previous_status text not null,
  new_status text not null,
  -- Retain the historical Auth UUID if the administrator's account is deleted.
  administrator_id uuid not null,
  reason text not null check (
    char_length(reason) between 1 and 1000 and reason ~ '[^[:space:]]'
  ),
  changed_at timestamptz not null default clock_timestamp(),
  constraint club_status_history_transition_check check (
    (previous_status = 'active' and new_status in ('suspended', 'archived'))
    or (previous_status = 'suspended' and new_status in ('active', 'archived'))
  )
);

create index club_status_history_club_changed_idx
  on public.club_status_history (club_id, changed_at desc, id);

alter table public.club_status_history enable row level security;
revoke all on table public.club_status_history from public, anon, authenticated, service_role;
grant select on table public.club_status_history to authenticated;

create policy club_status_history_admin_read
  on public.club_status_history for select to authenticated
  using ((select campuslink_private.is_platform_administrator()));

create function public.change_club_status(
  p_club_id uuid,
  p_expected_status text,
  p_new_status text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_status text;
  change_reason text := btrim(p_reason);
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can change club status.';
  end if;

  if change_reason is null or char_length(change_reason) > 1000
    or change_reason !~ '[^[:space:]]' then
    raise exception using errcode = '22023',
      message = 'Provide a reason of 1 to 1000 characters.';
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

  update public.clubs
  set status = p_new_status
  where id = p_club_id;

  insert into public.club_status_history (
    club_id, previous_status, new_status, administrator_id, reason
  )
  values (p_club_id, previous_status, p_new_status, auth.uid(), change_reason);
end;
$$;

revoke execute on function public.change_club_status(uuid, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.change_club_status(uuid, text, text, text)
  to authenticated;

notify pgrst, 'reload schema';

commit;
