BEGIN;
DO $test$
DECLARE
  f cancellation_lifecycle_test.fixture;
  event_id_ uuid; other_event uuid; venue uuid; replacement uuid; booking uuid; old_revision uuid;
  req uuid; v bigint; response jsonb; deadline timestamptz; replacement_start timestamptz; snapshot public.club_events;
  student uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); invitee uuid:=gen_random_uuid();
BEGIN
  SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
    (student,student::text||'@sd.taylors.edu.my',clock_timestamp()),(outsider,outsider::text||'@sd.taylors.edu.my',clock_timestamp()),
    (invitee,invitee::text||'@sd.taylors.edu.my',clock_timestamp());
  INSERT INTO public.profiles(id,full_name) VALUES(student,'Registered fixture'),(outsider,'Unrelated fixture'),(invitee,'Pending invitee fixture');
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  venue:=public.save_club_event_venue(NULL,NULL,'Reclaimed fixture hall',50,true,NULL,'Fixture venue');
  replacement:=public.save_club_event_venue(NULL,NULL,'Replacement fixture hall',50,true,NULL,'Fixture replacement');
  PERFORM public.set_club_event_venue_buffers(venue,1,15,30,'Fixture buffers');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  event_id_:=cancellation_lifecycle_test.new_event(f.club,'Venue reclamation fixture');
  response:=cancellation_lifecycle_test.revise(event_id_,interval '0',NULL,venue);
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.review_club_event_revision((response->>'request_id')::uuid,(response->>'version')::bigint,'approved','Fixture','Fixture verification',true);
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  PERFORM public.issue_club_event_invitation(event_id_,invitee);
  PERFORM set_config('request.jwt.claim.sub',student::text,true);
  PERFORM public.register_for_club_event(event_id_);
  PERFORM cancellation_lifecycle_test.expect_error(format('select reclaim_club_event_venue(%L,3,''Unauthorized'')',event_id_),'42501');
  PERFORM cancellation_lifecycle_test.expect_error(format('select admin_cancel_published_club_event(%L,3,''Unauthorized'')',event_id_),'42501');
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(format('select reclaim_club_event_venue(%L,3,''Must freeze first'')',event_id_),'PT422');
  PERFORM public.freeze_club_event(event_id_,3,'Hall unavailable','Event temporarily frozen.');
  RESET ROLE;
  SELECT id,revision_id INTO STRICT booking,old_revision FROM public.club_event_reservations WHERE event_id=event_id_ AND state='active';
  SELECT freeze_cancellation_at INTO deadline FROM public.club_events WHERE id=event_id_;
  ASSERT EXISTS(SELECT FROM public.club_event_venue_buffer_holds WHERE reservation_id=booking);
  SET LOCAL ROLE authenticated;
  PERFORM cancellation_lifecycle_test.expect_error(format('select reclaim_club_event_venue(%L,3,''Stale'')',event_id_),'PT409');
  PERFORM public.reclaim_club_event_venue(event_id_,4,'University requires the hall');
  PERFORM cancellation_lifecycle_test.expect_error(format('select unfreeze_club_event(%L,5,''Missing replacement'')',event_id_),'PT422');
  PERFORM cancellation_lifecycle_test.expect_error(format('select reclaim_club_event_venue(%L,5,''Duplicate'')',event_id_),'PT409');
  RESET ROLE;
  ASSERT (SELECT state='released' FROM public.club_event_reservations WHERE id=booking);
  ASSERT NOT EXISTS(SELECT FROM public.club_event_venue_buffer_holds WHERE reservation_id=booking);
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
  ASSERT (SELECT count(*)=3 FROM public.club_event_notification_outbox o JOIN public.club_event_status_history h ON h.id=o.status_history_id
    WHERE o.event_id=event_id_ AND h.status='venue_reclaimed' AND o.recipient_id IN (student,invitee,f.leader));
  ASSERT NOT EXISTS(SELECT FROM public.club_event_notification_outbox o JOIN public.club_event_status_history h ON h.id=o.status_history_id
    WHERE o.event_id=event_id_ AND h.status='venue_reclaimed' AND o.recipient_id=outsider);
  PERFORM cancellation_lifecycle_test.expect_error(format('delete from public.club_event_venue_reclamations where event_id=%L',event_id_),'23514');
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
  ASSERT NOT EXISTS(SELECT FROM public.discover_club_events(f.club,'Venue reclamation fixture','upcoming') x WHERE x.event_id=event_id_);
  PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_participation_details(%L)',event_id_),'42501');
  PERFORM set_config('request.jwt.claim.sub',student::text,true);
  ASSERT public.get_club_event_participation_details(event_id_)->>'venue_reclaimed'='true';
  ASSERT EXISTS(SELECT FROM public.get_my_club_event_notifications() x WHERE x->>'event_id'=event_id_::text AND x->>'status'='venue_reclaimed');
  PERFORM set_config('request.jwt.claim.sub',invitee::text,true);
  ASSERT EXISTS(SELECT FROM public.get_my_club_event_notifications() x WHERE x->>'event_id'=event_id_::text AND x->>'status'='venue_reclaimed');
  ASSERT public.get_club_event_participation_details(event_id_)->>'venue_reclaimed'='true';
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  ASSERT public.get_club_event_lifecycle(event_id_) #>> '{reclamation,reason}'='University requires the hall';
  ASSERT public.get_club_event_lifecycle(event_id_)->>'freeze_reason'='Hall unavailable';
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'needs_attention') x WHERE x->>'event_id'=event_id_::text AND x->>'venue_reclaimed'='true');
  ASSERT NOT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'published') x WHERE x->>'event_id'=event_id_::text);
  -- Reassign the original buffered slot through the existing approval path.
  other_event:=cancellation_lifecycle_test.new_event(f.club,'Slot reassignment fixture');
  response:=cancellation_lifecycle_test.revise(other_event,interval '0',NULL,venue);
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.review_club_event_revision((response->>'request_id')::uuid,(response->>'version')::bigint,'approved','Fixture','Fixture verification',true);
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  response:=cancellation_lifecycle_test.revise(event_id_,interval '30 minutes',NULL,venue);
  req:=(response->>'request_id')::uuid; v:=(response->>'version')::bigint;
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(format('select review_club_event_revision(%L,%L,''approved'',''Fixture'',''Fixture verification'',true,true)',req,v),'PT409');
  ASSERT public.get_club_event_lifecycle(event_id_)->>'venue_reclaimed'='true';
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  response:=cancellation_lifecycle_test.revise(event_id_,interval '0',NULL,replacement);
  req:=(response->>'request_id')::uuid; v:=(response->>'version')::bigint;
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'needs_attention') x
    WHERE x->>'event_id'=event_id_::text AND x->>'reclamation_stage'='awaiting_approval');
  ASSERT NOT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'published') x WHERE x->>'event_id'=event_id_::text);
  ASSERT public.get_club_event_lifecycle(event_id_)->>'venue_reclaimed'='true';
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.review_club_event_revision(req,v,'rejected','Reject fixture revision');
  ASSERT public.get_club_event_lifecycle(event_id_)->>'venue_reclaimed'='true';
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  response:=cancellation_lifecycle_test.revise(event_id_,interval '-1 day',NULL,replacement);
  req:=(response->>'request_id')::uuid; v:=(response->>'version')::bigint;
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(format('select review_club_event_revision(%L,%L,''approved'',''Fixture'',NULL,false,true)',req,v),'22023');
  PERFORM cancellation_lifecycle_test.expect_error(format('select review_club_event_revision(%L,%L,''approved'',''Fixture'',''Fixture verification'',true,false)',req,v),'PT422');
  PERFORM public.review_club_event_revision(req,v,'approved','Approve replacement','Fixture verification',true,true);
  ASSERT public.get_club_event_lifecycle(event_id_)->>'status'='frozen';
  ASSERT public.get_club_event_lifecycle(event_id_)->>'venue_reclaimed'='false';
  ASSERT (public.get_club_event_lifecycle(event_id_)->>'freeze_deadline')::timestamptz=deadline;
  RESET ROLE;
  SELECT * INTO STRICT snapshot FROM public.club_events WHERE id=event_id_;
  SELECT starts_at INTO STRICT replacement_start FROM public.club_event_revisions WHERE id=snapshot.effective_revision_id;
  ASSERT replacement_start<deadline;
  ASSERT campuslink_private.event_reclamation_can_resume(snapshot,replacement_start-interval '1 microsecond');
  ASSERT NOT campuslink_private.event_reclamation_can_resume(snapshot,replacement_start);
  ASSERT NOT campuslink_private.event_reclamation_can_resume(snapshot,deadline);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'needs_attention') x
    WHERE x->>'event_id'=event_id_::text AND x->>'reclamation_stage'='awaiting_resumption' AND x->>'location'='Replacement fixture hall');
  ASSERT NOT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'published') x WHERE x->>'event_id'=event_id_::text);
  response:=cancellation_lifecycle_test.revise(event_id_,interval '2 days',NULL,replacement);
  req:=(response->>'request_id')::uuid; v:=(response->>'version')::bigint;
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.review_club_event_revision(req,v,'approved','Second replacement','Fixture verification',true,true);
  ASSERT (public.get_club_event_lifecycle(event_id_)->>'freeze_deadline')::timestamptz=deadline;
  PERFORM public.unfreeze_club_event(event_id_,v+1,'Replacement ready');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'published') x
    WHERE x->>'event_id'=event_id_::text AND x->>'reclamation_stage' IS NULL);
  ASSERT NOT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'needs_attention') x WHERE x->>'event_id'=event_id_::text);
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.request_club_event_cancellation(event_id_,v+2,'Pending administrative request');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'needs_attention') x WHERE x->>'event_id'=event_id_::text AND x->>'cancellation_request_pending'='true');
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'published') x WHERE x->>'event_id'=event_id_::text);
  PERFORM set_config('request.jwt.claim.sub',student::text,true);
  ASSERT EXISTS(SELECT FROM public.get_my_club_event_notifications() x WHERE x->>'event_id'=event_id_::text
    AND x->>'status'='venue_reclaimed' AND x#>>'{event,status}'='active');
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);

  PERFORM public.admin_cancel_published_club_event(event_id_,v+2,'University ends the Event');
  ASSERT (SELECT x->>'status'='fulfilled_by_cancellation' FROM public.get_club_event_cancellation_requests(event_id_) x);
  PERFORM cancellation_lifecycle_test.expect_error(format('select admin_cancel_published_club_event(%L,%L,''Repeat'')',event_id_,v+3),'PT409');
  RESET ROLE;
  ASSERT (SELECT status='cancelled' AND NOT cancelled_by_system AND cancellation_actor_id=f.admin FROM public.club_events WHERE id=event_id_);
  ASSERT NOT EXISTS(SELECT FROM public.club_event_reservations WHERE event_id=event_id_ AND state='active');
  ASSERT (SELECT count(*)=2 FROM public.club_event_reservations WHERE event_id=event_id_ AND state='released');
  ASSERT (SELECT count(*)=1 FROM public.club_event_reservations WHERE event_id=event_id_ AND state='superseded');
  ASSERT (SELECT count(*)=1 FROM public.club_event_registrations WHERE event_id=event_id_ AND status='confirmed');
  ASSERT (SELECT count(*)=1 FROM public.club_event_status_history WHERE event_id=event_id_ AND status='cancelled');
  ASSERT EXISTS(SELECT FROM public.club_event_invitations WHERE event_id=event_id_ AND recipient_id=invitee AND status='invalidated');
  ASSERT NOT has_table_privilege('authenticated','public.club_event_venue_reclamations','SELECT');
  SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
  -- The reassigned Event may also be reclaimed, then cancelled by its Leader.
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.freeze_club_event(other_event,3,'Second fixture freeze');
  PERFORM public.reclaim_club_event_venue(other_event,4,'Second fixture reclaim');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(format('select admin_cancel_published_club_event(%L,5,''Not an administrator'')',other_event),'42501');
  PERFORM public.cancel_published_club_event(other_event,5,'Replacement unavailable');
  ASSERT EXISTS(SELECT FROM public.get_club_leader_event_dashboard(f.club,'history') x WHERE x->>'event_id'=other_event::text);
  RESET ROLE;
  ASSERT (SELECT count(*)=1 FROM public.club_event_reservations WHERE event_id=other_event AND state='released');
  -- A reclaimed Event held through its deadline is effectively cancelled.
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  other_event:=cancellation_lifecycle_test.new_event(f.club,'Reclaimed deadline fixture');
  response:=cancellation_lifecycle_test.revise(other_event,interval '0',NULL,venue);
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.review_club_event_revision((response->>'request_id')::uuid,(response->>'version')::bigint,'approved','Fixture','Fixture verification',true);
  PERFORM public.freeze_club_event(other_event,3,'Third fixture freeze');
  PERFORM public.reclaim_club_event_venue(other_event,4,'Third fixture reclaim');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  response:=cancellation_lifecycle_test.revise(other_event,interval '4 days',NULL,replacement);
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM public.review_club_event_revision((response->>'request_id')::uuid,(response->>'version')::bigint,'approved','Approve before cutoff','Fixture verification',true,true);
  SELECT freeze_cancellation_at INTO deadline FROM public.club_events WHERE id=other_event;
  SELECT id INTO STRICT booking FROM public.club_event_reservations WHERE event_id=other_event AND state='active';
  ASSERT campuslink_private.event_participation_state(other_event,deadline-interval '1 microsecond')='frozen';
  ASSERT campuslink_private.event_participation_state(other_event,deadline)='cancelled';
  PERFORM 1 FROM public.clubs WHERE id=f.club FOR UPDATE;
  PERFORM 1 FROM public.club_events WHERE id=other_event FOR UPDATE;
  PERFORM campuslink_private.maintain_event_locked(other_event,deadline);
  ASSERT (SELECT status='cancelled' AND cancelled_by_system FROM public.club_events WHERE id=other_event);
  ASSERT (SELECT state='released' FROM public.club_event_reservations WHERE id=booking);
  ASSERT NOT EXISTS(SELECT FROM public.club_event_venue_buffer_holds WHERE reservation_id=booking);
  PERFORM cancellation_lifecycle_test.expect_error(format('select unfreeze_club_event(%L,8,''Past deadline'')',other_event),'PT409');
  ASSERT NOT EXISTS(SELECT FROM public.club_event_reservations WHERE event_id=other_event AND state='active');
  -- Losing current access must not break the Leader's entire notification feed,
  -- and a reclamation outbox recipient gets no private arrangements through it.
  PERFORM public.change_club_status(f.club,'active','suspended','Fixture suspension','Fixture suspension');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);SET LOCAL ROLE authenticated;
  ASSERT EXISTS(SELECT FROM public.get_my_club_event_notifications() x WHERE x->>'event_id'=event_id_::text
    AND x->>'status'='venue_reclaimed' AND x#>>'{event,historical_details_unavailable}'='true'
    AND x#>>'{event,current_status_unavailable}'='true'
    AND x#>>'{event,status}' IS NULL AND x#>>'{event,location}' IS NULL);
  RESET ROLE;
  SET CONSTRAINTS ALL IMMEDIATE;
END;
$test$;
ROLLBACK;
