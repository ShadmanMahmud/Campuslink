-- Metadata only after installing the Student Entry and Academic Forums migrations.
BEGIN TRANSACTION READ ONLY;
WITH signatures(signature) AS (VALUES
  ('public.list_academic_questions(boolean,text,text,text,text,text,text,integer,integer)'),
  ('public.list_academic_modules(boolean)'),
  ('public.read_academic_question(uuid,boolean,bigint,integer,uuid)'),
  ('public.write_academic_forum(text,uuid,uuid,uuid,integer,text,text,text,text)')
), tables(name) AS (VALUES
  ('campuslink_private.academic_questions'),('campuslink_private.academic_replies'),
  ('campuslink_private.academic_archives')
), checks(check_name,passed) AS (
  SELECT signature, EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(signature)
    AND p.prosecdef AND pg_get_userbyid(p.proowner)='postgres' AND 'search_path=""'=ANY(p.proconfig)
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')) FROM signatures
  UNION ALL
  SELECT name, EXISTS(SELECT FROM pg_class c WHERE c.oid=to_regclass(name) AND c.relrowsecurity
    AND NOT EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role
      WHERE has_table_privilege(role,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))) FROM tables
  UNION ALL
  SELECT 'Reply parents pinned to the same question', EXISTS(
    SELECT FROM pg_constraint c WHERE c.conrelid=to_regclass('campuslink_private.academic_replies')
      AND c.confrelid=c.conrelid AND c.contype='f' AND c.convalidated AND cardinality(c.conkey)=2)
)
SELECT check_name,passed FROM checks
UNION ALL SELECT 'Overall',bool_and(passed) FROM checks
ORDER BY check_name;
ROLLBACK;
