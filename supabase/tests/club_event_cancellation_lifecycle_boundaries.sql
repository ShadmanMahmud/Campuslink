-- Disposable local SQL only. Real RPCs plus owner-created historical/time fixtures.
BEGIN;
DO $$
DECLARE f cancellation_lifecycle_test.fixture; ev uuid; pid uuid; rid uuid; req uuid; e public.club_events; r public.club_event_revisions;
 boundary timestamptz; n bigint;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 ASSERT NOT has_function_privilege('authenticated','campuslink_private.cancellation_request_terminal_at(public.club_events,timestamptz)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','campuslink_private.reconcile_cancellation_request(uuid)','EXECUTE');
 ASSERT has_function_privilege('authenticated','public.withdraw_club_event_cancellation_request(uuid,bigint,text)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.withdraw_club_event_cancellation_request(uuid,bigint,text)','EXECUTE');
 ASSERT NOT has_function_privilege('service_role','public.reconcile_club_event_cancellation_requests(integer,uuid)','EXECUTE');
 ASSERT NOT has_table_privilege('authenticated','public.club_event_cancellation_request_outcomes','SELECT');
 ASSERT NOT has_table_privilege('authenticated','campuslink_private.club_event_pending_cancellation_requests','INSERT');
 ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid='public.club_event_cancellation_request_outcomes'::regclass);
 ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid='campuslink_private.club_event_pending_cancellation_requests'::regclass);
 ASSERT NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid IN ('campuslink_private.resolve_cancellation_on_event_change()'::regprocedure,
  'campuslink_private.guard_pending_cancellation_request()'::regprocedure,'campuslink_private.index_pending_cancellation_request()'::regprocedure,
  'public.withdraw_club_event_cancellation_request(uuid,bigint,text)'::regprocedure,'public.reconcile_club_event_cancellation_requests(integer,uuid)'::regprocedure)
  AND (NOT prosecdef OR proowner<>(SELECT oid FROM pg_roles WHERE rolname='postgres')));

 ASSERT EXISTS(SELECT 1 FROM public.club_event_cancellation_request_outcomes o JOIN public.club_event_audit a ON a.id=o.evidence_audit_id
  WHERE o.event_id=f.rescheduled AND a.after_data->>'id'=o.revision_id::text);
 ASSERT EXISTS(SELECT 1 FROM public.club_event_cancellation_request_outcomes o JOIN public.club_event_audit a ON a.id=o.evidence_audit_id
  WHERE o.event_id=f.admin_rescheduled AND a.after_data#>>'{revision,id}'=o.revision_id::text);
 -- Natural completion before maintenance: simulate a previously published historical Event,
 -- never mutate the server clock or use production data. Keep its immutable revision intact.
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 pid:=public.create_leader_event_plan(f.club,'Naturally elapsed fixture','Historical fixture','public','off_campus','open',0);
 SELECT revision.* INTO r FROM public.club_events event JOIN public.club_event_revisions revision ON revision.id=event.effective_revision_id WHERE event.id=f.rescheduled;
 INSERT INTO public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,external_location,starts_at,ends_at,
  expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision,submitted_at)
 VALUES(pid,1,NULL,'Naturally elapsed fixture',r.description,r.audience,r.campus_kind,r.external_location,clock_timestamp()-interval '3 hours',clock_timestamp()-interval '1 hour',
 r.expected_attendance,r.capacity,r.registration_mode,r.fee_myr,r.submitted_by,r.leader_id_snapshot,r.leadership_revision,clock_timestamp()-interval '2 days') RETURNING id,ends_at INTO rid,boundary;
 INSERT INTO public.club_events(plan_id,club_id,effective_revision_id,published_by,published_at)
 VALUES(pid,f.club,rid,f.leader,clock_timestamp()-interval '2 days') RETURNING id INTO ev;
 UPDATE public.club_event_plans SET status='published',closed_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1 WHERE id=pid;
 INSERT INTO public.club_event_cancellation_requests(event_id,revision_id,expected_event_version,requested_by,administrator_name_snapshot,event_title_snapshot,reason,requested_at)
 VALUES(ev,rid,1,f.admin,'Local administrator','Naturally elapsed fixture','Historical pending concern',clock_timestamp()-interval '1 day') RETURNING id INTO req;
 ASSERT campuslink_private.cancellation_request_state(req,clock_timestamp())='closed_after_completion';
 ASSERT EXISTS(SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE request_id=req); -- unclosed-work index, not public business state
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);SET LOCAL ROLE authenticated;
 ASSERT NOT EXISTS(SELECT 1 FROM public.get_club_event_cancellation_requests(ev,NULL,true));
 ASSERT (SELECT NOT (x->>'can_withdraw')::boolean AND (x->>'resolution_at')::timestamptz=boundary FROM get_club_event_cancellation_requests(ev) x);
 PERFORM cancellation_lifecycle_test.expect_error(format('select withdraw_club_event_cancellation_request(%L,1,''Too late'')',req),'PT409');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(f.club,'history') x WHERE x->>'event_id'=ev::text);
 ASSERT NOT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(f.club,'published') x WHERE x->>'event_id'=ev::text);
 ASSERT NOT EXISTS(SELECT 1 FROM get_club_leader_event_dashboard(f.club,'needs_attention') x WHERE x->>'event_id'=ev::text);

 RESET ROLE;
 ASSERT campuslink_private.reconcile_cancellation_request(ev)='completed';
 ASSERT (SELECT outcome='closed_after_completion' AND effective_at=boundary FROM public.club_event_cancellation_request_outcomes WHERE request_id=req);
 ASSERT NOT EXISTS(SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE request_id=req);
 PERFORM 1 FROM public.clubs WHERE id=f.club FOR UPDATE;PERFORM 1 FROM public.club_events WHERE id=ev FOR UPDATE;
 PERFORM campuslink_private.maintain_event_locked(ev,clock_timestamp());
 ASSERT (SELECT status='completed' FROM public.club_events WHERE id=ev);
 ASSERT (SELECT count(*)=1 FROM public.club_event_cancellation_request_outcomes WHERE request_id=req);
 -- Persisted completion can also close an outstanding request directly, using end time.
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);ev:=cancellation_lifecycle_test.new_event(f.club,'Completion materialization');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);req:=public.request_club_event_cancellation(ev,1,'Concern before completion');
 SELECT revision.ends_at INTO boundary FROM public.club_events event JOIN public.club_event_revisions revision ON revision.id=event.effective_revision_id WHERE event.id=ev;
 PERFORM 1 FROM public.clubs WHERE id=f.club FOR UPDATE;PERFORM 1 FROM public.club_events WHERE id=ev FOR UPDATE;
 PERFORM campuslink_private.maintain_event_locked(ev,boundary+interval '1 microsecond');
 ASSERT (SELECT effective_at=boundary AND outcome='closed_after_completion' FROM public.club_event_cancellation_request_outcomes WHERE request_id=req);
 -- Future clock is an argument to the existing private maintenance test API only.
 -- Freeze deadline is effectively cancelled before a persisted Event update.
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);ev:=cancellation_lifecycle_test.new_event(f.club,'Freeze boundary');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);req:=public.request_club_event_cancellation(ev,1,'Freeze concern');PERFORM public.freeze_club_event(ev,1,'Disposable freeze');
 SELECT * INTO e FROM public.club_events WHERE id=ev;boundary:=e.freeze_cancellation_at;
 ASSERT campuslink_private.cancellation_request_state(req,boundary-interval '1 microsecond')='pending';
 ASSERT campuslink_private.cancellation_request_state(req,boundary)='fulfilled_by_cancellation';
 ASSERT campuslink_private.cancellation_request_terminal_at(e,boundary)=boundary;
 PERFORM 1 FROM public.clubs WHERE id=f.club FOR UPDATE;PERFORM 1 FROM public.club_events WHERE id=ev FOR UPDATE;
 PERFORM campuslink_private.maintain_event_locked(ev,boundary);
 ASSERT (SELECT effective_at=boundary AND outcome='fulfilled_by_cancellation' FROM public.club_event_cancellation_request_outcomes WHERE request_id=req);
 ASSERT NOT EXISTS(SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE request_id=req);
 -- Club inactivity deadline uses the same authoritative effective cancellation boundary.
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);ev:=cancellation_lifecycle_test.new_event(f.club,'Inactivity boundary');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);req:=public.request_club_event_cancellation(ev,1,'Inactivity concern');
 PERFORM public.change_club_status(f.club,'active','suspended','Disposable pause','Disposable pause');
 SELECT * INTO e FROM public.club_events WHERE id=ev;boundary:=e.inactive_club_deadline;
 ASSERT boundary IS NOT NULL;
 ASSERT campuslink_private.cancellation_request_state(req,boundary)='fulfilled_by_cancellation';
 ASSERT campuslink_private.cancellation_request_terminal_at(e,boundary)=boundary;
 PERFORM 1 FROM public.clubs WHERE id=f.club FOR UPDATE;PERFORM 1 FROM public.club_events WHERE id=ev FOR UPDATE;
 PERFORM campuslink_private.maintain_event_locked(ev,boundary);
 ASSERT (SELECT outcome='fulfilled_by_cancellation' AND effective_at=boundary FROM public.club_event_cancellation_request_outcomes WHERE request_id=req);
 ASSERT NOT EXISTS(SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE request_id=req);
 SELECT count(*) INTO n FROM public.club_event_cancellation_request_outcomes;
 PERFORM campuslink_private.maintain_event_locked(ev,boundary+interval '1 hour');
 ASSERT n=(SELECT count(*) FROM public.club_event_cancellation_request_outcomes);
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;
ROLLBACK;
