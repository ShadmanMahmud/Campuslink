-- Run as postgres. First use 'preflight'. After all three Stage 2B migrations,
-- rerun with expected_phase changed to 'installed'. Compare the baseline JSONs.
begin transaction read only;
set local search_path = pg_catalog;

do $$
declare
  expected_phase constant text := 'preflight';
  api_role text;
  privilege text;
  signature text;
  routine oid;
  photo_tables constant text[] := array[
    'identity_photo_rollout','identity_photo_slots','identity_photo_assets',
    'identity_photo_reservation_actors','identity_photo_preferences','club_branding_delegations',
    'identity_photo_audit','identity_photo_cleanup','identity_photo_reports'];
  photo_buckets constant text[] := array['student-avatars','club-avatars','club-covers'];
  client_rpcs constant text[] := array[
    'set_club_branding_permission(uuid,uuid,boolean)','set_my_avatar_feature_visibility(boolean)',
    'get_identity_photo(text,uuid)','reserve_identity_photo(text,uuid,bigint,uuid,text)',
    'abandon_identity_photo(uuid)','finalize_identity_photo(uuid,bigint)',
    'remove_identity_photo(text,uuid,bigint)','report_identity_photo(uuid,text)',
    'remove_reported_identity_photo(uuid,text)','get_pending_identity_photo_reports(integer,integer)',
    'identity_photo_object_access(text,text,text)'];
  worker_rpcs constant text[] := array[
    'get_identity_photo_validation_job(uuid)','record_identity_photo_validation(uuid,boolean,integer,integer,integer)',
    'claim_identity_photo_cleanup(integer)','finish_identity_photo_cleanup(uuid,text,uuid,boolean)'];
  helpers constant text[] := array[
    'is_verified_student()','is_verified_student(uuid)','is_platform_administrator()',
    'officer_membership_current(uuid,uuid,uuid,timestamp with time zone)'];
