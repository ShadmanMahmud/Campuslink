begin;
set local lock_timeout = '5s';

create table campuslink_private.account_identities (
  user_id uuid primary key references auth.users(id) on delete restrict,
  category text not null check (category in ('student', 'administrative')),
  authority text check (authority in ('administrator', 'super_administrator')),
  state text not null check (state in ('active', 'pending', 'suspended')),
  unique (user_id, category),
  check (
    (category = 'student' and authority is null and state = 'active')
    or (category = 'administrative' and authority is not null)
  )
);

create unique index account_single_super_administrator
  on campuslink_private.account_identities (authority)
  where authority = 'super_administrator';

create table campuslink_private.administrator_profiles (
  user_id uuid primary key,
  category text not null default 'administrative' check (category = 'administrative'),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  foreign key (user_id, category)
    references campuslink_private.account_identities(user_id, category) on delete restrict
);

create table campuslink_private.account_separation_rollout (
  singleton boolean primary key default true check (singleton),
  strict_administrator_separation boolean not null default false
);
insert into campuslink_private.account_separation_rollout default values;

alter table campuslink_private.account_identities enable row level security;
alter table campuslink_private.administrator_profiles enable row level security;
alter table campuslink_private.account_separation_rollout enable row level security;
revoke all on campuslink_private.account_identities, campuslink_private.administrator_profiles,
  campuslink_private.account_separation_rollout from public, anon, authenticated, service_role;

insert into campuslink_private.account_identities(user_id, category, state)
select id, 'student', 'active' from public.profiles;

create function campuslink_private.guard_account_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    if old.authority = 'super_administrator' and old.state = 'active' then
      if tg_op = 'DELETE' then
        raise exception using errcode = '42501', message = 'The active Super Administrator must be retained.';
      end if;
      if new.authority is distinct from old.authority or new.state is distinct from old.state then
        raise exception using errcode = '42501', message = 'The active Super Administrator must be retained.';
      end if;
    end if;
    if tg_op = 'UPDATE' and (old.user_id is distinct from new.user_id or old.category is distinct from new.category) then
      raise exception using errcode = '42501', message = 'Account category and identity are fixed.';
    end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  perform from auth.users where id = new.user_id for update;
  if new.category = 'administrative' and exists (select from public.profiles where id = new.user_id) then
    raise exception using errcode = '42501', message = 'A student profile cannot belong to an administrator.';
  end if;
  return new;
end;
$$;
create trigger guard_account_identity before insert or update or delete
  on campuslink_private.account_identities for each row execute function campuslink_private.guard_account_identity();

create function campuslink_private.classify_profile_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform from auth.users where id = new.id for update;
  if exists (select from campuslink_private.account_identities where user_id = new.id and category = 'administrative') then
    raise exception using errcode = '42501', message = 'Administrator accounts cannot create student profiles.';
  end if;
  insert into campuslink_private.account_identities(user_id, category, state)
    values (new.id, 'student', 'active') on conflict (user_id) do nothing;
  return new;
end;
$$;
create trigger classify_profile_owner before insert
  on public.profiles for each row execute function campuslink_private.classify_profile_owner();

create or replace function campuslink_private.is_verified_student(student_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from auth.users u where u.id=student_id and u.email_confirmed_at is not null
      and u.email ~* '^[^[:space:]@]+@sd[.]taylors[.]edu[.]my$'
      and not exists (select from campuslink_private.account_identities i
        where i.user_id=u.id and i.category='administrative')
  );
$$;

create function campuslink_private.administrator_authority(actor uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when i.category='administrative' then
      case when i.state='active' and u.email_confirmed_at is not null and exists (
        select from campuslink_private.administrator_profiles p where p.user_id=u.id
      ) then i.authority end
    when not coalesce((select strict_administrator_separation from campuslink_private.account_separation_rollout), true)
      and campuslink_private.is_verified_student(u.id)
      and exists (select from campuslink_private.platform_administrators p where p.user_id=u.id)
    then 'legacy_administrator' end
  from auth.users u left join campuslink_private.account_identities i on i.user_id=u.id
  where u.id=actor;
$$;

create or replace function campuslink_private.is_platform_administrator()
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.administrator_authority(auth.uid()) is not null;
$$;

-- Keep the same lock order for existing admin mutations and Messages.
create function campuslink_private.lock_administrator_authority(actor uuid)
returns text language plpgsql set search_path = '' as $$
begin
  perform from auth.users where id=actor for share;
  perform from campuslink_private.account_identities where user_id=actor for share;
  perform from campuslink_private.platform_administrators where user_id=actor for share;
  perform from campuslink_private.account_separation_rollout where singleton for share;
  return campuslink_private.administrator_authority(actor);
end;
$$;

create function campuslink_private.account_actor_name(actor uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(btrim(full_name),'') from campuslink_private.administrator_profiles where user_id=actor),
    (select nullif(btrim(full_name),'') from public.profiles where id=actor)
  );
$$;

create function public.campuslink_account_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'category', case when i.category='administrative' then 'administrative'
      when campuslink_private.is_verified_student(u.id) then 'student' else 'unavailable' end,
    'state', case when i.category='administrative' then
      case when i.state='suspended' then 'suspended'
        when campuslink_private.administrator_authority(u.id) is not null then 'active' else 'pending' end
      when campuslink_private.is_verified_student(u.id) then 'active' else 'unavailable' end,
    'authority', campuslink_private.administrator_authority(u.id),
    'name', case when i.category='administrative' then campuslink_private.account_actor_name(u.id) end
  )
  from auth.users u left join campuslink_private.account_identities i on i.user_id=u.id
  where u.id=auth.uid();
$$;

revoke all on function campuslink_private.guard_account_identity(), campuslink_private.classify_profile_owner(),
  campuslink_private.administrator_authority(uuid), campuslink_private.lock_administrator_authority(uuid),
  campuslink_private.account_actor_name(uuid), public.campuslink_account_context()
  from public, anon, authenticated, service_role;
grant execute on function public.campuslink_account_context() to authenticated;

-- Ordinary student directory eligibility is unchanged. Administrative access
-- remains bounded to the separate authenticated administrative policy.
create policy clubs_administrator_read on public.clubs for select to authenticated
  using ((select campuslink_private.is_platform_administrator()));
create policy profile_student_account_self on public.profiles as restrictive for select to authenticated
  using ((select campuslink_private.is_verified_student()));

commit;
