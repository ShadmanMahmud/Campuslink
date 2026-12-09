-- OPTIONAL POST-CUTOVER DATA BACKFILL. Project owner only; review the read-only preview first.
-- Run AFTER 20261204000100 has COMMITTED. No hosted execution by the coding agent.
-- Each invocation commits at most 50 requests, retaining only ordinary row locks;
-- no explicit table-wide EXCLUSIVE locks. Repeat using the returned cursor until done.
-- Cursor fields are pagination ONLY, never authorization. Start both at NULL;
-- on each later invocation set BOTH to the previous batch's last values.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $batch$
DECLARE
 after_club uuid:=NULL; -- replace with preceding batch last_club, if any
 after_event uuid:=NULL; -- replace with preceding batch last_event, if any
 item record; examined integer:=0; resolved integer:=0; terminal integer:=0; result text;
 last_club uuid; last_event uuid;
BEGIN
 IF (after_club IS NULL)<>(after_event IS NULL) THEN RAISE EXCEPTION 'Both cursor fields must be provided together.'; END IF;
 IF to_regprocedure('campuslink_private.reconcile_cancellation_request(uuid)') IS NULL THEN
  RAISE EXCEPTION 'Install and commit cancellation request lifecycle migration first.';
 END IF;
 -- SECURITY INVOKER helper has no authenticated/anon/service_role EXECUTE grant.
 -- Run as the migration/table owner, never by granting direct client table privileges.
 FOR item IN SELECT e.club_id,p.event_id FROM campuslink_private.club_event_pending_cancellation_requests p
  JOIN public.club_events e ON e.id=p.event_id
  WHERE after_club IS NULL OR (e.club_id,e.id)>(after_club,after_event)
  ORDER BY e.club_id,e.id LIMIT 50 LOOP
  result:=campuslink_private.reconcile_cancellation_request(item.event_id);
  examined:=examined+1;last_club:=item.club_id;last_event:=item.event_id;
  IF result='resolved_by_reschedule' THEN resolved:=resolved+1;
  ELSIF result IN ('cancelled','completed') THEN terminal:=terminal+1; END IF;
 END LOOP;
 RAISE NOTICE 'examined=%, resolved=%, terminal=%, last_club=%, last_event=%',examined,resolved,terminal,last_club,last_event;
 -- On lock/statement timeout the WHOLE batch rolls back; retry its prior cursor.
END;
$batch$;
COMMIT;
