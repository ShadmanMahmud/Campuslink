-- Metadata only. Run after installing the roster migration.
BEGIN TRANSACTION READ ONLY;
WITH roster AS (
  SELECT p.* FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)')
)
SELECT 'Roster definer configuration' AS check_name, EXISTS(
  SELECT FROM roster WHERE prosecdef AND provolatile='s' AND 'search_path=""'=ANY(proconfig)
    AND pg_get_userbyid(proowner)='postgres') AS passed
UNION ALL
SELECT 'Roster execute limited to authenticated API role', EXISTS(
  SELECT FROM roster WHERE has_function_privilege('authenticated',oid,'EXECUTE')
    AND NOT has_function_privilege('anon',oid,'EXECUTE')
    AND NOT has_function_privilege('service_role',oid,'EXECUTE')
    AND NOT EXISTS(SELECT FROM aclexplode(proacl) WHERE grantee=0 AND privilege_type='EXECUTE'))
UNION ALL
SELECT 'Roster indexes ready', count(*)=3 AND coalesce(bool_and(indisvalid AND indisready),false)
FROM pg_index WHERE indexrelid IN (
  to_regclass('public.club_event_confirmed_roster_page'),
  to_regclass('public.club_event_cancelled_roster_page'),
  to_regclass('campuslink_private.event_execution_walk_in_registration'));
ROLLBACK;
