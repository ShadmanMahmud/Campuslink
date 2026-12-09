-- Disposable owner-run local fixtures only. NEVER run against hosted Supabase.
BEGIN;
CREATE SCHEMA cancellation_request_test;
GRANT USAGE ON SCHEMA cancellation_request_test TO authenticated;
CREATE FUNCTION cancellation_request_test.expect_error(command text,expected text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  BEGIN EXECUTE command; EXCEPTION WHEN OTHERS THEN IF sqlstate=expected THEN RETURN; END IF; RAISE; END;
  RAISE EXCEPTION 'Expected %, succeeded: %',expected,command;
END $$;
CREATE FUNCTION cancellation_request_test.fail_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF current_setting('test.fail_cancellation_request',true)='true' THEN RAISE EXCEPTION 'Local notice insert failure'; END IF; RETURN new; END $$;
CREATE TRIGGER local_notice_failure BEFORE INSERT ON public.club_event_cancellation_requests
FOR EACH ROW EXECUTE FUNCTION cancellation_request_test.fail_request();
DO $$
DECLARE
  admin uuid:=gen_random_uuid(); leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid();
  student uuid:=gen_random_uuid(); nominee uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid(); uid uuid;
  club uuid; app uuid; venue uuid; plan uuid; rev uuid; e uuid; e2 uuid; p2 uuid; v bigint;
  request uuid; appointment uuid; nomination uuid; revision uuid; before_event jsonb; before_booking jsonb; row jsonb; p3 uuid; e3 uuid; request3 uuid; q3 uuid; result3 jsonb; original_request jsonb;
  t timestamptz:=(date_trunc('day',clock_timestamp() at time zone 'Asia/Kuala_Lumpur')+interval '120 days 12 hours') at time zone 'Asia/Kuala_Lumpur';
BEGIN
  FOREACH uid IN ARRAY ARRAY[admin,leader,officer,student,nominee,unverified] LOOP
    INSERT INTO auth.users VALUES(uid,uid::text||'@sd.taylors.edu.my',CASE WHEN uid<>unverified THEN clock_timestamp() END);
    INSERT INTO profiles(id,full_name) VALUES(uid,CASE WHEN uid=admin THEN 'University reviewer' ELSE 'Local student' END);
  END LOOP;
  INSERT INTO campuslink_private.platform_administrators(user_id) VALUES(admin),(unverified);
  INSERT INTO club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    VALUES(leader,'Cancellation notice club','Local fixture','approved',admin,now()) RETURNING id INTO app;
  INSERT INTO clubs(application_id,leader_id,name,description) VALUES(app,leader,'Cancellation notice club','Local fixture') RETURNING id INTO club;
  INSERT INTO club_membership_terms(club_id,student_id,started_at) VALUES(club,officer,now()-interval '1 day');
  PERFORM set_config('request.jwt.claim.sub',leader::text,true); SET LOCAL ROLE authenticated;
  appointment:=public.appoint_club_officer(club,officer,'Basic officer',false,false);
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  PERFORM public.respond_to_club_officer_appointment(appointment,'accept');
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  venue:=public.save_club_event_venue(null,null,'Notice Hall',100,true,null,'Local setup');
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  plan:=public.create_leader_event_plan(club,'Published notice Event','Body','public','on_campus','open',0);
  v:=public.save_club_event_arrangements(plan,1,'Published notice Event','Body','public','on_campus',t,t+interval '2 hours',venue,null,40,50,'open',0);
  rev:=public.submit_club_event_arrangements(plan,v);
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  e:=public.review_club_event_arrangements(rev,v+1,'approved','Approved','Local external verification fixture',true);
  RESET ROLE;
  before_event:=(SELECT to_jsonb(x) FROM club_events x WHERE id=e);
  before_booking:=(SELECT to_jsonb(x) FROM club_event_reservations x WHERE event_id=e AND state='active');
  SET LOCAL ROLE authenticated;
  FOREACH uid IN ARRAY ARRAY[leader,officer,student,unverified] LOOP
    PERFORM set_config('request.jwt.claim.sub',uid::text,true);
    PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,1,''Denied'')',e),'42501');
    IF uid<>leader THEN
      PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L)',e),'42501');
    END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,1,''   '')',e),'22023');
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,1,null)',e),'22023');
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,1,repeat(''x'',2001))',e),'22023');
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,9,''Stale'')',e),'PT409');
  request:=public.request_club_event_cancellation(e,1,'University requires cancellation');
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,1,''Duplicate'')',e),'PT409');
  row:=(SELECT x FROM public.get_club_event_cancellation_requests(e) x);
  ASSERT row->>'status'='pending' AND row->>'reason'='University requires cancellation';
  ASSERT row->>'administrator_name'='University reviewer';
  ASSERT NOT row ? 'requested_by';
  PERFORM cancellation_request_test.expect_error('select * from public.club_event_cancellation_requests','42501');
  PERFORM cancellation_request_test.expect_error(format('update public.club_event_cancellation_requests set reason=''Forged'' where id=%L',request),'42501');
  RESET ROLE;
  ASSERT before_event=(SELECT to_jsonb(x) FROM club_events x WHERE id=e);
  ASSERT before_booking=(SELECT to_jsonb(x) FROM club_event_reservations x WHERE event_id=e AND state='active');
  PERFORM cancellation_request_test.expect_error(format('update public.club_event_cancellation_requests set reason=''Edited'' where id=%L',request),'23514');
  PERFORM cancellation_request_test.expect_error(format('delete from public.club_event_cancellation_requests where id=%L',request),'23514');
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  ASSERT (SELECT x->>'status'='pending' FROM public.get_club_event_cancellation_requests(e) x);
  ASSERT (SELECT count(*)=1 FROM public.get_club_leader_event_dashboard(club,'needs_attention') x WHERE x->>'event_id'=e::text AND (x->>'cancellation_request_pending')::boolean);
  ASSERT NOT EXISTS(SELECT 1 FROM public.get_club_leader_event_dashboard(club,'published') x WHERE x->>'event_id'=e::text);
  -- Failed cancellation must not release the reservation or resolve the notice.
  PERFORM cancellation_request_test.expect_error(format('select cancel_published_club_event(%L,1,''   '')',e),'22023');
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM public.freeze_club_event(e,1,'Local freeze');
  PERFORM cancellation_request_test.expect_error(format('select cancel_published_club_event(%L,2,''Admin is not Leader'')',e),'42501');
  PERFORM set_config('request.jwt.claim.sub',student::text,true);
  PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L)',e),'42501');
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  ASSERT public.cancel_published_club_event(e,2,'Cancellation after university notice')->>'status'='cancelled';
  ASSERT (SELECT x->>'status'='event_cancelled' FROM public.get_club_event_cancellation_requests(e) x);
  ASSERT NOT EXISTS(SELECT 1 FROM public.get_club_event_cancellation_requests(e,null,true));
  ASSERT EXISTS(SELECT 1 FROM public.get_club_leader_event_dashboard(club,'history') x WHERE x->>'event_id'=e::text);
  RESET ROLE;
  ASSERT (SELECT count(*)=1 FROM club_event_reservations WHERE event_id=e AND state='released');
  ASSERT (SELECT count(*)=1 FROM club_event_cancellation_requests WHERE event_id=e);
  -- A later approved arrangement is NOT an automatic withdrawal/resolution.
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  p3:=public.create_leader_event_plan(club,'Persistent request after approval','Body','public','on_campus','open',0);
  v:=public.save_club_event_arrangements(p3,1,'Persistent request after approval','Body','public','on_campus',t+interval '10 days',t+interval '10 days 2 hours',venue,null,40,50,'open',0);
  rev:=public.submit_club_event_arrangements(p3,v);
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  e3:=public.review_club_event_arrangements(rev,v+1,'approved','Local initial approval','Local external fixture',true);
  request3:=public.request_club_event_cancellation(e3,1,'Original request reason');
  RESET ROLE;
  original_request:=(SELECT to_jsonb(n) FROM club_event_cancellation_requests n WHERE id=request3);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  result3:=public.revise_published_club_event(e3,1,'Persistent request after approval','Body','public','on_campus',t+interval '11 days',t+interval '11 days 2 hours',venue,null,40,50,'open',0,'Local requested change');q3:=(result3->>'request_id')::uuid;
  ASSERT (SELECT x->>'status'='pending' FROM get_club_event_cancellation_requests(e3) x);
  ASSERT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(club,'needs_attention') x WHERE x->>'event_id'=e3::text);
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM public.review_club_event_revision(q3,2,'rejected','Local rejected revision');
  ASSERT (SELECT x->>'status'='pending' FROM get_club_event_cancellation_requests(e3) x);
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  result3:=public.revise_published_club_event(e3,3,'Persistent request after approval','Body','public','on_campus',t+interval '11 days',t+interval '11 days 2 hours',venue,null,40,50,'open',0,'Local corrected change');q3:=(result3->>'request_id')::uuid;
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM public.review_club_event_revision(q3,4,'approved','Local revised approval','Local genuine fixture verification',true);
  RESET ROLE;
  ASSERT original_request=(SELECT to_jsonb(n) FROM club_event_cancellation_requests n WHERE id=request3);
  ASSERT (SELECT status='published' AND effective_revision_id<>(original_request->>'revision_id')::uuid AND version=5 FROM club_events WHERE id=e3);
  ASSERT (SELECT starts_at=t+interval '11 days' FROM club_event_revisions WHERE id=(SELECT effective_revision_id FROM club_events WHERE id=e3));
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  ASSERT (SELECT x->>'status'='pending' AND x->>'reason'='Original request reason' FROM get_club_event_cancellation_requests(e3) x);
  ASSERT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(club,'needs_attention') x WHERE x->>'event_id'=e3::text AND (x->>'cancellation_request_pending')::boolean AND (x->>'event_version')::bigint=5);
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,5,''Duplicate after approval'')',e3),'PT409');
  PERFORM public.freeze_club_event(e3,5,'Local freeze after approval');
  ASSERT (SELECT x->>'status'='pending' FROM get_club_event_cancellation_requests(e3) x);
  PERFORM public.unfreeze_club_event(e3,6,'Local resume after approval');
  ASSERT (SELECT x->>'status'='pending' FROM get_club_event_cancellation_requests(e3) x);
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  PERFORM public.cancel_published_club_event(e3,7,'Explicit Leader cancellation');
  ASSERT (SELECT x->>'status'='event_cancelled' FROM get_club_event_cancellation_requests(e3) x);
  RESET ROLE;
  ASSERT original_request=(SELECT to_jsonb(n) FROM club_event_cancellation_requests n WHERE id=request3);
  ASSERT (SELECT count(*)=1 FROM club_event_cancellation_requests WHERE event_id=e3);
  ASSERT (SELECT count(*)=2 FROM club_event_reservations WHERE event_id=e3 AND state IN ('superseded','released'));
  -- A frozen Event can receive a new notice; leadership replacement follows
  -- current authority, not the recipient who happened to be Leader at issuance.
  SET LOCAL ROLE authenticated;
  p2:=public.create_leader_event_plan(club,'Frozen notice Event','Body','public','off_campus','open',0);
  v:=public.save_club_event_arrangements(p2,1,'Frozen notice Event','Body','public','off_campus',t,t+interval '2 hours',null,'External hall',1,10,'open',0);
  e2:=public.publish_off_campus_club_event(p2,v);
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM public.freeze_club_event(e2,1,'Local freeze');
  RESET ROLE;
  before_event:=(SELECT to_jsonb(x) FROM club_events x WHERE id=e2);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('test.fail_cancellation_request','true',true);
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,2,''Rollback notice'')',e2),'P0001');
  PERFORM set_config('test.fail_cancellation_request','false',true);
  request:=public.request_club_event_cancellation(e2,2,'Frozen Event notice');
  RESET ROLE;
  ASSERT before_event=(SELECT to_jsonb(x) FROM club_events x WHERE id=e2);
  SELECT leadership_revision INTO revision FROM clubs WHERE id=club;
  SET LOCAL ROLE authenticated;
  nomination:=public.nominate_club_leader(club,revision,nominee,'Local succession','Local university authorization');
  PERFORM set_config('request.jwt.claim.sub',leader::text,true);
  PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L)',e2),'42501');
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L)',e2),'42501');
  PERFORM set_config('request.jwt.claim.sub',nominee::text,true);
  PERFORM public.respond_to_club_leadership_invitation(nomination,'accept');
  ASSERT (SELECT x->>'reason'='Frozen Event notice' FROM public.get_club_event_cancellation_requests(e2) x);
  PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L,%L)',e2,gen_random_uuid()),'42501');
  PERFORM set_config('request.jwt.claim.sub',admin::text,true);
  PERFORM cancellation_request_test.expect_error(format('select request_club_event_cancellation(%L,3,''Terminal'')',e),'PT422');
  PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L,null,false,51,0)',e),'22023');
  RESET ROLE;
  DELETE FROM campuslink_private.platform_administrators WHERE user_id=admin;
  SET LOCAL ROLE authenticated;
  PERFORM cancellation_request_test.expect_error(format('select * from get_club_event_cancellation_requests(%L)',e2),'42501');
  SET CONSTRAINTS ALL IMMEDIATE;
END $$;
RESET ROLE;
ROLLBACK;