begin
  if expected_phase not in ('preflight','installed') or current_user <> 'postgres' then
    raise exception 'Use postgres and select either preflight or installed.';
  end if;
  if (select count(*) from pg_class where oid in (
    'public.profiles'::regclass,'public.clubs'::regclass,'storage.buckets'::regclass,'storage.objects'::regclass
  ) and relrowsecurity) <> 4
    or not exists (select 1 from pg_attribute where attrelid='public.clubs'::regclass
      and attname='leadership_revision' and atttypid='uuid'::regtype and attnotnull and not attisdropped)
    or to_regclass('public.club_membership_terms') is null
    or to_regclass('public.club_officer_appointments') is null
    or to_regprocedure('storage.allow_only_operation(text)') is null
    or to_regprocedure('storage.allow_any_operation(text[])') is null then
    raise exception 'Required Club, leadership or Storage prerequisites differ from the reviewed schema.';
  end if;
  foreach signature in array helpers loop
    if to_regprocedure('campuslink_private.' || signature) is null then
      raise exception 'Missing required helper %.', signature;
    end if;
  end loop;
  if not exists (
    select 1 from pg_proc p join pg_language l on l.oid=p.prolang
    join pg_class profiles on profiles.oid='public.profiles'::regclass
    where p.oid=to_regprocedure('public.get_marketplace_sellers()')
      and pg_get_userbyid(p.proowner)='postgres'
      and (not profiles.relforcerowsecurity and profiles.relowner=p.proowner
        or exists (select 1 from pg_roles r where r.oid=p.proowner and (r.rolsuper or r.rolbypassrls)))
      and l.lanname='sql' and p.provolatile='s' and p.prosecdef
      and 'search_path=""'=any(p.proconfig)
      and pg_get_function_result(p.oid)='TABLE(id uuid, full_name text, university text)'
      and has_function_privilege('authenticated',p.oid,'EXECUTE')
      and not has_function_privilege('anon',p.oid,'EXECUTE')
  ) or to_regclass('public.marketplace_listings') is null then
    raise exception 'The Marketplace seller contract differs from the reviewed metadata.';
  end if;
  if not has_table_privilege('authenticated','public.profiles','SELECT')
    or (select count(*) from pg_policies where schemaname='public' and tablename='profiles'
      and permissive='PERMISSIVE' and roles='{authenticated}'::name[]
      and (policyname,cmd,coalesce(md5(qual),''),coalesce(md5(with_check),'')) in (
        ('Students can view own profile','SELECT','c778c06b8b516cb97a96969fe120a0e0',''),
        ('Students can create own profile','INSERT','','67a6dba32bee319757db13419744a360'),
        ('Students can update own profile','UPDATE','c778c06b8b516cb97a96969fe120a0e0','67a6dba32bee319757db13419744a360'))) <> 3 then
    raise exception 'Expected authenticated profile grants or legacy policies are missing.';
  end if;
  if (select count(*) from storage.buckets where id in ('marketplace-images','club-post-images','club-event-images')
    and public is false and file_size_limit=5242880
    and allowed_mime_types @> array['image/jpeg','image/png','image/webp'] and cardinality(allowed_mime_types)=3) <> 3 then
    raise exception 'The existing private image bucket configuration differs from the reviewed baseline.';
  end if;
  foreach api_role in array array['anon','authenticated','service_role'] loop
    foreach privilege in array array['TRUNCATE','TRIGGER','REFERENCES','MAINTAIN'] loop
      if privilege='MAINTAIN' and current_setting('server_version_num')::integer < 170000 then
        continue;
      end if;
      if has_table_privilege(api_role,'public.profiles',privilege) <> (expected_phase='preflight') then
        raise exception 'Unexpected profile % privilege for % in %.',privilege,api_role,expected_phase;
      end if;
    end loop;
  end loop;

  if expected_phase='preflight' then
    if not has_table_privilege('authenticated','public.profiles','INSERT')
      or not has_table_privilege('authenticated','public.profiles','UPDATE')
      or exists(select 1 from pg_attribute where attrelid='public.profiles'::regclass
        and attnum>0 and not attisdropped and attacl is not null)
      or (select count(*) from pg_policies where schemaname='public' and tablename='profiles') <> 3 then
      raise exception 'Profile policies or ACLs differ from the reviewed pre-installation configuration.';
    end if;
    if exists (
      select 1 from pg_class c cross join lateral aclexplode(c.relacl) acl
      left join pg_roles r on r.oid=acl.grantee
      where c.oid='public.profiles'::regclass and acl.grantee<>c.relowner
        and (acl.grantor<>c.relowner or acl.is_grantable or r.rolname is null
          or not ((r.rolname in ('anon','authenticated','service_role')
              and acl.privilege_type in ('MAINTAIN','REFERENCES','TRIGGER','TRUNCATE'))
            or (r.rolname='authenticated' and acl.privilege_type in ('SELECT','INSERT','UPDATE'))))
    ) or (select count(*) from pg_class c cross join lateral aclexplode(c.relacl) acl
      where c.oid='public.profiles'::regclass and acl.grantee<>c.relowner)
      <> (case when current_setting('server_version_num')::integer>=170000 then 15 else 12 end) then
      raise exception 'Direct profile ACL entries differ from the reviewed grant sources.';
    end if;
    if exists(select 1 from storage.buckets where id=any(photo_buckets) or name=any(photo_buckets))
      or to_regprocedure('campuslink_private.profile_insert_matches_verified_identity(uuid,text,text,text)') is not null then
      raise exception 'A Stage 2B object already exists. Check for a partial installation.';
    end if;
    foreach signature in array photo_tables loop
      if to_regclass('campuslink_private.' || signature) is not null then
        raise exception 'Photo table % already exists.',signature;
      end if;
    end loop;
    foreach signature in array client_rpcs || worker_rpcs loop
      if to_regprocedure('public.' || signature) is not null then
        raise exception 'Photo RPC % already exists.',signature;
      end if;
    end loop;
  else
    if (select count(*) from pg_policies where schemaname='public' and tablename='profiles') <> 5
      or (select count(*) from pg_policies where schemaname='public' and tablename='profiles'
        and permissive='RESTRICTIVE' and roles='{authenticated}'::name[]
        and (policyname,cmd) in (('profile_insert_verified_identity','INSERT'),('profile_edit_verified_owner','UPDATE'))) <> 2
      or exists (
        select 1 from pg_attribute a cross join unnest(array['anon','authenticated','service_role']) r(role_name)
        where a.attrelid='public.profiles'::regclass and a.attnum>0 and not a.attisdropped
          and (has_column_privilege(r.role_name,a.attrelid,a.attnum,'INSERT') <>
              (r.role_name='authenticated' and a.attname in ('id','university','student_id','email','full_name','course'))
            or has_column_privilege(r.role_name,a.attrelid,a.attnum,'UPDATE') <>
              (r.role_name='authenticated' and a.attname in ('full_name','course'))
            or has_column_privilege(r.role_name,a.attrelid,a.attnum,'REFERENCES'))
      ) then
      raise exception 'Profile hardening policies or effective grants are incomplete.';
    end if;
    foreach signature in array photo_tables loop
      if not exists (select 1 from pg_class c where c.oid=to_regclass('campuslink_private.' || signature)
        and pg_get_userbyid(c.relowner)='postgres' and c.relrowsecurity
        and not exists(select 1 from unnest(array['anon','authenticated','service_role']) r(role_name)
          where has_table_privilege(r.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_any_column_privilege(r.role_name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) then
        raise exception 'Missing or exposed private relation %.',signature;
      end if;
    end loop;
    if (select count(*) from campuslink_private.identity_photo_rollout) <> 1
      or exists(select 1 from campuslink_private.identity_photo_rollout where uploads_enabled is distinct from false) then
      raise exception 'The identity photo rollout flag must be false.';
    end if;
    -- Compare the reviewed gate bodies without executing identity or Storage reads.
    if exists (
      select 1 from (values
        ('campuslink_private.identity_photo_can_read(text,uuid)','2eafbc740f6ce54f30681e9027743c22'),
        ('campuslink_private.identity_photo_require_uploads()','4b411de08317f576134b97654bd02ba0'),
        ('public.identity_photo_object_access(text,text,text)','a4400e7c2477fd45339d18a6f5ef5048')
      ) expected(signature,fingerprint)
      left join pg_proc p on p.oid=to_regprocedure(expected.signature)
      where md5(replace(p.prosrc,chr(13),'')) is distinct from expected.fingerprint
    ) then
      raise exception 'A reviewed avatar or upload authorization gate differs from the installed definition.';
    end if;
    foreach signature in array client_rpcs || worker_rpcs loop
      routine := to_regprocedure('public.' || signature);
      if not exists(select 1 from pg_proc p where p.oid=routine
        and pg_get_userbyid(p.proowner)='postgres' and p.prosecdef and 'search_path=""'=any(p.proconfig)
        and not has_function_privilege('anon',p.oid,'EXECUTE')
        and has_function_privilege('authenticated',p.oid,'EXECUTE')=(signature=any(client_rpcs))
        and has_function_privilege('service_role',p.oid,'EXECUTE')=(signature=any(worker_rpcs))) then
        raise exception 'Unexpected owner, search path or API grants for %.',signature;
      end if;
    end loop;
    if (select count(*) from storage.buckets where id=any(photo_buckets) and name=id and public is false
      and file_size_limit=case when id='club-covers' then 2097152 else 524288 end
      and cardinality(allowed_mime_types)=3 and allowed_mime_types @> array['image/jpeg','image/png','image/webp']
      and to_jsonb(buckets)->>'lifecycle_configuration' is null) <> 3
      or (select count(*) from pg_policies where schemaname='storage' and permissive='RESTRICTIVE'
        and (tablename,policyname,cmd,(select array_agg(role_name order by role_name) from unnest(roles) role_name)) in (
          ('objects','identity_photo_read_guard','SELECT','{authenticated}'::name[]),
          ('objects','identity_photo_upload_guard','INSERT','{authenticated}'::name[]),
          ('objects','identity_photo_no_update','UPDATE','{authenticated}'::name[]),
          ('objects','identity_photo_no_delete','DELETE','{authenticated}'::name[]),
          ('objects','identity_photo_no_anon','ALL','{anon}'::name[]),
          ('buckets','identity_photo_bucket_admin_guard','ALL','{anon,authenticated}'::name[])
        )) <> 6
      or (select count(*) from pg_policies where schemaname='storage' and tablename='objects'
        and permissive='PERMISSIVE' and roles='{authenticated}'::name[]
        and (policyname,cmd) in (('identity_photo_read','SELECT'),('identity_photo_upload','INSERT'))) <> 2 then
      raise exception 'Photo bucket configuration or Storage policies are incomplete.';
    end if;
  end if;
  raise notice 'Stage 2B % PASS.',expected_phase;
end $$;

select case when to_regclass('campuslink_private.identity_photo_rollout') is null
    then 'preflight' else 'installed' end as phase, 'PASS' as result,
  jsonb_build_object(
    'marketplace_rpc', (select md5(jsonb_build_array(pg_get_functiondef(p.oid),p.proowner,p.proacl)::text)
      from pg_proc p where p.oid='public.get_marketplace_sellers()'::regprocedure),
    'existing_policies', (select jsonb_object_agg(schemaname||'.'||tablename||'.'||policyname,md5(to_jsonb(p)::text))
      from pg_policies p where (schemaname,tablename) in
        (('public','profiles'),('public','clubs'),('storage','buckets'),('storage','objects'))
        and policyname not like 'identity_photo_%'
        and policyname not in ('profile_insert_verified_identity','profile_edit_verified_owner')),
    'existing_image_buckets', (select jsonb_object_agg(id,md5(to_jsonb(b)::text)) from storage.buckets b
      where id in ('marketplace-images','club-post-images','club-event-images'))
  ) as baseline,
  (select jsonb_object_agg(id,to_jsonb(b)->'versioning_status') from storage.buckets b
    where id in ('student-avatars','club-avatars','club-covers')) as photo_bucket_versioning;
rollback;
