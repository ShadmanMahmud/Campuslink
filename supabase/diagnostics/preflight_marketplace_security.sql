-- Run one result set at a time. No application records or routine bodies returned.
begin read only;
with marker(version, expected_name, present) as (values
 ('20261204000300','Event execution',to_regprocedure('public.control_club_event_execution(uuid,bigint,text,boolean,boolean)') is not null),
 ('20261205000000','Profile hardening',to_regprocedure('campuslink_private.profile_insert_matches_verified_identity(uuid,text,text,text)') is not null),
 ('20261211000100','Attendance',to_regprocedure('public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)') is not null),
 ('20261212000100','Student Entry',to_regprocedure('campuslink_private.student_profile_complete(uuid)') is not null),
 ('20261212000200','Academic Forums',to_regclass('campuslink_private.academic_questions') is not null),
 ('20261212000300','Messaging',to_regclass('campuslink_private.message_threads') is not null),
 ('20261212000400','Club Communication',to_regprocedure('public.campuslink_club_contacts(uuid,boolean)') is not null),
 ('20261212000500','Announcements',to_regclass('campuslink_private.university_announcements') is not null),
 ('20261212000600','Messaging capabilities',to_regprocedure('public.campuslink_club_message_targets(uuid,uuid[],boolean)') is not null),
 ('20261212000700','Home',to_regprocedure('public.campuslink_home_club_posts()') is not null),
 ('20261212000800','Administrator inspection',to_regprocedure('public.campuslink_admin_marketplace(text,text,text,text,integer,uuid)') is not null),
 ('20261212000900','Audit reads',to_regprocedure('public.campuslink_admin_audit(text,text,timestamptz,timestamptz,integer,uuid)') is not null),
 ('20261212001000','Marketplace database security',to_regprocedure('public.get_marketplace_sellers_for_listings(uuid[])') is not null),
 ('20261212001100','Marketplace Storage security',to_regclass('campuslink_private.marketplace_image_publications') is not null)
), roles(name) as (values ('anon'),('authenticated'),('service_role'),('supabase_auth_admin')),
relations as (
 select c.*,n.nspname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and
 (n.nspname='campuslink_private' or (n.nspname='public' and
  (c.relname in ('profiles','marketplace_listings','clubs') or c.relname like 'club!_%' escape '!'))
  or (n.nspname='storage' and c.relname in ('objects','buckets')))
), non_dml(privilege) as (
 values ('TRUNCATE'),('REFERENCES'),('TRIGGER')
 union all select 'MAINTAIN' where current_setting('server_version_num')::int>=170000
), findings as (
 select 'environment' as section,jsonb_build_object('postgres',current_setting('server_version'),
   'migration_tracking_exists',to_regclass('supabase_migrations.schema_migrations') is not null,
   'api_schema_hint',nullif(current_setting('pgrst.db_schemas',true),'')) as metadata
 union all select 'version_markers',to_jsonb(m) from marker m
 union all select 'relation_acl',jsonb_build_object('relation',r.nspname||'.'||r.relname,'owner',pg_get_userbyid(r.relowner),
  'role',a.name,'rls',r.relrowsecurity,'effective',array(select privilege from non_dml
    where has_table_privilege(a.name,r.oid,privilege)),
  'schema_usage',has_schema_privilege(a.name,r.relnamespace,'USAGE'),
  'direct',r.relacl,'effective_column_references',has_any_column_privilege(a.name,r.oid,'REFERENCES'))
 from relations r cross join roles a
 where r.relname in ('profiles','marketplace_listings','platform_administrators','objects','buckets')
   or exists(select from non_dml where has_table_privilege(a.name,r.oid,privilege))
   or has_any_column_privilege(a.name,r.oid,'REFERENCES')
 union all select 'column_acl',jsonb_build_object('relation',r.nspname||'.'||r.relname,'column',c.attname,'direct',c.attacl,
  'authenticated_insert',has_column_privilege('authenticated',r.oid,c.attnum,'INSERT'),
  'authenticated_update',has_column_privilege('authenticated',r.oid,c.attnum,'UPDATE'))
 from relations r join pg_attribute c on c.attrelid=r.oid and c.attnum>0 and not c.attisdropped
 where r.relname in ('profiles','marketplace_listings') or c.attacl is not null
 union all select 'default_acl',jsonb_build_object('owner',pg_get_userbyid(d.defaclrole),'schema',n.nspname,
  'type',d.defaclobjtype,'acl',d.defaclacl)
 from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
 where d.defaclnamespace=0 or n.nspname in ('public','campuslink_private','storage')
 union all select 'function_acl',jsonb_build_object('schema',n.nspname,'signature',p.proname||'('||oidvectortypes(p.proargtypes)||')',
   'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,
   'empty_search_path',coalesce('search_path=""'=any(p.proconfig),false),
   'anon',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
   'service_role',has_function_privilege('service_role',p.oid,'EXECUTE'),
   'definition_fingerprint',md5(pg_get_functiondef(p.oid)))
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.prokind='f' and (
   (n.nspname in ('public','campuslink_private') and p.prosecdef
    and (p.proname ~ '(club|event|venue|attendance|marketplace|profile|student|administrator|audit)' or p.proname like 'campuslink%')
    and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e'))
   or (n.nspname='storage' and p.proname in ('allow_any_operation','allow_only_operation')))
 union all select 'constraints',jsonb_build_object('relation',c.conrelid::regclass::text,'name',c.conname,
  'validated',c.convalidated,'fingerprint',md5(pg_get_constraintdef(c.oid)))
 from pg_constraint c where c.conrelid in ('public.profiles'::regclass,'public.marketplace_listings'::regclass)
 union all select 'policies',jsonb_build_object('schema',schemaname,'relation',tablename,'policy',policyname,
  'mode',permissive,'roles',roles,'command',cmd,'using_fingerprint',md5(qual),'check_fingerprint',md5(with_check))
 from pg_policies
 where (schemaname='public' and tablename in ('profiles','marketplace_listings'))
    or (schemaname='storage' and tablename in ('objects','buckets'))
 union all select 'install_objects',jsonb_build_object('table',tgrelid::regclass::text,'trigger',tgname,'enabled',tgenabled)
 from pg_trigger where not tgisinternal and tgrelid in ('public.profiles'::regclass,'public.marketplace_listings'::regclass,to_regclass('public.clubs'))
)
select section,metadata from findings order by section,metadata::text;
rollback;
