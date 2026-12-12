begin read only;
with expected(signature) as (
  values ('public.campuslink_club_message_targets(uuid,uuid[],boolean)'),
    ('public.campuslink_home_club_posts()'),
    ('public.campuslink_admin_students(text,text,text,integer,uuid)'),
    ('public.campuslink_admin_programmes()'),
    ('public.campuslink_admin_marketplace(text,text,text,text,integer,uuid)'),
    ('public.campuslink_admin_audit(text,text,timestamptz,timestamptz,integer,uuid)')
), checks(check_name,passed) as (
  select signature, exists(select from pg_catalog.pg_proc p where p.oid=to_regprocedure(signature)
    and p.prosecdef and 'search_path=""'=any(p.proconfig) and has_function_privilege('authenticated',p.oid,'execute')
    and not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))
  from expected
  union all
  select 'Private contact predicate is uncallable by API roles',
    not has_function_privilege('authenticated',to_regprocedure('campuslink_private.can_contact_club(text,uuid,uuid,uuid,timestamptz)'),'execute')
  union all
  select 'Messages retain private RLS and no direct API read', exists(
    select from pg_catalog.pg_class c where c.oid=to_regclass('campuslink_private.messages') and c.relrowsecurity
      and not has_table_privilege('authenticated',c.oid,'select') and not has_table_privilege('anon',c.oid,'select'))
)
select * from checks union all select 'Overall',bool_and(coalesce(passed,false)) from checks;
commit;
