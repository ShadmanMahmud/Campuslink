-- Review-only. Verify deployed Marketplace seller RPC compatibility before promotion.
begin;
set local lock_timeout = '5s';
lock table public.profiles in access exclusive mode;

-- Preserve existing SELECT grants, existing policies, and server-side seller reads.
revoke truncate, references, trigger on public.profiles from public, anon, authenticated, service_role;
do $$
begin
  -- PostgreSQL 17 introduced MAINTAIN. Keep the same candidate executable
  -- against older local runtimes without parsing an unknown privilege.
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.profiles from public, anon, authenticated, service_role';
  end if;
end $$;
revoke insert, update on public.profiles from public, anon, authenticated;
revoke insert (id, full_name, university, student_id, course, email, created_at),
       update (id, full_name, university, student_id, course, email, created_at)
on public.profiles from public, anon, authenticated;
revoke references (id, full_name, university, student_id, course, email, created_at)
on public.profiles from public, anon, authenticated, service_role;
grant insert (id, full_name, university, student_id, course, email) on public.profiles to authenticated;
grant update (full_name, course) on public.profiles to authenticated;

create function campuslink_private.profile_insert_matches_verified_identity(p_id uuid, p_email text, p_student_id text, p_university text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_id = auth.uid()
    and campuslink_private.is_verified_student()
    and exists (select 1 from auth.users u where u.id = auth.uid()
      and lower(p_email) = lower(u.email) and p_student_id = split_part(u.email,'@',1)
      and p_university = 'Taylor''s University')
$$;
revoke all on function campuslink_private.profile_insert_matches_verified_identity(uuid,text,text,text) from public, anon, authenticated, service_role;
grant execute on function campuslink_private.profile_insert_matches_verified_identity(uuid,text,text,text) to authenticated;

create policy profile_insert_verified_identity on public.profiles as restrictive for insert to authenticated
  with check (campuslink_private.profile_insert_matches_verified_identity(id,email,student_id,university));
create policy profile_edit_verified_owner on public.profiles as restrictive for update to authenticated
  using (id=auth.uid() and campuslink_private.is_verified_student())
  with check (id=auth.uid() and campuslink_private.is_verified_student());

-- A surviving inherited privilege or unexpected schema aborts the whole transaction.
do $$
declare role_name text; column_name text;
begin
  if not (select relrowsecurity from pg_class where oid='public.profiles'::regclass) then
    raise exception 'Profiles RLS is required.';
  end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(role_name,'public.profiles','TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(role_name,'public.profiles','REFERENCES') then
      raise exception 'Unexpected inherited profile privilege for %; review the ACL sources.',role_name;
    end if;
    if current_setting('server_version_num')::integer >= 170000 then
      if has_table_privilege(role_name,'public.profiles','MAINTAIN') then
        raise exception 'Unexpected inherited profile MAINTAIN for %.',role_name;
      end if;
    end if;
  end loop;
  if has_any_column_privilege('anon','public.profiles','INSERT,UPDATE')
    or has_column_privilege('authenticated','public.profiles','created_at','INSERT') then
    raise exception 'Unexpected inherited profile write privilege.';
  end if;
  for column_name in select attname::text from pg_attribute
      where attrelid='public.profiles'::regclass and attnum>0 and not attisdropped
      and attname not in ('full_name','course') loop
    if has_column_privilege('authenticated','public.profiles',column_name,'UPDATE') then
      raise exception 'Unexpected profile update privilege for %; review the ACL sources.',column_name;
    end if;
  end loop;
end $$;
commit;
