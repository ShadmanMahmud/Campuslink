-- One result set. Default is fresh-install exceptions and summaries.
-- After a verified install, list its version in installed_versions to check presence.
-- Change show_detail to true to enumerate table, column and routine ACLs.
begin read only;
with settings(show_detail,installed_versions) as (values (false,array[]::text[])),
roles(name) as (values ('anon'),('authenticated'),('service_role'),('supabase_auth_admin')),
manifest(version,kind,parent,name,allowed_role,constraints) as (values
  ('20261205000000','function','campuslink_private','profile_insert_matches_verified_identity','authenticated',0),
  ('20261205000000','policy','public.profiles','profile_insert_verified_identity','',0),
  ('20261205000000','policy','public.profiles','profile_edit_verified_owner','',0),
  ('20261211000100','function','public','get_club_event_attendance_roster','authenticated',0),
  ('20261211000100','index','public.club_event_registrations','club_event_confirmed_roster_page','',0),
  ('20261211000100','index','public.club_event_cancellation_cohort','club_event_cancelled_roster_page','',0),
  ('20261211000100','index','campuslink_private.event_execution_audit','event_execution_walk_in_registration','',0),
  ('20261212000100','function','public','require_campuslink_signup_domain','supabase_auth_admin',0),
  ('20261212000100','function','campuslink_private','student_profile_complete','',0),
  ('20261212000200','function','campuslink_private','require_academic_forum_access','',0),
  ('20261212000200','function','campuslink_private','academic_question_record','',0),
  ('20261212000200','function','public','list_academic_questions','authenticated',0),
  ('20261212000200','function','public','list_academic_modules','authenticated',0),
  ('20261212000200','function','campuslink_private','academic_reply_record','',0),
  ('20261212000200','function','public','read_academic_question','authenticated',0),
  ('20261212000200','function','public','write_academic_forum','authenticated',0),
  ('20261212000200','table','campuslink_private.academic_questions','','',5),
  ('20261212000200','table','campuslink_private.academic_replies','','',6),
  ('20261212000200','table','campuslink_private.academic_archives','','',3),
  ('20261212000200','index','campuslink_private.academic_questions','academic_questions_recent','',0),
  ('20261212000200','index','campuslink_private.academic_questions','academic_questions_author','',0),
  ('20261212000200','index','campuslink_private.academic_questions','academic_questions_module','',0),
  ('20261212000200','index','campuslink_private.academic_replies','academic_replies_thread','',0),
  ('20261212000200','index','campuslink_private.academic_replies','academic_replies_author','',0),
  ('20261212000300','function','campuslink_private','create_club_message_group','',0),
  ('20261212000300','function','campuslink_private','club_message_start','',0),
  ('20261212000300','function','campuslink_private','message_access','',0),
  ('20261212000300','function','campuslink_private','message_json','',0),
  ('20261212000300','function','public','open_campuslink_message','authenticated',0),
  ('20261212000300','function','campuslink_private','thread_header','',0),
  ('20261212000300','function','public','campuslink_message_inbox','authenticated',0),
  ('20261212000300','function','public','campuslink_message_history','authenticated',0),
  ('20261212000300','function','public','campuslink_message_mutation','authenticated',0),
  ('20261212000300','function','public','lookup_official_message_students','authenticated',0),
  ('20261212000300','function','public','campuslink_message_reports','authenticated',0),
  ('20261212000300','table','campuslink_private.message_threads','','',5),
  ('20261212000300','table','campuslink_private.messages','','',7),
  ('20261212000300','table','campuslink_private.message_reads','','',2),
  ('20261212000300','table','campuslink_private.message_removals','','',2),
  ('20261212000300','table','campuslink_private.message_reports','','',5),
  ('20261212000300','index','campuslink_private.message_threads','message_threads_recipient','',0),
  ('20261212000300','index','campuslink_private.message_threads','message_threads_initiator','',0),
  ('20261212000300','trigger','public.clubs','create_club_message_group','',0),
  ('20261212000400','function','public','campuslink_club_summaries','authenticated',0),
  ('20261212000400','function','public','campuslink_club_contacts','authenticated',0),
  ('20261212000500','function','public','list_university_announcements','authenticated',0),
  ('20261212000500','function','public','save_university_announcement','authenticated',0),
  ('20261212000500','table','campuslink_private.university_announcements','','',4),
  ('20261212000500','table','campuslink_private.university_announcement_audit','','',2),
  ('20261212000500','index','campuslink_private.university_announcements','university_announcements_publication','',0),
  ('20261212000600','function','campuslink_private','can_contact_club','',0),
  ('20261212000600','function','public','campuslink_club_message_targets','authenticated',0),
  ('20261212000600','column','campuslink_private.messages','request_digest','',0),
  ('20261212000700','function','public','campuslink_home_club_posts','authenticated',0),
  ('20261212000800','function','public','campuslink_admin_students','authenticated',0),
  ('20261212000800','function','public','campuslink_admin_programmes','authenticated',0),
  ('20261212000800','function','public','campuslink_admin_marketplace','authenticated',0),
  ('20261212000900','function','public','campuslink_admin_audit','authenticated',0),
  ('20261212001000','function','campuslink_private','marketplace_eligible','authenticated',0),
  ('20261212001000','function','campuslink_private','check_marketplace_writer','',0),
  ('20261212001000','function','public','get_marketplace_sellers_for_listings','authenticated',0),
  ('20261212001000','policy','public.profiles','profile_read_verified_self','',0),
  ('20261212001000','policy','public.marketplace_listings','marketplace_eligible_read','',0),
  ('20261212001000','policy','public.marketplace_listings','marketplace_eligible_insert','',0),
  ('20261212001000','policy','public.marketplace_listings','marketplace_eligible_edit','',0),
  ('20261212001000','policy','public.marketplace_listings','marketplace_eligible_delete','',0),
  ('20261212001000','trigger','public.marketplace_listings','marketplace_check_writer','',0),
  ('20261212001100','function','campuslink_private','marketplace_image_path','',0),
  ('20261212001100','function','campuslink_private','validate_marketplace_images','',0),
  ('20261212001100','function','campuslink_private','marketplace_image_read','authenticated',0),
  ('20261212001100','function','campuslink_private','marketplace_image_upload','authenticated',0),
  ('20261212001100','table','campuslink_private.marketplace_image_publications','','',1),
  ('20261212001100','table','campuslink_private.marketplace_image_policy_epoch','','',2),
  ('20261212001100','trigger','public.marketplace_listings','marketplace_validate_images','',0),
  ('20261212001100','policy','storage.objects','marketplace_image_no_anon','',0),
  ('20261212001100','policy','storage.objects','marketplace_image_read_guard','',0),
  ('20261212001100','policy','storage.objects','marketplace_image_insert_guard','',0),
  ('20261212001100','policy','storage.objects','marketplace_image_no_replace','',0),
  ('20261212001100','policy','storage.objects','marketplace_image_hold_bytes','',0),
  ('20261212001100','policy','storage.buckets','marketplace_bucket_no_client_update','',0),
  ('20261212001100','policy','storage.buckets','marketplace_bucket_no_client_insert','',0),
  ('20261212001100','policy','storage.buckets','marketplace_bucket_no_client_delete','',0)
), object_state as (
 select m.*, case when m.kind='function' then exists (
   select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname=m.parent and p.proname=m.name and p.prokind='f')
 else case m.kind
   when 'table' then exists(select from pg_class c where c.oid=to_regclass(m.parent) and c.relkind in ('r','p'))
   when 'index' then exists(select from pg_index i join pg_class c on c.oid=i.indexrelid
     where i.indrelid=to_regclass(m.parent) and c.relname=m.name)
   when 'trigger' then exists(select from pg_trigger where tgrelid=to_regclass(m.parent) and tgname=m.name and not tgisinternal)
   when 'policy' then exists(select from pg_policy where polrelid=to_regclass(m.parent) and polname=m.name)
   when 'column' then exists(select from pg_attribute where attrelid=to_regclass(m.parent) and attname=m.name
     and attnum>0 and not attisdropped)
 end end as present,
 case m.kind
   when 'table' then (select c.relrowsecurity and m.constraints <= (select count(*) from pg_constraint k
      where k.conrelid=c.oid and k.convalidated and k.contype in ('p','f','u','c'))
     from pg_class c where c.oid=to_regclass(m.parent))
   when 'index' then exists(select from pg_index i join pg_class c on c.oid=i.indexrelid
     where i.indrelid=to_regclass(m.parent) and c.relname=m.name and i.indisvalid and i.indisready)
   when 'trigger' then exists(select from pg_trigger where tgrelid=to_regclass(m.parent) and tgname=m.name and tgenabled in ('O','A'))
   when 'function' then (select count(*)=1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname=m.parent and p.proname=m.name and p.prokind='f')
   else true end as usable
 from manifest m
), relation_scope as (
 -- Marketplace/Profiles are confirmed hosted contracts. All non-extension
 -- postgres-owned public tables are included, independent of naming prefix.
 select c.*,n.nspname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and
   (n.nspname='campuslink_private' or (n.nspname='public' and
     (pg_get_userbyid(c.relowner)='postgres' or c.relname in ('profiles','marketplace_listings','clubs')
      or c.relname like 'club!_%' escape '!' or c.relname like 'university!_%' escape '!')))
 and not exists(select from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
), relation_permissions as (
 select c.*,r.name as role_name,
   array(select p from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
     where has_table_privilege(r.name,c.oid,p)) as effective
 from relation_scope c cross join roles r
), routine_permissions as (
 select m.*,p.oid,p.proowner,p.proacl,p.proconfig,r.name as role_name,
  has_function_privilege(r.name,p.oid,'EXECUTE') as effective,
  exists(select from aclexplode(nullif(coalesce(p.proacl,acldefault('f',p.proowner)),'{}'::aclitem[])) a
     where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
 from (select * from manifest where kind='function'
   union all select 'baseline','function','public','run_club_event_maintenance','service_role',0) m
 join pg_namespace n on n.nspname=m.parent
 join pg_proc p on p.pronamespace=n.oid and p.proname=m.name and p.prokind='f'
 cross join roles r
), results(section,status,details) as (
 select 'installation',case
   when bool_and(present and coalesce(usable,false)) and version=any(s.installed_versions) then 'PASS'
   when not bool_or(present) and not(version=any(s.installed_versions)) then 'PASS'
   when bool_and(present and coalesce(usable,false)) then 'REVIEW REQUIRED'
   else 'BLOCKER' end,
  jsonb_build_object('version',version,'present',count(*) filter(where present),'expected',count(*),
   'expected_installed',version=any(s.installed_versions),
   'related_objects',coalesce(jsonb_agg(kind||' '||parent||case when name='' then '' else '.'||name end
     order by kind,parent,name) filter(where present and not(version=any(s.installed_versions))
       or version=any(s.installed_versions) and (not present or not coalesce(usable,false))),'[]'::jsonb))
 from object_state cross join settings s group by version,s.installed_versions
 union all
 select 'relation scope','PASS',jsonb_build_object('schema',nspname,'tables_inspected',count(*))
 from relation_scope group by nspname
 union all
 select 'schema ACL',case when has_schema_privilege(r.name,n.oid,'CREATE') then 'BLOCKER'
   when has_schema_privilege(r.name,n.oid,'USAGE') then 'EXPECTED PRIVILEGE' else 'PASS' end,
  jsonb_build_object('schema',n.nspname,'role',r.name,'usage',has_schema_privilege(r.name,n.oid,'USAGE'),
   'create',has_schema_privilege(r.name,n.oid,'CREATE'),'acl',n.nspacl)
 from pg_namespace n cross join roles r where n.nspname in ('public','campuslink_private')
 union all
 select 'table ACL',case when cardinality(c.effective)=0 and c.relrowsecurity then 'PASS'
   when c.nspname='campuslink_private' and cardinality(c.effective)>0 then 'BLOCKER'
   when c.role_name='anon' and cardinality(c.effective)>0 then 'BLOCKER'
   when c.relrowsecurity and c.role_name='authenticated' and c.relname in ('profiles','marketplace_listings')
     and c.effective <@ array['SELECT','INSERT','UPDATE','DELETE'] then 'EXPECTED PRIVILEGE'
   else 'REVIEW REQUIRED' end,
  jsonb_build_object('table',c.nspname||'.'||c.relname,'role',c.role_name,'owner',pg_get_userbyid(c.relowner),
   'effective',c.effective,'direct_acl',c.relacl,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity)
 from relation_permissions c cross join settings s
 where s.show_detail or not c.relrowsecurity or (cardinality(c.effective)>0 and
    (c.nspname='campuslink_private' or c.role_name<>'authenticated'
     or not(c.effective <@ array['SELECT','INSERT','UPDATE','DELETE'])))
   or exists(select from aclexplode(nullif(c.relacl,'{}'::aclitem[])) a
      where cardinality(c.effective)>0 and case when a.grantee=0 then true
        else a.grantee<>c.relowner and a.grantee<>to_regrole(c.role_name)
         and pg_has_role(to_regrole(c.role_name),a.grantee,'USAGE') end)
 union all
 select 'column ACL',case when c.nspname='campuslink_private' or c.role_name='anon' then 'BLOCKER'
   when c.role_name='authenticated' and c.relname in ('profiles','marketplace_listings')
     and p.effective <@ array['SELECT','INSERT','UPDATE'] then 'EXPECTED PRIVILEGE' else 'REVIEW REQUIRED' end,
  jsonb_build_object('table',c.nspname||'.'||c.relname,'column',a.attname,'role',c.role_name,
    'effective',p.effective,'direct_acl',a.attacl)
 from relation_permissions c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
 cross join settings s cross join lateral (
  select array(select v from unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) v
      where has_column_privilege(c.role_name,c.oid,a.attnum,v)
        and (s.show_detail or not(v=any(c.effective)))) as effective
 ) p
 where cardinality(p.effective)>0
 union all
 select 'function ACL',case when p.public_execute or p.effective<>(p.role_name=p.allowed_role)
   or not coalesce('search_path=""'=any(p.proconfig),false) then 'BLOCKER'
   when p.effective then 'EXPECTED PRIVILEGE' else 'PASS' end,
  jsonb_build_object('function',p.oid::regprocedure::text,'role',p.role_name,'effective',p.effective,
   'expected',p.role_name=p.allowed_role,'public_execute',p.public_execute,'direct_acl',p.proacl,
   'owner',pg_get_userbyid(p.proowner),'empty_search_path',coalesce('search_path=""'=any(p.proconfig),false),
   'fingerprint',md5(pg_get_functiondef(p.oid)))
 from routine_permissions p cross join settings s
 where s.show_detail or p.version='baseline' or p.public_execute or p.effective<>(p.role_name=p.allowed_role)
   or not coalesce('search_path=""'=any(p.proconfig),false)
 union all
 select 'function ACL','BLOCKER',jsonb_build_object('missing','public.run_club_event_maintenance(integer)')
 where to_regprocedure('public.run_club_event_maintenance(integer)') is null
)
select * from results order by section,status,details::text;
rollback;
