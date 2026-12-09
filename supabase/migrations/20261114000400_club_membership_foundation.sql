-- Run as postgres after the existing Clubs & Societies migrations.
begin;

set local lock_timeout = '5s';

-- A missing settings row means enrollment has not been configured.
create table public.club_membership_settings (
  club_id uuid primary key references public.clubs(id),
  mode text not null check (mode in ('open', 'restricted')),
  duration_months integer,
  fee_myr numeric(10, 2) not null default 0 check (
    fee_myr >= 0 and fee_myr <= 99999999.99
  ),
  check (
    (mode = 'open' and duration_months is null and fee_myr = 0)
    or (mode = 'restricted' and duration_months is not null and duration_months > 0)
  )
);

-- Each enrollment is a term. UUIDs are retained for history after Auth deletion.
create table public.club_membership_terms (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  student_id uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz check (expires_at > started_at),
  ended_at timestamptz,
  end_reason text,
  check (
    (ended_at is null and end_reason is null)
    or (ended_at is not null and end_reason is not null
      and end_reason in ('left', 'removed', 'expired', 'renewed'))
  ),
  check (
    ended_at is null or ended_at >= started_at or end_reason in ('left', 'removed')
  ),
  check (
    end_reason is distinct from 'renewed'
    or (expires_at is not null and ended_at = expires_at)
  )
);

-- Early renewal closes the predecessor at its original expiry and inserts a
-- successor starting at that same instant under the club lock.
create unique index club_membership_one_open_term
  on public.club_membership_terms (club_id, student_id) where ended_at is null;

create index club_membership_student_terms
  on public.club_membership_terms (student_id, club_id, started_at desc);

create table public.club_rejoin_restrictions (
  club_id uuid not null references public.clubs(id),
  student_id uuid not null,
  primary key (club_id, student_id)
);

create table public.club_membership_action_history (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  student_id uuid not null,
  actor_id uuid not null,
  action text not null check (action in ('removed', 'restriction_lifted')),
  recorded_at timestamptz not null default clock_timestamp()
);

create index club_membership_action_history_club
  on public.club_membership_action_history (club_id, recorded_at desc, id);

alter table public.club_membership_settings enable row level security;
alter table public.club_membership_terms enable row level security;
alter table public.club_rejoin_restrictions enable row level security;
alter table public.club_membership_action_history enable row level security;

revoke all on public.club_membership_settings, public.club_membership_terms,
  public.club_rejoin_restrictions, public.club_membership_action_history
  from public, anon, authenticated, service_role;
grant select on public.club_membership_settings, public.club_membership_terms,
  public.club_rejoin_restrictions, public.club_membership_action_history to authenticated;

