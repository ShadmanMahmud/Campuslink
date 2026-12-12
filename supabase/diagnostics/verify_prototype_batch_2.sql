-- Metadata only. Inspect with the project database owner after approved migration.
begin read only;
with expected_functions(name) as (
  values ('open_campuslink_message'),('campuslink_message_inbox'),('campuslink_message_history'),
    ('campuslink_message_mutation'),('lookup_official_message_students'),('campuslink_message_reports'),
    ('campuslink_club_summaries'),('campuslink_club_contacts'),
    ('list_university_announcements'),('save_university_announcement')
), expected_tables(name) as (
  values ('message_threads'),('messages'),('message_reads'),('message_reports'),('message_removals'),
    ('university_announcements'),('university_announcement_audit')
), checks(check_name,passed) as (
  select 'Public RPC '||e.name,
    (select count(*)=1 and bool_and(p.prosecdef and exists(select from unnest(p.proconfig) v where v='search_path=""')
      and has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('anon',p.oid,'execute')
      and not has_function_privilege('service_role',p.oid,'execute'))
     from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='public' and p.proname=e.name)
  from expected_functions e
  union all
  select 'Private table '||e.name, exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relname=e.name and n.nspname='campuslink_private' and c.relrowsecurity
    and not exists(select from (values ('anon'),('authenticated'),('service_role')) r(role_name)
      cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) v(permission)
      where has_table_privilege(r.role_name,c.oid,v.permission)))
  from expected_tables e
  union all
  select 'Official group creation trigger',exists(select from pg_trigger where tgrelid='public.clubs'::regclass
    and tgname='create_club_message_group' and tgenabled='O')
)
select * from checks union all select 'Overall',bool_and(passed) from checks;
commit;
