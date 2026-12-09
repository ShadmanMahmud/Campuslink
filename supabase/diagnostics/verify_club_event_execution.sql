-- Run as the project owner after installation. No Event or account data is returned.
BEGIN TRANSACTION READ ONLY;
WITH checks AS (
 SELECT 'Eleven authenticated, fixed-search-path execution RPCs' AS check_name,
   count(*)=11 AND bool_and(p.prosecdef AND pg_get_userbyid(p.proowner)='postgres'
     AND 'search_path=""'=ANY(p.proconfig)
     AND has_function_privilege('authenticated',p.oid,'EXECUTE')
     AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
     AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')) AS passed
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN (
   'control_club_event_execution','get_club_event_execution','get_club_event_execution_history',
   'register_club_event_walk_in','record_club_event_attendance','search_club_event_execution_people',
   'get_club_event_officer_permissions','set_club_event_officer_permissions','set_club_event_permission_flags',
   'issue_club_event_invitation_with_expiry','search_club_event_participants')
 UNION ALL
 SELECT 'Execution and audit tables have RLS and no client privileges',
   count(*)=4 AND bool_and(c.relrowsecurity AND NOT EXISTS(
     SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) AS roles(role_name)
     WHERE has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
 FROM pg_class c WHERE c.oid IN ('campuslink_private.event_execution'::regclass,
  'campuslink_private.event_execution_audit'::regclass,'campuslink_private.event_officer_permission_audit'::regclass,
  'campuslink_private.event_invitation_expiry_limits'::regclass)
 UNION ALL
 SELECT 'Audit immutability, lifecycle and invitation expiry guards enabled', count(*)=5
 FROM pg_trigger WHERE tgname IN ('event_execution_audit_immutable','event_officer_permission_audit_immutable','event_execution_guard','event_invitation_expiry_cap','event_invitation_expiry_decision')
   AND tgenabled IN ('O','A')
 UNION ALL
 SELECT 'Private execution helpers have no browser EXECUTE privilege', count(*)=25 AND bool_and(
   'search_path=""'=ANY(p.proconfig) AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('service_role',p.oid,'EXECUTE'))
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='campuslink_private'
  AND p.proname IN ('event_freeze_cutoff','event_invitation_acceptance_open','event_execution_allowed','event_can_start','event_registration_open','event_start_window',
    'event_execution_permission','event_check_in','guard_event_execution_transition','event_officer_action','event_student_can_withdraw',
    'event_personal_attendance','event_roster_change_open','event_invitation_expiry','cap_event_invitation_expiries','guard_event_invitation_expiry_decision',
    'can_read_event_proposal','read_event_proposals','lock_event_proposal','require_event_organizer','event_occupied',
    'reconcile_event_invitations','reconcile_event_lifecycle_batch','cancel_event_locked','maintain_event_locked')
 UNION ALL
 SELECT 'Officer execution flags cannot be directly updated by client roles', NOT EXISTS(
   SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) AS roles(role_name)
   CROSS JOIN unnest(ARRAY['manage_event_attendance','register_event_walk_ins','propose_events','invite_event_participants','withdraw_event_invitations','remove_event_participants']) AS flags(flag)
   WHERE has_column_privilege(role_name,'public.club_officer_appointments',flag,'INSERT,UPDATE'))
 UNION ALL
 SELECT 'Dedicated maintenance RPC is restricted to service role', p.prosecdef AND 'search_path=""'=ANY(p.proconfig)
   AND pg_get_userbyid(p.proowner)='postgres'
   AND has_function_privilege('service_role',p.oid,'EXECUTE')
   AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
 FROM pg_proc p WHERE p.oid='public.run_club_event_maintenance(integer)'::regprocedure
 UNION ALL
 SELECT 'Attendance registrations belong to their Event', NOT EXISTS(
   SELECT FROM campuslink_private.event_execution_audit a JOIN public.club_event_registrations r ON r.id=a.registration_id
   WHERE a.event_id<>r.event_id)
 UNION ALL
 SELECT 'Commencement and invitation expiry history remain consistent', NOT EXISTS(
   SELECT FROM campuslink_private.event_execution x JOIN public.club_events e ON e.id=x.event_id
   WHERE e.effective_revision_id<>x.revision_id OR (x.completed_at IS NOT NULL AND e.status<>'completed'))
   AND NOT EXISTS(SELECT FROM public.club_event_invitations i
     LEFT JOIN campuslink_private.event_invitation_expiry_limits c ON c.invitation_id=i.id
     WHERE c.expires_at>i.expires_at
       OR (i.status='expired' AND i.decided_at<campuslink_private.event_invitation_expiry(i))
       OR (i.status IN ('accepted','declined') AND i.decided_at>=campuslink_private.event_invitation_expiry(i)))
)
SELECT check_name,coalesce(passed,false) AS passed FROM checks ORDER BY check_name;
COMMIT;
