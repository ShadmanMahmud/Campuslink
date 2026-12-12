begin;
set local lock_timeout = '5s';
lock table public.profiles, public.marketplace_listings in access exclusive mode;

-- The independently reviewed Profile migration remains unchanged.
do $$
begin
  if to_regprocedure('campuslink_private.profile_insert_matches_verified_identity(uuid,text,text,text)') is null
    or to_regprocedure('campuslink_private.student_profile_complete(uuid)') is null
    or to_regprocedure('public.get_marketplace_sellers()') is null
    or not (select relrowsecurity from pg_class where oid='public.marketplace_listings'::regclass) then
    raise exception 'Required Profile, Student Entry or Marketplace baseline is missing.';
  end if;
end $$;

revoke all on public.profiles from anon;
revoke delete on public.profiles from public, authenticated;
create policy profile_read_verified_self on public.profiles as restrictive for select to authenticated
  using (id=(select auth.uid()) and (select campuslink_private.is_verified_student()));

revoke all on public.marketplace_listings from public, anon, authenticated, service_role;
do $$
declare table_name text; cols text;
begin
  foreach table_name in array array['profiles','marketplace_listings'] loop
    select string_agg(quote_ident(attname), ', ' order by attnum) into cols
    from pg_attribute where attrelid=format('public.%I',table_name)::regclass and attnum>0 and not attisdropped;
    if table_name='profiles' then
      execute format('revoke select (%1$s), insert (%1$s), update (%1$s) on public.profiles from anon',cols);
    else
      execute format('revoke select (%1$s), insert (%1$s), update (%1$s), references (%1$s)
        on public.marketplace_listings from public, anon, authenticated, service_role',cols);
  end if;
  end loop;
end $$;

grant select, delete on public.marketplace_listings to authenticated;
grant insert (seller_id,title,description,price,is_negotiable,category,item_condition,image_paths)
  on public.marketplace_listings to authenticated;
grant update (title,description,price,is_negotiable,category,item_condition,status,image_paths)
  on public.marketplace_listings to authenticated;

create function campuslink_private.marketplace_eligible()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(campuslink_private.student_profile_complete(auth.uid()),false)
$$;
revoke all on function campuslink_private.marketplace_eligible() from public, anon, authenticated, service_role;
grant execute on function campuslink_private.marketplace_eligible() to authenticated;

create policy marketplace_eligible_read on public.marketplace_listings as restrictive for select to authenticated
  using ((select campuslink_private.marketplace_eligible()));
create policy marketplace_eligible_insert on public.marketplace_listings as restrictive for insert to authenticated
  with check ((select campuslink_private.marketplace_eligible()) and seller_id=(select auth.uid()) and status='Available');
create policy marketplace_eligible_edit on public.marketplace_listings as restrictive for update to authenticated
  using ((select campuslink_private.marketplace_eligible()) and seller_id=(select auth.uid()))
  with check ((select campuslink_private.marketplace_eligible()) and seller_id=(select auth.uid()));
create policy marketplace_eligible_delete on public.marketplace_listings as restrictive for delete to authenticated
  using ((select campuslink_private.marketplace_eligible()) and seller_id=(select auth.uid()));

-- Take shared locks on authoritative rows before an authenticated Marketplace write.
create function campuslink_private.check_marketplace_writer()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if current_setting('role',true)='authenticated' then
    perform from auth.users where id=actor for share;
    perform from public.profiles where id=actor for share;
    if not campuslink_private.marketplace_eligible() then
      raise exception using errcode='42501',message='Marketplace eligibility is required.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function campuslink_private.check_marketplace_writer() from public, anon, authenticated, service_role;
create trigger marketplace_check_writer before insert or update or delete on public.marketplace_listings
  for each row execute function campuslink_private.check_marketplace_writer();

-- Preserve the legacy definition for audit/recovery while removing its global data path.
revoke execute on function public.get_marketplace_sellers() from public, anon, authenticated, service_role;
create function public.get_marketplace_sellers_for_listings(p_listings uuid[])
returns table(id uuid, full_name text, university text)
language sql stable security definer set search_path='' as $$
  select distinct p.id,p.full_name,p.university
  from public.marketplace_listings l join public.profiles p on p.id=l.seller_id
  where campuslink_private.marketplace_eligible()
    and cardinality(p_listings) between 1 and 24 and l.id=any(p_listings)
$$;
revoke all on function public.get_marketplace_sellers_for_listings(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_marketplace_sellers_for_listings(uuid[]) to authenticated;

do $$
declare r text; t text; c text;
begin
  foreach t in array array['public.profiles','public.marketplace_listings'] loop
    foreach r in array array['anon','authenticated','service_role'] loop
      if has_table_privilege(r,t,'TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,t,'REFERENCES') then
        raise exception 'Unexpected inherited ACL on % for %.',t,r;
      end if;
      if current_setting('server_version_num')::int >= 170000 then
        if has_table_privilege(r,t,'MAINTAIN') then raise exception 'Unexpected MAINTAIN on % for %.',t,r; end if;
      end if;
    end loop;
    if has_table_privilege('anon',t,'DELETE') or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE') then
      raise exception 'Unexpected anonymous access to %.',t;
    end if;
  end loop;
  foreach c in array array['id','seller_id','created_at'] loop
    if has_column_privilege('authenticated','public.marketplace_listings',c,'UPDATE') then
      raise exception 'Unexpected listing update privilege for %.',c;
    end if;
  end loop;
  foreach c in array array['id','status','created_at'] loop
    if has_column_privilege('authenticated','public.marketplace_listings',c,'INSERT') then
      raise exception 'Unexpected listing insert privilege for %.',c;
    end if;
  end loop;
  if has_table_privilege('authenticated','public.profiles','DELETE')
    or has_function_privilege('authenticated','public.get_marketplace_sellers()','EXECUTE')
    or has_function_privilege('anon','public.get_marketplace_sellers()','EXECUTE')
    or has_function_privilege('service_role','public.get_marketplace_sellers()','EXECUTE') then
    raise exception 'Unexpected inherited profile delete or legacy seller execute.';
  end if;
end $$;
commit;
