-- Run once as project owner after installing 20261204000200.
BEGIN TRANSACTION READ ONLY;
WITH checks AS (
  SELECT 'reclamation table uses RLS without client access' AS check_name,
    c.relrowsecurity AND NOT EXISTS (
      SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) AS roles(role_name)
      WHERE has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    ) AS passed
  FROM pg_class c WHERE c.oid='public.club_event_venue_reclamations'::regclass
  UNION ALL
  SELECT 'secured RPC: '||p.proname,
    p.prosecdef AND pg_get_userbyid(p.proowner)='postgres'
    AND 'search_path=""'=ANY(p.proconfig)
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
  FROM pg_proc p WHERE p.oid IN ('public.reclaim_club_event_venue(uuid,bigint,text)'::regprocedure,
    'public.admin_cancel_published_club_event(uuid,bigint,text)'::regprocedure)
  UNION ALL
  SELECT 'private helper: '||p.proname, NOT EXISTS (
    SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) AS roles(role_name)
    WHERE has_function_privilege(role_name,p.oid,'EXECUTE')
  )
  FROM pg_proc p WHERE p.oid IN (
    'campuslink_private.event_reclamation_can_resume(public.club_events,timestamptz)'::regprocedure,
    'campuslink_private.event_venue_reclaimed(public.club_events)'::regprocedure,
    'campuslink_private.event_reclamation_episode(public.club_events)'::regprocedure,
    'campuslink_private.event_reclamation_summary(uuid)'::regprocedure,
    'campuslink_private.event_notification_details(uuid,text)'::regprocedure)
  UNION ALL
  SELECT 'audit/status constraints validated: '||conname,
    convalidated AND strpos(pg_get_constraintdef(oid),'venue_reclaimed')>0
  FROM pg_constraint WHERE (conrelid,conname) IN (
    ('public.club_event_audit'::regclass,'club_event_audit_action_check'),
    ('public.club_event_status_history'::regclass,'club_event_status_history_status_check'))
  UNION ALL
  SELECT 'reclamation history trigger enabled', EXISTS (
    SELECT FROM pg_trigger WHERE tgrelid='public.club_event_venue_reclamations'::regclass
      AND tgname='club_event_reclamation_immutable' AND tgenabled IN ('O','A'))
  UNION ALL
  SELECT 'released bookings have no buffer hold', NOT EXISTS (
    SELECT FROM public.club_event_venue_reclamations x
    JOIN public.club_event_reservations b ON b.id=x.reservation_id
    LEFT JOIN public.club_event_venue_buffer_holds h ON h.reservation_id=b.id
    WHERE b.state<>'released' OR h.reservation_id IS NOT NULL)
  UNION ALL
  SELECT 'active reclamation episodes preserve original deadline', NOT EXISTS (
    SELECT FROM public.club_event_venue_reclamations x JOIN public.club_events e ON e.id=x.event_id
    WHERE e.status='published' AND e.frozen_at=x.frozen_at AND e.freeze_cancellation_at IS DISTINCT FROM x.freeze_deadline)
)
SELECT check_name,coalesce(passed,false) AS passed FROM checks ORDER BY check_name;
COMMIT;
