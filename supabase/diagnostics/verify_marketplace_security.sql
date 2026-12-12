-- One result set. Run after each security migration and inspect its section.
begin read only;
with roles(r) as (values ('anon'),('authenticated'),('service_role')),
checks(area, check_name, passed) as (
 values
 ('profile','Identity insert guard', exists(select from pg_policies
  where schemaname='public' and tablename='profiles' and policyname='profile_insert_verified_identity' and permissive='RESTRICTIVE')),
 ('profile','Editable name and course only',has_column_privilege('authenticated','public.profiles','full_name','UPDATE')
  and has_column_privilege('authenticated','public.profiles','course','UPDATE')
  and not exists(select from unnest(array['id','email','student_id','created_at','university']) c(name)
   where has_column_privilege('authenticated','public.profiles',name,'UPDATE'))),
 ('entry','Signup hook limited to Auth service',coalesce(
  has_function_privilege('supabase_auth_admin',to_regprocedure('public.require_campuslink_signup_domain(jsonb)'),'EXECUTE')
  and not has_function_privilege('authenticated',to_regprocedure('public.require_campuslink_signup_domain(jsonb)'),'EXECUTE')
  and not has_function_privilege('anon',to_regprocedure('public.require_campuslink_signup_domain(jsonb)'),'EXECUTE'),false)),
 ('database','Marketplace eligibility guards',4=(select count(*) from pg_policies
  where schemaname='public' and tablename='marketplace_listings' and permissive='RESTRICTIVE'
    and policyname in ('marketplace_eligible_read','marketplace_eligible_insert','marketplace_eligible_edit','marketplace_eligible_delete'))),
 ('database','No arbitrary listing identity or initial status',not exists(
  select from (values ('id','INSERT'),('status','INSERT'),('created_at','INSERT'),('id','UPDATE'),('seller_id','UPDATE'),
    ('created_at','UPDATE')) c(column_name,privilege)
  where has_column_privilege('authenticated','public.marketplace_listings',c.column_name,c.privilege))),
 ('database','Scoped seller RPC and legacy inaccessible',coalesce(
  has_function_privilege('authenticated',to_regprocedure('public.get_marketplace_sellers_for_listings(uuid[])'),'EXECUTE')
  and not exists(select from roles where has_function_privilege(r,to_regprocedure('public.get_marketplace_sellers()'),'EXECUTE')),false)),
 ('database','Private administrator ACL intact',not exists(select from roles
  where has_any_column_privilege(r,'campuslink_private.platform_administrators','SELECT,INSERT,UPDATE,REFERENCES')
    or has_table_privilege(r,'campuslink_private.platform_administrators','DELETE,TRUNCATE,TRIGGER'))),
 ('storage','Private bucket with reviewed limits',exists(select from storage.buckets where id='marketplace-images'
    and public is false and file_size_limit=5242880 and cardinality(allowed_mime_types)=3
    and allowed_mime_types @> array['image/jpeg','image/png','image/webp'])),
 ('storage','Restrictive object guards',5=(select count(*) from pg_policies where schemaname='storage' and tablename='objects'
  and permissive='RESTRICTIVE' and policyname in ('marketplace_image_no_anon','marketplace_image_read_guard',
    'marketplace_image_insert_guard','marketplace_image_no_replace','marketplace_image_hold_bytes'))),
 ('storage','Reference trigger enabled',exists(select from pg_trigger where tgrelid='public.marketplace_listings'::regclass
  and tgname='marketplace_validate_images' and tgenabled='O')),
 ('storage','Private publication registry',exists(select from pg_class c
  where oid=to_regclass('campuslink_private.marketplace_image_publications') and relrowsecurity
    and not exists(select from roles where has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))))
 union all select 'privileges',t.name||' grants for '||r,
  not has_table_privilege(r,t.name,'TRUNCATE,REFERENCES,TRIGGER')
  and not has_any_column_privilege(r,t.name,'REFERENCES')
  and case when current_setting('server_version_num')::int>=170000 then not has_table_privilege(r,t.name,'MAINTAIN') else true end
 from roles cross join (values ('public.profiles'),('public.marketplace_listings')) t(name)
)
select area,check_name,case when passed then 'PASS' else 'FAIL' end as result from checks
union all select 'overall','Security controls',case when bool_and(coalesce(passed,false)) then 'PASS' else 'FAIL' end from checks
order by 1,2;
rollback;
