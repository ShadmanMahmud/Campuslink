BEGIN;
DO $test$
DECLARE f cancellation_lifecycle_test.fixture; e uuid; s uuid:=gen_random_uuid(); newcomer uuid:=gen_random_uuid();
 r uuid; v bigint; officer uuid:=gen_random_uuid(); live_student uuid:=gen_random_uuid(); appointment uuid; snapshot public.club_events; scheduled timestamptz; scheduled_end timestamptz;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 (s,s::text||'@sd.taylors.edu.my',clock_timestamp()),(newcomer,newcomer::text||'@sd.taylors.edu.my',clock_timestamp()),(officer,officer::text||'@sd.taylors.edu.my',clock_timestamp()),(live_student,live_student::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.profiles(id,full_name) VALUES(s,'Execution self-service fixture'),(newcomer,'Execution walk-in fixture'),(officer,'Execution officer fixture'),(live_student,'Execution live fixture');
 INSERT INTO public.club_membership_terms(club_id,student_id,started_at) VALUES(f.club,officer,clock_timestamp()-interval '1 day');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 e:=cancellation_lifecycle_test.new_event(f.club,'Execution test Event');
 SELECT * INTO STRICT snapshot FROM public.club_events WHERE id=e;
 PERFORM cancellation_lifecycle_test.expect_error(format('select control_club_event_execution(%L,1,''start'',true,true)',e),'PT422');
 SELECT starts_at,ends_at INTO scheduled,scheduled_end FROM public.club_event_revisions WHERE id=snapshot.effective_revision_id;
 ASSERT campuslink_private.event_start_window(snapshot)=scheduled-interval '30 minutes', 'execution fixture line 16';
 ASSERT NOT campuslink_private.event_can_start(snapshot,scheduled-interval '31 minutes'), 'execution fixture line 17';
 ASSERT NOT campuslink_private.event_can_start(snapshot,scheduled-interval '30 minutes 1 second'), 'execution fixture line 18';
 ASSERT campuslink_private.event_can_start(snapshot,scheduled-interval '30 minutes'), 'execution fixture line 19';
 ASSERT campuslink_private.event_can_start(snapshot,scheduled), 'execution fixture line 20';
 ASSERT campuslink_private.event_can_start(snapshot,scheduled_end-interval '1 second'), 'execution fixture line 21';
 ASSERT NOT campuslink_private.event_registration_open(snapshot,scheduled);
 ASSERT NOT campuslink_private.event_student_can_withdraw(e,scheduled);
 ASSERT NOT campuslink_private.event_can_start(snapshot,scheduled_end), 'execution fixture line 22';
 ASSERT campuslink_private.event_participation_state(e,scheduled)='active', 'execution fixture line 23';
 ASSERT campuslink_private.event_participation_state(e,scheduled_end)='completed', 'execution fixture line 24';
 -- Owner-only disposable initial snapshot near current time. Original revisions remain immutable.
 INSERT INTO public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,external_location,
 starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision)
 SELECT plan_id,2,id,title,description,audience,campus_kind,external_location,clock_timestamp()+interval '15 minutes',
 clock_timestamp()+interval '2 hours',expected_attendance,3,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision
 FROM public.club_event_revisions WHERE id=snapshot.effective_revision_id RETURNING id INTO r;
 UPDATE public.club_events SET effective_revision_id=r,version=2 WHERE id=e;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 r:=(public.register_for_club_event(e)->>'registration_id')::uuid;
 PERFORM cancellation_lifecycle_test.expect_error(format('select control_club_event_execution(%L,2,''start'',true,true)',e),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM cancellation_lifecycle_test.expect_error(format('select record_club_event_attendance(%L,%L)',e,r),'PT422');
 PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,true,true)',e,newcomer),'PT422');
 ASSERT (public.get_club_event_execution(e)->>'confirmed')::int=1, 'execution fixture line 39';
 ASSERT public.get_club_event_capabilities(e)->>'can_withdraw'='false';
 PERFORM public.control_club_event_execution(e,2,'start',true,true);
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 ASSERT public.get_club_event_capabilities(e)->>'can_withdraw'='false';
 PERFORM cancellation_lifecycle_test.expect_error(format('select cancel_club_event_registration(%L)',r),'PT422');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM cancellation_lifecycle_test.expect_error(format('select control_club_event_execution(%L,3,''start'',true,true)',e),'PT409');
 appointment:=public.appoint_club_officer(f.club,officer,'Execution fixture officer',false,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 PERFORM public.respond_to_club_officer_appointment(appointment,'accept');
 PERFORM cancellation_lifecycle_test.expect_error(format('select record_club_event_attendance(%L,%L)',e,r),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format('select control_club_event_execution(%L,3,''settings'',false,false)',e),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM public.set_club_event_officer_permissions(f.club,appointment,true,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 ASSERT public.get_club_event_execution(e)->>'can_check_in'='true', 'execution fixture line 50';
 ASSERT public.get_club_event_execution(e)->>'can_walk_in'='false', 'execution fixture line 51';
 ASSERT NOT (public.get_club_event_capabilities(e)->>'is_current_leader')::boolean, 'execution fixture line 52';
 ASSERT EXISTS(SELECT FROM public.search_club_event_execution_people(e,'self-service',false,false)), 'execution fixture line 53';
 PERFORM public.record_club_event_attendance(e,r);
 ASSERT EXISTS(SELECT FROM public.get_club_event_execution_history(e) h WHERE h->>'action'='check_in'), 'execution fixture line 55';
 ASSERT NOT EXISTS(SELECT FROM public.get_club_event_execution_history(e) h WHERE h->>'action'<>'check_in'), 'execution fixture line 56';
 PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,true,false)',e,newcomer),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM public.set_club_event_officer_permissions(f.club,appointment,false,true);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 ASSERT public.get_club_event_execution(e)->>'can_walk_in'='true', 'execution fixture line 61';
 ASSERT public.get_club_event_execution(e)->>'can_search_attendance'='false', 'execution fixture line 62';
 ASSERT EXISTS(SELECT FROM public.search_club_event_execution_people(e,'walk-in fixture',false,true)), 'execution fixture line 63';
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_execution_history(%L)',e),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format('select record_club_event_attendance(%L,%L)',e,r),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,true,true)',e,newcomer),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT (public.get_club_event_execution(e)->>'confirmed')::int=1, 'execution fixture line 68';
 PERFORM cancellation_lifecycle_test.expect_error(format('select record_club_event_attendance(%L,%L)',e,r),'PT409');
 PERFORM public.record_club_event_attendance(e,r,'Wrong person checked in');
 PERFORM public.control_club_event_execution(e,3,'settings',false,false);
 PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,true,false)',e,newcomer),'PT422');
 PERFORM public.control_club_event_execution(e,4,'settings',true,true);
 PERFORM public.register_club_event_walk_in(e,newcomer,true,true);
 ASSERT (public.get_club_event_execution(e)->>'checked_in')::int=1, 'execution fixture line 75';
 ASSERT (public.get_club_event_execution(e)->>'walk_ins')::int=1, 'execution fixture line 76';
 PERFORM set_config('request.jwt.claim.sub',live_student::text,true);
 ASSERT public.get_club_event_capabilities(e)->>'can_register'='true', 'execution fixture line 78';
 PERFORM public.register_for_club_event(e);
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_execution(%L)',e),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT (public.get_club_event_execution(e)->>'confirmed')::int=3, 'execution fixture line 82';
 ASSERT (public.get_club_event_execution(e)->>'checked_in')::int=1; -- self-service is not attendance
 PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,true,false)',e,officer),'PT409');
 PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,false,false)',e,officer),'22023');
 -- Freeze after actual commencement uses scheduled end, even if commencement was early.
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.freeze_club_event(e,5,'Local freeze while operating');
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 ASSERT public.get_club_event_capabilities(e)->>'can_withdraw'='false';
 ASSERT EXISTS(SELECT FROM public.get_my_club_events(50,0) row
   WHERE row->>'registration_id'=r::text AND row->>'can_withdraw'='false' AND row->>'attendance'='corrected');
 PERFORM cancellation_lifecycle_test.expect_error(format('select cancel_club_event_registration(%L)',r),'PT422');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 ASSERT public.get_club_event_lifecycle(e)->>'can_reclaim_venue'='false';
 PERFORM cancellation_lifecycle_test.expect_error(format('select reclaim_club_event_venue(%L,6,''Already operating'')',e),'PT422');
 RESET ROLE;
 SELECT * INTO STRICT snapshot FROM public.club_events WHERE id=e;
 SELECT ends_at INTO scheduled_end FROM public.club_event_revisions WHERE id=snapshot.effective_revision_id;
 ASSERT snapshot.freeze_cancellation_at=scheduled_end;
 ASSERT EXISTS(SELECT FROM public.club_event_lifecycle_authorizations a
   WHERE a.id=snapshot.lifecycle_authorization_id AND a.operation='freeze' AND a.to_deadline=scheduled_end);
 PERFORM cancellation_lifecycle_test.expect_error(
   format('update public.club_events set freeze_cancellation_at=freeze_cancellation_at+interval ''1 minute'' where id=%L',e),'PT422');

 ASSERT campuslink_private.event_participation_state(e,scheduled_end-interval '1 microsecond')='frozen';
 ASSERT campuslink_private.event_participation_state(e,scheduled_end)='cancelled';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT public.get_club_event_execution(e)->>'attendance_open'='false', 'execution fixture line 90';
 ASSERT (SELECT count(*)=3 FROM public.get_club_event_attendance_roster(e));
 PERFORM cancellation_lifecycle_test.expect_error(format('select record_club_event_attendance(%L,%L)',e,r),'PT422');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.unfreeze_club_event(e,6,'Local resume');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT public.get_club_event_execution(e)->>'registration_open'='false', 'execution fixture line 95';
 ASSERT public.get_club_event_execution(e)->>'attendance_open'='false', 'execution fixture line 96';
 ASSERT (public.get_club_event_execution(e)->>'checked_in')::int=1, 'execution fixture line 97';
 PERFORM public.control_club_event_execution(e,7,'completed');
 ASSERT public.get_club_event_capabilities(e)->>'effective_status'='completed', 'execution fixture line 99';
 ASSERT (SELECT count(*)=1 FROM public.get_club_event_attendance_roster(e,p_filter=>'checked_in'));
 ASSERT public.get_club_event_execution(e)->>'attendance_open'='false', 'execution fixture line 100';
 ASSERT EXISTS(SELECT FROM public.get_club_event_execution_history(e) a WHERE a->>'action'='check_in_corrected'), 'execution fixture line 101';
 ASSERT NOT has_table_privilege('authenticated','campuslink_private.event_execution_audit','SELECT'), 'execution fixture line 102';
 RESET ROLE;
 SELECT version INTO v FROM public.club_events WHERE id=e;
 ASSERT v=8, 'execution fixture line 105';
 SET CONSTRAINTS ALL IMMEDIATE;
