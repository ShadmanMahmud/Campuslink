-- Owner-approved maintenance only, before the Phase 4A Marketplace migrations.
-- Stop privileged writers and drain in-flight Storage operations separately.
begin;
set local lock_timeout = '5s';

do $$
begin
  if current_user <> 'postgres' or to_regprocedure('public.get_marketplace_sellers()') is null
     or to_regprocedure('public.get_marketplace_sellers_for_listings(uuid[])') is not null then
    raise exception 'Unexpected Marketplace baseline. Verify installation state before applying the hold.';
  end if;
  if not exists(select from pg_class where oid = 'public.marketplace_listings'::regclass and relrowsecurity)
     or not exists(select from pg_class where oid = 'storage.objects'::regclass and relrowsecurity)
     or not exists(select from storage.buckets where id = 'marketplace-images' and public is false) then
    raise exception 'Require existing RLS and the private Marketplace bucket.';
  end if;
end $$;

create policy marketplace_incident_hold on public.marketplace_listings
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy marketplace_media_incident_hold on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id is distinct from 'marketplace-images')
  with check (bucket_id is distinct from 'marketplace-images');

revoke execute on function public.get_marketplace_sellers() from authenticated;
do $$
begin
  if has_function_privilege('authenticated','public.get_marketplace_sellers()','EXECUTE')
     or has_function_privilege('anon','public.get_marketplace_sellers()','EXECUTE') then
    raise exception 'The legacy seller RPC still has an effective client grant.';
  end if;
end $$;

commit;
