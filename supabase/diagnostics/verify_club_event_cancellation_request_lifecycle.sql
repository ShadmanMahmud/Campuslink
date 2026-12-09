-- READ ONLY, AFTER installing 20261204000100; project-owner SQL Editor.
BEGIN TRANSACTION READ ONLY;
-- Compare original RPC ownership/ACLs to the pre-install catalog snapshot.
SELECT p.oid::regprocedure function_signature,pg_get_userbyid(p.proowner) owner,
 p.prosecdef security_definer,p.proconfig function_settings,p.proacl execution_acl
FROM pg_proc p WHERE p.oid IN (
 'public.request_club_event_cancellation(uuid,bigint,text)'::regprocedure,
 'public.get_club_event_cancellation_requests(uuid,uuid,boolean,integer,integer)'::regprocedure,
 'public.get_club_leader_event_dashboard(uuid,text,text,integer,integer)'::regprocedure,
 'public.withdraw_club_event_cancellation_request(uuid,bigint,text)'::regprocedure,
 'public.reconcile_club_event_cancellation_requests(integer,uuid)'::regprocedure,
 'campuslink_private.resolve_cancellation_on_event_change()'::regprocedure,
 'campuslink_private.guard_pending_cancellation_request()'::regprocedure,
 'campuslink_private.index_pending_cancellation_request()'::regprocedure)
ORDER BY 1;
SELECT c.oid::regclass table_name,pg_get_userbyid(c.relowner) owner,c.relrowsecurity rls_enabled,
 has_table_privilege('authenticated',c.oid,'SELECT') authenticated_select,
 has_table_privilege('authenticated',c.oid,'INSERT') authenticated_insert,
 has_table_privilege('authenticated',c.oid,'UPDATE') authenticated_update,
 has_table_privilege('authenticated',c.oid,'DELETE') authenticated_delete
FROM pg_class c WHERE c.oid IN ('public.club_event_cancellation_request_outcomes'::regclass,
 'campuslink_private.club_event_pending_cancellation_requests'::regclass);
-- MUST be zero. An outcome must never also be in the unclosed-work index.
SELECT count(*) conflicting_outcome_and_work_rows
FROM campuslink_private.club_event_pending_cancellation_requests pending
JOIN public.club_event_cancellation_request_outcomes outcome ON outcome.request_id=pending.request_id;
-- Terminal unclosed work is safely excluded from public pending reads before materialization.
-- This may increase as time passes; it is a maintenance backlog, NOT a pending business demand.
SELECT campuslink_private.cancellation_request_state(pending.request_id,statement_timestamp()) effective_request_state,
 count(*) unclosed_work_count
FROM campuslink_private.club_event_pending_cancellation_requests pending GROUP BY 1 ORDER BY 1;
-- Check public request issuance and trigger paths still enforce one unclosed request per Event.
SELECT conname,pg_get_constraintdef(oid) definition FROM pg_constraint
WHERE conrelid IN ('public.club_event_cancellation_requests'::regclass,
 'campuslink_private.club_event_pending_cancellation_requests'::regclass) ORDER BY conrelid,conname;
COMMIT;