-- Only expose a boolean for the caller. Use this helper in future member-only policies.
create function campuslink_private.is_active_club_member(p_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select campuslink_private.is_verified_student()
    and exists (
      select 1
      from public.club_membership_terms as term
      join public.clubs as club on club.id = term.club_id
      where term.club_id = p_club_id and term.student_id = auth.uid()
        and club.status = 'active'
        and term.started_at <= statement_timestamp()
        and (term.ended_at is null or term.ended_at > statement_timestamp())
        and (term.expires_at is null or term.expires_at > statement_timestamp())
        and not exists (
          select 1 from public.club_rejoin_restrictions as restriction
          where restriction.club_id = term.club_id and restriction.student_id = term.student_id
        )
    );
$$;

create policy membership_settings_student_read on public.club_membership_settings
  for select to authenticated using (
    (select campuslink_private.is_verified_student()) and exists (
      select 1 from public.clubs as club
      where club.id = club_id and (club.status = 'active' or club.leader_id = (select auth.uid()))
    )
  );

create policy membership_terms_student_or_leader_read on public.club_membership_terms
  for select to authenticated using (
    (select campuslink_private.is_verified_student()) and (
      student_id = (select auth.uid()) or exists (
        select 1 from public.clubs as club
        where club.id = club_id and club.leader_id = (select auth.uid())
      )
    )
  );

create policy rejoin_restrictions_student_or_leader_read on public.club_rejoin_restrictions
  for select to authenticated using (
    (select campuslink_private.is_verified_student()) and (
      student_id = (select auth.uid()) or exists (
        select 1 from public.clubs as club
        where club.id = club_id and club.leader_id = (select auth.uid())
      )
    )
  );

create policy membership_action_history_leader_or_admin_read on public.club_membership_action_history
  for select to authenticated using (
    (select campuslink_private.is_verified_student()) and (
      (select campuslink_private.is_platform_administrator()) or exists (
        select 1 from public.clubs as club
        where club.id = club_id and club.leader_id = (select auth.uid())
      )
    )
  );

-- Internal helper. All membership writes take the same club lock as status and leadership changes.
create function campuslink_private.lock_club_for_membership(
  p_club_id uuid, p_leader_only boolean, p_active_only boolean
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  club_leader uuid;
  club_status text;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'A verified Taylor''s student account is required.';
  end if;

  select club.leader_id, club.status into club_leader, club_status
  from public.clubs as club where club.id = p_club_id for update;

  if not found or (p_leader_only and club_leader is distinct from auth.uid()) then
    raise exception using errcode = '42501', message = 'You cannot manage membership for this club.';
  end if;

  if p_active_only and club_status <> 'active' then
    raise exception using errcode = 'PT422', message = 'This action requires an active club.';
  end if;

  return club_leader;
end;
$$;

create function public.set_club_membership_settings(
  p_club_id uuid, p_mode text, p_duration_months integer default null, p_fee_myr numeric default 0
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, true, true);
  if p_fee_myr is null or p_fee_myr not between 0 and 99999999.99
    or p_fee_myr <> round(p_fee_myr, 2) then
    raise exception using errcode = '22023', message = 'Enter a valid MYR fee with at most two decimal places.';
  end if;

  insert into public.club_membership_settings (club_id, mode, duration_months, fee_myr)
  values (p_club_id, p_mode, p_duration_months, p_fee_myr)
  on conflict (club_id) do update set
    mode = excluded.mode, duration_months = excluded.duration_months, fee_myr = excluded.fee_myr;
end;
$$;

create function public.join_open_club(p_club_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  term_id uuid;
  joined_at timestamptz;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, false, true);

  if exists (select 1 from public.club_rejoin_restrictions
    where club_id = p_club_id and student_id = caller) then
    raise exception using errcode = '42501', message = 'You cannot rejoin this club while a restriction is in place.';
  end if;

  if not exists (select 1 from public.club_membership_settings
    where club_id = p_club_id and mode = 'open') then
    raise exception using errcode = 'PT422', message = 'This club is not open for immediate joining.';
  end if;

  joined_at := clock_timestamp();
  select id into term_id from public.club_membership_terms
  where club_id = p_club_id and student_id = caller and started_at <= joined_at
    and (ended_at is null or ended_at > joined_at)
    and (expires_at is null or expires_at > joined_at)
  order by started_at desc, id limit 1;
  if found then
    return term_id;
  end if;

  update public.club_membership_terms
  set ended_at = expires_at, end_reason = 'expired'
  where club_id = p_club_id and student_id = caller and ended_at is null
    and expires_at <= joined_at;

  insert into public.club_membership_terms (club_id, student_id, started_at)
  values (p_club_id, caller, joined_at) returning id into term_id;
  return term_id;
end;
$$;

create function public.leave_club(p_club_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  left_at timestamptz;
begin
  -- A member can leave even if a club has been suspended or archived.
  if campuslink_private.lock_club_for_membership(p_club_id, false, false) = caller then
    raise exception using errcode = 'PT422', message = 'Transfer leadership before leaving the club.';
  end if;

  left_at := clock_timestamp();
  update public.club_membership_terms
  set ended_at = left_at, end_reason = 'left'
  where club_id = p_club_id and student_id = caller
    and (ended_at is null or ended_at > left_at)
    and (expires_at is null or expires_at > left_at);
end;
$$;

create function public.remove_club_member(p_club_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed_at timestamptz;
begin
  -- Keep this leader-only until officer permissions and target checks exist.
  if campuslink_private.lock_club_for_membership(p_club_id, true, true) = p_student_id then
    raise exception using errcode = 'PT422', message = 'The current club leader cannot be removed.';
  end if;

  removed_at := clock_timestamp();
  update public.club_membership_terms
  set ended_at = removed_at, end_reason = 'removed'
  where club_id = p_club_id and student_id = p_student_id
    and (ended_at is null or ended_at > removed_at)
    and (expires_at is null or expires_at > removed_at);
  if not found then
    raise exception using errcode = 'P0002', message = 'No active membership was found for this club.';
  end if;

  insert into public.club_rejoin_restrictions (club_id, student_id)
  values (p_club_id, p_student_id);

  insert into public.club_membership_action_history (club_id, student_id, actor_id, action, recorded_at)
  values (p_club_id, p_student_id, auth.uid(), 'removed', removed_at);
end;
$$;

create function public.lift_club_rejoin_restriction(p_club_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, true, true);
  delete from public.club_rejoin_restrictions
  where club_id = p_club_id and student_id = p_student_id;

  if found then
    insert into public.club_membership_action_history (club_id, student_id, actor_id, action)
    values (p_club_id, p_student_id, auth.uid(), 'restriction_lifted');
  end if;
end;
$$;

revoke execute on function campuslink_private.lock_club_for_membership(uuid, boolean, boolean),
  campuslink_private.is_active_club_member(uuid),
  public.set_club_membership_settings(uuid, text, integer, numeric),
  public.join_open_club(uuid), public.leave_club(uuid),
  public.remove_club_member(uuid, uuid), public.lift_club_rejoin_restriction(uuid, uuid)
  from public, anon, authenticated, service_role;

grant execute on function campuslink_private.is_active_club_member(uuid),
  public.set_club_membership_settings(uuid, text, integer, numeric),
  public.join_open_club(uuid), public.leave_club(uuid),
  public.remove_club_member(uuid, uuid), public.lift_club_rejoin_restriction(uuid, uuid)
  to authenticated;

notify pgrst, 'reload schema';

commit;
