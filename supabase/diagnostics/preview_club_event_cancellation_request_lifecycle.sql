-- READ ONLY: project-owner SQL Editor BEFORE installing 20261204000100.
-- Private administrative records: do not publish/share results with unrelated students.
-- No data writes, explicit row/table locks, account impersonation or auth/permission changes.
-- Predictions use one database-time snapshot; later concurrent changes require re-preview.
-- After installation, use the authorized cancellation-request read RPC for actual outcomes.
BEGIN TRANSACTION READ ONLY;
DO $preinstall$
BEGIN
 IF to_regclass('public.club_event_cancellation_request_outcomes') IS NOT NULL THEN
  RAISE EXCEPTION 'This preview is PRE-INSTALL only. Use the authorized read RPC and post-install verification script instead.';
 END IF;
END;
$preinstall$;
-- Save this pre-install catalog snapshot; compare it to the post-install verification output.
SELECT p.oid::regprocedure function_signature,pg_get_userbyid(p.proowner) owner,
 p.prosecdef security_definer,p.proconfig function_settings,p.proacl execution_acl
FROM pg_proc p WHERE p.oid IN (
 'public.request_club_event_cancellation(uuid,bigint,text)'::regprocedure,
 'public.get_club_event_cancellation_requests(uuid,uuid,boolean,integer,integer)'::regprocedure,
 'public.get_club_leader_event_dashboard(uuid,text,text,integer,integer)'::regprocedure) ORDER BY 1;
-- preview-query-begin
WITH params AS MATERIALIZED (SELECT statement_timestamp() at_time)
SELECT request.id request_id,event.id event_id,event.club_id,request.event_title_snapshot event_title,
 request.requested_at,request.revision_id requested_revision_id,event.effective_revision_id,
 event.status persisted_event_status,state.effective_status,
 CASE WHEN evidence.audit_id IS NOT NULL THEN 'resolved_by_reschedule'
  WHEN state.effective_status='cancelled' THEN 'fulfilled_by_cancellation'
  WHEN state.effective_status='completed' THEN 'closed_after_completion' ELSE 'pending' END predicted_outcome,
 CASE WHEN evidence.audit_id IS NOT NULL THEN 'Exact immutable activation evidence proves a later effective schedule change.'
  WHEN state.effective_status IN ('cancelled','completed') THEN 'Terminal at database time, regardless of maintenance.'
  ELSE 'No qualifying immutable activation evidence; remains pending.' END explanation,
 evidence.audit_id evidence_audit_id,evidence.revision_id resolution_revision_id,evidence.activation_version,
 CASE WHEN evidence.audit_id IS NOT NULL THEN evidence.recorded_at
  WHEN state.effective_status='cancelled' THEN greatest(request.requested_at,coalesce(event.cancelled_at,campuslink_private.event_cancellation_due(event,params.at_time)))
  WHEN state.effective_status='completed' THEN greatest(request.requested_at,effective.ends_at) END predicted_effective_at,
 original.starts_at requested_starts_at,original.ends_at requested_ends_at,
 effective.starts_at current_starts_at,effective.ends_at current_ends_at,params.at_time preview_at
FROM public.club_event_cancellation_requests request
JOIN public.club_events event ON event.id=request.event_id
JOIN public.club_event_revisions original ON original.id=request.revision_id AND original.plan_id=event.plan_id
JOIN public.club_event_revisions effective ON effective.id=event.effective_revision_id AND effective.plan_id=event.plan_id
CROSS JOIN params
CROSS JOIN LATERAL (SELECT campuslink_private.event_participation_state(event.id,params.at_time) effective_status) state
LEFT JOIN LATERAL (
SELECT a.id audit_id,a.recorded_at,n.id revision_id,
  q.expected_event_version+CASE WHEN q.requires_administrator THEN 1 ELSE 0 END activation_version

 FROM public.club_event_audit a JOIN public.club_event_revisions n
  ON n.id::text=coalesce(a.after_data#>>'{revision,id}',a.after_data->>'id') AND n.plan_id=event.plan_id
 JOIN public.club_event_revisions b ON b.id::text=a.before_data->>'id' AND b.plan_id=event.plan_id
 JOIN public.club_event_revisions original ON original.id=request.revision_id AND original.plan_id=event.plan_id
 JOIN public.club_event_change_requests q ON q.event_id=event.id AND q.revision_id=n.id AND q.base_revision_id=b.id AND n.base_revision_id=b.id
 LEFT JOIN public.club_event_reviews review ON review.revision_id=n.id
 WHERE a.event_id=event.id AND a.plan_id=event.plan_id AND a.action='revision_activated' AND a.recorded_at>request.requested_at
  AND a.recorded_at<coalesce(event.cancelled_at,campuslink_private.event_cancellation_due(event,params.at_time),'infinity'::timestamptz)
  AND row(n.starts_at,n.ends_at) IS DISTINCT FROM row(original.starts_at,original.ends_at)
  AND row(n.starts_at,n.ends_at) IS DISTINCT FROM row(b.starts_at,b.ends_at)
  AND ((q.requires_administrator AND review.decision='approved' AND review.reviewed_at>request.requested_at AND review.reviewed_at<=a.recorded_at)
   OR (NOT q.requires_administrator AND b.campus_kind='off_campus' AND n.campus_kind='off_campus'))
 ORDER BY a.recorded_at,q.expected_event_version,a.id LIMIT 1
) evidence ON true
ORDER BY event.club_id,event.id,request.requested_at,request.id;
-- preview-query-end
COMMIT;