END;
$test$;
-- Valid offers reserve capacity through temporary closure. Freeze forbids
-- acceptance while the existing suspended/unfrozen pre-start exception remains.
DO $offers$
DECLARE f cancellation_lifecycle_test.fixture; e uuid; invitee uuid:=gen_random_uuid(); offer uuid;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(invitee,invitee::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.profiles(id,full_name) VALUES(invitee,'Execution invitee fixture');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 e:=cancellation_lifecycle_test.new_event(f.club,'Execution invitation fixture');
 PERFORM cancellation_lifecycle_test.expect_error(format(
   'select issue_club_event_invitation_with_expiry(%L,%L,''custom'',clock_timestamp()+interval ''100 years'')',e,invitee),'22023');
 offer:=public.issue_club_event_invitation_with_expiry(e,invitee,'custom',clock_timestamp()+interval '1 hour');
 -- Verify retrieval of an actual receipt, not just lifecycle history.
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);

 ASSERT NOT has_function_privilege('authenticated','public.run_club_event_maintenance(integer)','EXECUTE');
 ASSERT has_function_privilege('service_role','public.run_club_event_maintenance(integer)','EXECUTE');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.freeze_club_event(e,1,'Local offer freeze');
 PERFORM set_config('request.jwt.claim.sub',invitee::text,true);
 ASSERT EXISTS(SELECT FROM public.get_my_club_event_notifications(50,0) notice WHERE notice->>'event_id'=e::text AND notice->>'status'='frozen');
 ASSERT (public.get_club_event_capabilities(e)->>'can_respond')::boolean, 'execution fixture line 124';
 ASSERT NOT (public.get_club_event_capabilities(e)->>'can_accept_invitation')::boolean, 'execution fixture line 125';
 PERFORM cancellation_lifecycle_test.expect_error(format('select respond_to_club_event_invitation(%L,''accept'')',offer),'PT422');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.unfreeze_club_event(e,2,'Local offer resume');
 PERFORM public.change_club_status(f.club,'active','suspended','Local suspension','Local suspension');
 PERFORM set_config('request.jwt.claim.sub',invitee::text,true);
 ASSERT public.get_club_event_capabilities(e)->>'can_accept_invitation'='true', 'execution fixture line 131';
 ASSERT public.respond_to_club_event_invitation(offer,'accept')->>'status'='confirmed', 'execution fixture line 132';
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.change_club_status(f.club,'suspended','active','Local reactivation',NULL);
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 DECLARE plan uuid; saved bigint; restricted uuid;
 BEGIN
   plan:=public.create_leader_event_plan(f.club,'Invitation only fixture','Test mode','public','off_campus','invitation_only',10);
   saved:=public.save_club_event_arrangements(plan,1,'Invitation only fixture','Test mode','public','off_campus',
    clock_timestamp()+interval '1 day',clock_timestamp()+interval '25 hours',NULL,'Fixture hall',1,4,'invitation_only',10);
   restricted:=public.publish_off_campus_club_event(plan,saved);
   ASSERT public.get_club_event_execution(restricted)->>'can_walk_in'='false', 'execution fixture line 142';
   PERFORM cancellation_lifecycle_test.expect_error(format('select register_club_event_walk_in(%L,%L,true,false)',restricted,invitee),'PT422');
 END;
 RESET ROLE;
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END;
$offers$;
DO $paid$
DECLARE f cancellation_lifecycle_test.fixture; p uuid; e uuid; v bigint;
 student uuid:=gen_random_uuid(); walk_in uuid:=gen_random_uuid(); registration uuid;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
  (student,student::text||'@sd.taylors.edu.my',clock_timestamp()),(walk_in,walk_in::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.profiles(id,full_name) VALUES(student,'Paid walk-in fixture'),(walk_in,'Paid immediate fixture');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 SET LOCAL ROLE authenticated;
 p:=public.create_leader_event_plan(f.club,'Paid open execution','Paid fixture','public','off_campus','open',10);
 v:=public.save_club_event_arrangements(p,1,'Paid open execution','Paid fixture','public','off_campus',
   clock_timestamp()+interval '29 minutes',clock_timestamp()+interval '2 hours',NULL,'Fixture hall',5,10,'open',10);
 e:=public.publish_off_campus_club_event(p,v);
 PERFORM set_config('request.jwt.claim.sub',student::text,true);
 ASSERT public.get_club_event_capabilities(e)->>'can_register'='true';
 ASSERT public.register_for_club_event(e)->>'status'='confirmed';
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT public.get_club_event_execution(e)->>'can_walk_in'='true', 'execution fixture line 166';
 ASSERT EXISTS(SELECT FROM public.search_club_event_execution_people(e,'Paid immediate',false,true)), 'execution fixture line 167';
 PERFORM public.control_club_event_execution(e,1,'start',true,true);
 PERFORM public.register_club_event_walk_in(e,walk_in,true,true);
 ASSERT public.get_club_event_execution(e)->>'historical_attendees'='1', 'execution fixture line 171';
 PERFORM public.cancel_published_club_event(e,2,'Local cancellation fixture');
 ASSERT public.get_club_event_execution(e)->>'historical_attendees'='1', 'execution fixture line 173';
 ASSERT EXISTS(SELECT FROM public.get_club_event_execution_history(e) a WHERE a->>'action'='check_in'), 'execution fixture line 174';
 RESET ROLE;
 -- Historical registration transitions do not erase check-ins.
 SELECT id INTO registration FROM public.club_event_registrations r WHERE r.event_id=e AND r.student_id=walk_in;
 PERFORM set_config('request.jwt.claim.sub',walk_in::text,true);
 UPDATE public.club_event_registrations SET status='cancelled',ended_at=clock_timestamp(),ended_by=walk_in WHERE id=registration;
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT public.get_club_event_execution(e)->>'checked_in'='0', 'execution fixture line 181';
 ASSERT public.get_club_event_execution(e)->>'historical_attendees'='1', 'execution fixture line 182';
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END;
$paid$;
-- Exercise approved venue allocation without moving the local server clock.
DO $venue$
DECLARE f cancellation_lifecycle_test.fixture; e public.club_events; b public.club_event_reservations; r public.club_event_revisions;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 SELECT * INTO STRICT e FROM public.club_events WHERE id=f.admin_rescheduled;
 SELECT * INTO STRICT r FROM public.club_event_revisions WHERE id=e.effective_revision_id;
 SELECT * INTO STRICT b FROM public.club_event_reservations WHERE event_id=e.id AND state='active';
 ASSERT NOT campuslink_private.event_can_start(e,r.starts_at-interval '30 minutes'), 'execution fixture line 194';
 ASSERT campuslink_private.event_can_start(e,r.starts_at), 'execution fixture line 195';
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.set_club_event_venue_buffers(b.venue_id,
   (SELECT version FROM public.club_event_venues WHERE id=b.venue_id),15,15,'Local preparation fixture');
 ASSERT NOT campuslink_private.event_can_start(e,r.starts_at-interval '15 minutes 1 second'), 'execution fixture line 199';
 ASSERT campuslink_private.event_can_start(e,r.starts_at-interval '15 minutes'), 'execution fixture line 200';
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 -- Simulate an existing commenced record for this future scheduled venue,
 -- so the early completion writer and timed cleanup can be tested independently.
 INSERT INTO campuslink_private.event_execution(event_id,revision_id,started_at,started_by,registration_open,attendance_open)
 VALUES(e.id,r.id,clock_timestamp()-interval '1 minute',f.leader,true,false);
 SET LOCAL ROLE authenticated;
 PERFORM public.control_club_event_execution(e.id,e.version,'completed');
 RESET ROLE;
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 ASSERT (SELECT state='active' FROM public.club_event_reservations WHERE id=b.id), 'execution fixture line 210';
 ASSERT EXISTS(SELECT FROM public.club_event_venue_buffer_holds WHERE reservation_id=b.id), 'execution fixture line 211';
 PERFORM 1 FROM public.clubs WHERE id=e.club_id FOR UPDATE;
 PERFORM 1 FROM public.club_events WHERE id=e.id FOR UPDATE;
 PERFORM campuslink_private.maintain_event_locked(e.id,r.ends_at);
 ASSERT (SELECT state='released' FROM public.club_event_reservations WHERE id=b.id), 'execution fixture line 215';
 ASSERT EXISTS(SELECT FROM public.club_event_venue_buffer_holds WHERE reservation_id=b.id), 'execution fixture line 216';
 PERFORM campuslink_private.maintain_event_locked(e.id,r.ends_at+interval '15 minutes');
 ASSERT NOT EXISTS(SELECT FROM public.club_event_venue_buffer_holds WHERE reservation_id=b.id), 'execution fixture line 218';
 SET CONSTRAINTS ALL IMMEDIATE;
END;
$venue$;

DO $granular$
DECLARE f cancellation_lifecycle_test.fixture; e uuid; officer uuid:=gen_random_uuid(); student uuid:=gen_random_uuid(); a uuid; offer uuid; reg uuid; concept uuid;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
  (officer,officer::text||'@sd.taylors.edu.my',clock_timestamp()),(student,student::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.profiles(id,full_name) VALUES(officer,'Granular test officer'),(student,'Granular test invitee');
 INSERT INTO public.club_membership_terms(club_id,student_id,started_at) VALUES(f.club,officer,clock_timestamp()-interval '1 day');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 e:=cancellation_lifecycle_test.new_event(f.club,'Granular permission fixture');
 a:=public.appoint_club_officer(f.club,officer,'Granular fixture officer',false,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 PERFORM public.respond_to_club_officer_appointment(a,'accept');
 ASSERT public.get_club_event_capabilities(e)->>'is_current_organizer'='false';
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_proposals(%L)',f.club),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM public.set_club_event_permission_flags(f.club,a,false,false,true,false,false,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 concept:=public.submit_club_event_proposal(f.club,'Own proposal','Fixture','public','off_campus','open',0);
 ASSERT EXISTS(SELECT FROM public.get_club_event_proposal(concept));
 ASSERT public.edit_club_event_proposal(concept,1,'Edited proposal','Fixture','public','off_campus','open',0)=2;
 PERFORM cancellation_lifecycle_test.expect_error(format('select issue_club_event_invitation(%L,%L)',e,student),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM public.set_club_event_permission_flags(f.club,a,false,false,false,true,false,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_proposal(%L)',concept),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_proposal_history(%L)',concept),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format(
   'select edit_club_event_proposal(%L,2,''Denied'',''Fixture'',''public'',''off_campus'',''open'',0)',concept),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format('select cancel_club_event_proposal(%L,2,''Denied'')',concept),'42501');
 offer:=public.issue_club_event_invitation(e,student);
 PERFORM cancellation_lifecycle_test.expect_error(format('select cancel_club_event_invitation(%L,''Do not withdraw'')',offer),'42501');
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_participants(%L)',e),'42501');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM public.set_club_event_permission_flags(f.club,a,false,false,false,false,true,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 ASSERT EXISTS(SELECT FROM public.get_club_event_invitations(e) row WHERE row->>'can_cancel'='true');
 ASSERT public.cancel_club_event_invitation(offer,'Test withdrawal')->>'status'='cancelled';
 PERFORM cancellation_lifecycle_test.expect_error(format('select issue_club_event_invitation(%L,%L)',e,student),'42501');
 PERFORM set_config('request.jwt.claim.sub',student::text,true);
 reg:=(public.register_for_club_event(e)->>'registration_id')::uuid;
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 PERFORM public.set_club_event_permission_flags(f.club,a,false,false,false,false,false,true);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 ASSERT EXISTS(SELECT FROM public.search_club_event_participants(e,'test invitee',20,0));
 ASSERT public.remove_club_event_participant(reg,'Test removal')->>'status'='removed';
 PERFORM cancellation_lifecycle_test.expect_error(format('select get_club_event_invitations(%L)',e),'42501');
 RESET ROLE;
END;
$granular$;

DO $frozen_media$
DECLARE f cancellation_lifecycle_test.fixture; p uuid; v bigint; e uuid; media record;
 officer uuid:=gen_random_uuid(); appointment uuid;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(officer,officer::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.club_membership_terms(club_id,student_id,started_at) VALUES(f.club,officer,clock_timestamp()-interval '1 day');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 SET LOCAL ROLE authenticated;
 appointment:=public.appoint_club_officer(f.club,officer,'Media boundary fixture',false,false);
 p:=public.create_leader_event_plan(f.club,'Frozen photo boundary','Body','officers','off_campus','open',0);
 SELECT * INTO STRICT media FROM public.reserve_club_event_image(p,'image/jpeg');
 PERFORM set_config('storage.operation','object.upload',true);
 INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('club-event-images',media.path,'{"mimetype":"image/jpeg","size":100}');
 v:=public.save_club_event_arrangements_media(p,1,'Frozen photo boundary','Body','officers','off_campus',
   clock_timestamp()+interval '1 day',clock_timestamp()+interval '25 hours',NULL,'Fixture hall',1,10,'open',0,NULL,ARRAY[media.image_id]);
 e:=public.publish_off_campus_club_event(p,v);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 PERFORM public.respond_to_club_officer_appointment(appointment,'accept');
 ASSERT public.club_event_image_access(media.path,'read'), 'Ordinary Officer audience access must remain available.';
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM public.freeze_club_event(e,1,'Media boundary fixture');
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 ASSERT NOT public.club_event_image_access(media.path,'read'), 'Officer status alone must not grant management-only media access.';
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT public.club_event_image_access(media.path,'read');
 PERFORM public.set_club_event_permission_flags(f.club,appointment,true,false,false,false,false,false);
 PERFORM set_config('request.jwt.claim.sub',officer::text,true);
 ASSERT public.club_event_image_access(media.path,'read'), 'An authorized attendance Officer can still read the Event context.';
 RESET ROLE;
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END;
$frozen_media$;

DO $expiry_cap$
DECLARE f cancellation_lifecycle_test.fixture; e uuid; offer uuid; student uuid:=gen_random_uuid();
 booked_end timestamptz; expiry_at timestamptz; now_at timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(student,student::text||'@sd.taylors.edu.my',now_at);
 INSERT INTO public.profiles(id,full_name) VALUES(student,'Expiry cap fixture');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 e:=cancellation_lifecycle_test.new_event(f.club,'Shortened invitation fixture');
 offer:=public.issue_club_event_invitation_with_expiry(e,student,'end',NULL);
 SELECT expires_at INTO STRICT booked_end FROM public.club_event_invitations WHERE id=offer;
 PERFORM cancellation_lifecycle_test.revise(e,interval '-2 hours');
 SELECT campuslink_private.event_invitation_expiry(i) INTO STRICT expiry_at
 FROM public.club_event_invitations i WHERE id=offer;
 ASSERT expiry_at=booked_end-interval '2 hours';
 PERFORM cancellation_lifecycle_test.revise(e,interval '3 hours','Longer again');
 ASSERT EXISTS(SELECT FROM public.club_event_invitations i WHERE i.id=offer AND i.expires_at=booked_end
   AND campuslink_private.event_invitation_expiry(i)=expiry_at AND NOT campuslink_private.event_invitation_valid(i,expiry_at));
 PERFORM set_config('request.jwt.claim.sub',student::text,true);
 ASSERT EXISTS(SELECT FROM public.get_my_club_event_invitations(50,0) row WHERE row->>'invitation_id'=offer::text
   AND (row->>'expires_at')::timestamptz=expiry_at);
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END;
$expiry_cap$;


DO $supersession$
DECLARE f cancellation_lifecycle_test.fixture; plan uuid; v bigint; e uuid; venue uuid; q uuid; proposed jsonb; scheduled timestamptz;
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 SELECT venue_id INTO STRICT venue FROM public.club_event_reservations WHERE event_id=f.admin_rescheduled ORDER BY created_at DESC,id DESC LIMIT 1;
 plan:=public.create_leader_event_plan(f.club,'Commencement supersession fixture','Test','public','off_campus','open',0);
 v:=public.save_club_event_arrangements(plan,1,'Commencement supersession fixture','Test','public','off_campus',
    clock_timestamp()+interval '15 minutes',clock_timestamp()+interval '2 hours',NULL,'Fixture Hall',2,8,'open',0);
 e:=public.publish_off_campus_club_event(plan,v);
 scheduled:=((date_trunc('day',clock_timestamp() at time zone 'Asia/Kuala_Lumpur')+interval '4 days 10 hours') at time zone 'Asia/Kuala_Lumpur');
 proposed:=public.revise_published_club_event(e,1,'Commencement supersession fixture','Needs university booking','public','on_campus',
   scheduled,scheduled+interval '1 hour',venue,NULL,2,8,'open',0,'Fixture revision');
 q:=(proposed->>'request_id')::uuid;
 ASSERT public.get_club_event_execution(e)->>'pending_revision'='true';
 PERFORM public.control_club_event_execution(e,(public.get_club_event_execution(e)->>'version')::bigint,'start',true,false);
 ASSERT EXISTS(SELECT FROM public.get_club_event_revision_requests(e) row
   WHERE row->>'request_id'=q::text AND row->>'superseded_by_commencement'='true' AND row->>'current'='false');
 PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
 PERFORM cancellation_lifecycle_test.expect_error(format(
  'select review_club_event_revision(%L,1,''approved'',''Fixture approval'',''External reference'',true,false)',q),'PT409');
 ASSERT NOT EXISTS(SELECT FROM public.club_event_reviews h JOIN public.club_event_change_requests r
   ON r.revision_id=h.revision_id WHERE r.id=q);
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END;
$supersession$;

DO $maintenance$
DECLARE f cancellation_lifecycle_test.fixture; e uuid; offer uuid; later_event uuid; later_offer uuid;
 student uuid:=gen_random_uuid(); touched integer; expiry timestamptz:=clock_timestamp()-interval '1 minute';
BEGIN
 SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(student,student::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.profiles(id,full_name) VALUES(student,'Maintenance offer fixture');
 INSERT INTO public.club_membership_terms(club_id,student_id,started_at,expires_at)
 VALUES(f.club,student,clock_timestamp()-interval '1 day',clock_timestamp()+interval '1 day');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 DECLARE plan uuid; saved bigint;
 BEGIN
   plan:=public.create_leader_event_plan(f.club,'Maintenance offer fixture','Test','public','off_campus','open',0);
   saved:=public.save_club_event_arrangements(plan,1,'Maintenance offer fixture','Test','public','off_campus',
     clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',NULL,'Fixture Hall',2,8,'open',0);
   e:=public.publish_off_campus_club_event(plan,saved);
 END;
 -- The original deadline is still in the future, but the simulated approved cap is past.
 INSERT INTO public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,recipient_name_snapshot,issuer_name_snapshot,
   offered_revision_id,issued_at,expires_at,recipient_audience)
 SELECT e,p.id,student,f.leader,'Maintenance offer fixture','Local Leader',v.effective_revision_id,
   clock_timestamp()-interval '2 minutes',clock_timestamp()+interval '1 minute','public'
 FROM public.club_event_plans p JOIN public.club_events v ON v.plan_id=p.id WHERE v.id=e RETURNING id INTO offer;
 INSERT INTO campuslink_private.event_invitation_expiry_limits VALUES(offer,expiry);
 PERFORM set_config('request.jwt.claim.sub',student::text,true);
 ASSERT EXISTS(SELECT FROM public.get_my_club_event_invitations(50,0) row
   WHERE row->>'invitation_id'=offer::text AND row->>'status'='expired');
 PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
 ASSERT EXISTS(SELECT FROM public.get_club_event_invitations(e) row
   WHERE row->>'invitation_id'=offer::text AND row->>'status'='expired');
 later_event:=cancellation_lifecycle_test.new_event(f.club,'Bounded maintenance fixture');
 INSERT INTO public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,recipient_name_snapshot,issuer_name_snapshot,
   offered_revision_id,issued_at,expires_at,recipient_audience)
 SELECT v.id,v.plan_id,student,f.leader,'Maintenance offer fixture','Local Leader',v.effective_revision_id,
   expiry-interval '1 minute',expiry,'public'
 FROM public.club_events v WHERE v.id=later_event RETURNING id INTO later_offer;
 FOR attempt IN 1..20 LOOP
   SET LOCAL ROLE service_role;
   touched:=(public.run_club_event_maintenance(1)->>'processed')::int;
   RESET ROLE;
   ASSERT touched<=1;
   EXIT WHEN touched=0;
 END LOOP;
 ASSERT touched=0, 'Repeated bounded batches must drain actionable work.';
 ASSERT EXISTS(SELECT FROM public.club_event_invitations WHERE id=later_offer AND status='expired');
 ASSERT EXISTS(SELECT FROM public.club_event_invitations WHERE id=offer AND status='expired' AND decided_at>=expiry AND decided_at<expires_at);
 ASSERT (SELECT count(*) FROM public.club_event_audit WHERE event_id=e AND action='invitation_closed' AND after_data->>'status'='expired')=1;
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
END;
$maintenance$;
ROLLBACK;
