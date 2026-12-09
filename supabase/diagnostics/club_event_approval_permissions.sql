-- READ ONLY. Catalog metadata only; does not invoke approval or read Event rows.
-- Compare security mode, owner, ACL and body with the local migration.
-- PostgreSQL 18 changed the role used for deferred AFTER triggers.
SELECT pg_catalog.version(), pg_catalog.current_setting('server_version_num') AS server_version_num;

SELECT n.nspname AS schema_name,p.proname,
       pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer,r.rolname AS owner,
       r.rolsuper,r.rolbypassrls,p.proconfig,p.proacl,
       pg_catalog.has_table_privilege(p.proowner,'public.club_events','SELECT') AS owner_can_select_events,
       pg_catalog.has_table_privilege(p.proowner,'public.club_events','INSERT') AS owner_can_insert_events,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
WHERE n.nspname IN ('public','campuslink_private') AND p.prokind='f'
AND (p.proname IN ('review_club_event_arrangements','review_club_event_venue_request',
 'lock_initial_event_plan','lock_club_for_membership','publish_initial_club_event',
 'check_club_event_arrangements','check_club_event_cancellation_history',
 'is_platform_administrator','is_verified_student')
 OR p.oid IN (
  SELECT tgfoid FROM pg_catalog.pg_trigger WHERE NOT tgisinternal
  AND tgrelid IN ('public.club_events'::regclass,'public.club_event_reviews'::regclass,
   'public.club_event_reservations'::regclass,'public.club_event_revisions'::regclass,
   'public.club_event_plans'::regclass,'public.club_event_arrangement_drafts'::regclass)))
ORDER BY n.nspname,p.proname,arguments;

SELECT c.relname,r.rolname AS owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl,
 pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
 pg_catalog.has_table_privilege('authenticated',c.oid,'INSERT') AS authenticated_insert
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_roles r ON r.oid=c.relowner
WHERE c.oid IN ('public.club_events'::regclass,'public.club_event_reviews'::regclass,
 'public.club_event_reservations'::regclass,'public.club_event_revisions'::regclass,
 'public.club_event_cancellation_cohort'::regclass);

SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename LIKE 'club_event%'
ORDER BY tablename,policyname;

SELECT t.tgrelid::regclass AS table_name,t.tgname,
 pg_catalog.pg_get_triggerdef(t.oid) AS definition
FROM pg_catalog.pg_trigger t WHERE NOT t.tgisinternal
AND t.tgrelid IN ('public.club_events'::regclass,'public.club_event_reviews'::regclass,
 'public.club_event_reservations'::regclass,'public.club_event_revisions'::regclass,
 'public.club_event_plans'::regclass,'public.club_event_arrangement_drafts'::regclass)
ORDER BY table_name,t.tgname;
