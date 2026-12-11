-- Run as postgres in the target SQL Editor. Metadata only.
BEGIN TRANSACTION READ ONLY;
WITH required_relations(name) AS (VALUES
  ('public.club_events'), ('public.club_event_registrations'),
  ('public.club_event_cancellation_cohort'), ('public.profiles'),
  ('campuslink_private.event_execution'), ('campuslink_private.event_execution_audit')
), required_functions(signature) AS (VALUES
  ('campuslink_private.event_execution_permission(public.club_events,text,timestamp with time zone)'),
  ('campuslink_private.event_officer_action(uuid,uuid,text,timestamp with time zone)'),
  ('campuslink_private.officer_membership_current(uuid,uuid,uuid,timestamp with time zone)'),
  ('campuslink_private.is_verified_student(uuid)'),
  ('public.get_club_event_execution(uuid)'),
  ('public.get_club_event_execution_history(uuid,integer)'),
  ('public.record_club_event_attendance(uuid,uuid,text)')
), required_columns(relation_name,column_name,data_type) AS (VALUES
  ('public.club_events','id','uuid'), ('public.club_events','status','text'),
  ('public.club_event_registrations','id','uuid'), ('public.club_event_registrations','event_id','uuid'),
  ('public.club_event_registrations','student_id','uuid'), ('public.club_event_registrations','student_name_snapshot','text'),
  ('public.club_event_registrations','status','text'), ('public.club_event_cancellation_cohort','event_id','uuid'),
  ('public.club_event_cancellation_cohort','student_id','uuid'), ('public.club_event_cancellation_cohort','category','text'),
  ('public.club_event_cancellation_cohort','registration_id','uuid'),
  ('public.profiles','id','uuid'), ('public.profiles','student_id','text'),
  ('campuslink_private.event_execution_audit','event_id','uuid'), ('campuslink_private.event_execution_audit','registration_id','uuid'),
  ('campuslink_private.event_execution_audit','id','bigint'), ('campuslink_private.event_execution_audit','action','text'),
  ('campuslink_private.event_execution_audit','recorded_at','timestamp with time zone')
), checks(check_name,passed) AS (
  SELECT 'Project SQL Editor owner', current_user='postgres'
  UNION ALL SELECT 'Relation '||name, to_regclass(name) IS NOT NULL FROM required_relations
  UNION ALL SELECT 'Function '||signature, EXISTS (
    SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(signature)
      AND pg_get_userbyid(p.proowner)='postgres' AND 'search_path=""'=ANY(p.proconfig))
  FROM required_functions
  UNION ALL SELECT 'Column '||relation_name||'.'||column_name, EXISTS (
    SELECT FROM pg_attribute a WHERE a.attrelid=to_regclass(relation_name) AND a.attname=column_name
      AND NOT a.attisdropped AND format_type(a.atttypid,a.atttypmod)=data_type)
  FROM required_columns
  UNION ALL SELECT 'Roster migration objects are absent',
    to_regprocedure('public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)') IS NULL
    AND to_regclass('public.club_event_confirmed_roster_page') IS NULL
    AND to_regclass('public.club_event_cancelled_roster_page') IS NULL
    AND to_regclass('campuslink_private.event_execution_walk_in_registration') IS NULL
)
SELECT check_name, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result FROM checks
UNION ALL SELECT 'Overall', CASE WHEN bool_and(passed) THEN 'PASS' ELSE 'FAIL' END FROM checks
ORDER BY check_name;
ROLLBACK;
