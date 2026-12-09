-- Proposed-migration integration regressions; disposable fixtures only.
BEGIN;
CREATE FUNCTION cancellation_lifecycle_test.fail_outcome() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF current_setting('test.fail_request_outcome',true)='true' THEN RAISE EXCEPTION 'Local outcome rollback fixture'; END IF;RETURN NEW;END $$;
CREATE TRIGGER local_outcome_failure BEFORE INSERT ON public.club_event_cancellation_request_outcomes FOR EACH ROW EXECUTE FUNCTION cancellation_lifecycle_test.fail_outcome();
DO $$
DECLARE f cancellation_lifecycle_test.fixture; r uuid;r2 uuid;ev uuid;other_ev uuid;v bigint;res jsonb;q uuid;venue uuid;before_e jsonb;before_request jsonb;n bigint;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 ASSERT (SELECT outcome='resolved_by_reschedule' AND evidence_audit_id IS NOT NULL FROM public.club_event_cancellation_request_outcomes WHERE event_id=f.rescheduled);
 ASSERT f.old_request=(SELECT to_jsonb(x) FROM public.club_event_cancellation_requests x WHERE event_id=f.rescheduled);
 ASSERT NOT EXISTS(SELECT 1 FROM public.club_event_cancellation_request_outcomes WHERE event_id=f.unchanged);
 SET LOCAL ROLE authenticated;PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(f.club,'published') x WHERE x->>'event_id'=f.rescheduled::text);
 ASSERT NOT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(f.club,'needs_attention') x WHERE x->>'event_id'=f.rescheduled::text);
 ASSERT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(f.club,'needs_attention') x WHERE x->>'event_id'=f.unchanged::text);
 r:=(SELECT (x->>'request_id')::uuid FROM get_club_event_cancellation_requests(f.unchanged) x);
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,2,''Denied Leader'')',r),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.other_admin::text,true);
 ASSERT NOT (SELECT (x->>'can_withdraw')::boolean FROM get_club_event_cancellation_requests(f.unchanged) x);
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,2,''Other administrator'')',r),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,2,'' '')',r),'22023');
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,999,''Stale'')',r),'PT409');
 RESET ROLE;SELECT to_jsonb(e) INTO before_e FROM public.club_events e WHERE id=f.unchanged;SELECT to_jsonb(x) INTO before_request FROM public.club_event_cancellation_requests x WHERE id=r;
 SET LOCAL ROLE authenticated;
 ASSERT public.withdraw_club_event_cancellation_request(r,2,'Concern withdrawn')->>'status'='withdrawn';
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,2,''Repeat'')',r),'PT409');
 RESET ROLE;
 ASSERT before_e=(SELECT to_jsonb(e) FROM public.club_events e WHERE id=f.unchanged);
 ASSERT before_request=(SELECT to_jsonb(x) FROM public.club_event_cancellation_requests x WHERE id=r);
 SET LOCAL ROLE authenticated;
 r2:=public.request_club_event_cancellation(f.unchanged,2,'New legitimate concern');
 PERFORM cancellation_lifecycle_test.expect_error(format('select request_club_event_cancellation(%L,2,''Duplicate pending'')',f.unchanged),'PT409');
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 -- Off-campus venue-only and identical schedule changes do not resolve.
 PERFORM cancellation_lifecycle_test.revise(f.unchanged,interval '0','Different venue');
 ASSERT (SELECT x->>'status'='pending' FROM get_club_event_cancellation_requests(f.unchanged,NULL,true) x);
 PERFORM cancellation_lifecycle_test.revise(f.unchanged,interval '0','Different venue');
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 other_ev:=cancellation_lifecycle_test.new_event(f.club,'Unrelated Event');PERFORM cancellation_lifecycle_test.revise(other_ev,interval '1 day');
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 -- On-campus pending/rejected/approved activation and atomic late-failure rollback.
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 venue:=public.save_club_event_venue(NULL,NULL,'Lifecycle request hall',50,true,NULL,'Local fixture');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 res:=cancellation_lifecycle_test.revise(f.unchanged,interval '2 days',NULL,venue);q:=(res->>'request_id')::uuid;v:=(res->>'version')::bigint;
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);PERFORM public.review_club_event_revision(q,v,'rejected','Local rejection');
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 res:=cancellation_lifecycle_test.revise(f.unchanged,interval '2 days',NULL,venue);q:=(res->>'request_id')::uuid;v:=(res->>'version')::bigint;
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);PERFORM set_config('test.fail_request_outcome','true',true);
 PERFORM cancellation_lifecycle_test.expect_error(format('select review_club_event_revision(%L,%L,''approved'',''Fixture'',''Local verification'',true)',q,v),'P0001');
 PERFORM set_config('test.fail_request_outcome','false',true);
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 PERFORM public.review_club_event_revision(q,v,'approved','Fixture','Local verification',true);
 ASSERT (SELECT x->>'status'='resolved_by_reschedule' FROM get_club_event_cancellation_requests(f.unchanged) x WHERE x->>'request_id'=r2::text);
 ASSERT NOT EXISTS(SELECT 1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 v:=(public.get_club_event_lifecycle(f.unchanged)->>'version')::bigint;
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,%L,''Approval won'')',r2,v),'PT409');
 r:=public.request_club_event_cancellation(f.unchanged,v,'Another concern');
 PERFORM public.freeze_club_event(f.unchanged,v,'Freeze fixture');v:=v+1;
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 PERFORM public.unfreeze_club_event(f.unchanged,v,'Resume fixture');v:=v+1;
 ASSERT (SELECT count(*)=1 FROM get_club_event_cancellation_requests(f.unchanged,NULL,true));
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);PERFORM public.cancel_published_club_event(f.unchanged,v,'Actual cancellation');
 ASSERT (SELECT x->>'status'='fulfilled_by_cancellation' FROM get_club_event_cancellation_requests(f.unchanged) x WHERE x->>'request_id'=r::text);
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,%L,''Cancellation won'')',r,v+1),'PT409');
 -- Withdrawal wins before direct activation: resolution cannot overwrite its immutable outcome.
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);ev:=cancellation_lifecycle_test.new_event(f.club,'Withdrawal before activation');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);r:=public.request_club_event_cancellation(ev,1,'Concern');PERFORM public.withdraw_club_event_cancellation_request(r,1,'Withdraw before activation');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);PERFORM cancellation_lifecycle_test.revise(ev,interval '1 day');
 ASSERT (SELECT x->>'status'='withdrawn' FROM get_club_event_cancellation_requests(ev) x);
 -- Withdrawal wins first: subsequent real Event cancellation does not rewrite its outcome.
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);ev:=cancellation_lifecycle_test.new_event(f.club,'Withdrawal first');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);r:=public.request_club_event_cancellation(ev,1,'Concern');PERFORM public.withdraw_club_event_cancellation_request(r,1,'Withdraw first');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);PERFORM public.cancel_published_club_event(ev,1,'Independent cancellation');
 ASSERT (SELECT x->>'status'='withdrawn' FROM get_club_event_cancellation_requests(ev) x);
 PERFORM cancellation_lifecycle_test.expect_error('select * from public.club_event_cancellation_request_outcomes','42501');
 PERFORM cancellation_lifecycle_test.expect_error('select * from campuslink_private.club_event_pending_cancellation_requests','42501');
 -- Administrator-only reconciliation is bounded, targeted and idempotent.
 PERFORM cancellation_lifecycle_test.expect_error('select reconcile_club_event_cancellation_requests()','42501');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 ASSERT public.reconcile_club_event_cancellation_requests(10,ev)->>'examined'='0';
 RESET ROLE;
 ASSERT (SELECT count(*)=1 FROM public.club_event_cancellation_request_outcomes WHERE request_id=r);
 PERFORM cancellation_lifecycle_test.expect_error(format('delete from public.club_event_cancellation_request_outcomes where request_id=%L',r),'23514');
 ASSERT NOT EXISTS(SELECT 1 FROM public.club_event_cancellation_request_outcomes o JOIN public.club_event_cancellation_requests req ON req.id=o.request_id WHERE o.event_id<>req.event_id);
 ASSERT NOT EXISTS(SELECT 1 FROM public.club_event_notification_outbox n WHERE event_id=ev); -- no participants; withdrawal never creates a false notice
END $$;
ROLLBACK;
