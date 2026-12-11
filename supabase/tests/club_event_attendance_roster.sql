-- Disposable synthetic test database, after the Event execution fixtures.
BEGIN;
DO $test$
DECLARE
  f cancellation_lifecycle_test.fixture;
  e uuid; foreign_event uuid; other_club uuid; application uuid; first_id uuid; second_id uuid; record_id uuid; appointment uuid;
  student uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); other_student uuid:=gen_random_uuid();
  actor uuid; denied text;
  signature text := 'public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)';
BEGIN
  SELECT * INTO STRICT f FROM cancellation_lifecycle_test.fixture;
  FOREACH actor IN ARRAY ARRAY[student,officer,other_student] LOOP
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(actor,actor||'@sd.taylors.edu.my',clock_timestamp());
  END LOOP;
  INSERT INTO public.profiles(id,full_name,student_id) VALUES
    (student,'Roster Example','synthetic-roster-01'), (officer,'Roster Officer',null), (other_student,'Second Example',null);
  INSERT INTO public.club_membership_terms(club_id,student_id,started_at)
    VALUES(f.club,officer,clock_timestamp()-interval '1 day');
  INSERT INTO public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    VALUES(other_student,'Roster second club','Synthetic cross-club fixture','approved',f.admin,clock_timestamp()) RETURNING id INTO application;
  INSERT INTO public.clubs(application_id,leader_id,name,description)
    VALUES(application,other_student,'Roster second club','Synthetic cross-club fixture') RETURNING id INTO other_club;
  ASSERT NOT has_function_privilege('anon',signature,'EXECUTE');
  ASSERT NOT has_function_privilege('service_role',signature,'EXECUTE');
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',other_student::text,true);
  foreign_event:=cancellation_lifecycle_test.new_event(other_club,'Foreign roster fixture');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  e:=cancellation_lifecycle_test.new_event(f.club,'Roster fixture');
  denied:=format('select * from public.get_club_event_attendance_roster(%L)',e);
  appointment:=public.appoint_club_officer(f.club,officer,'Fixture officer',false,false);
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  PERFORM public.respond_to_club_officer_appointment(appointment,'accept');
  PERFORM cancellation_lifecycle_test.expect_error(denied,'42501');
  PERFORM set_config('request.jwt.claim.sub',student::text,true);
  record_id:=(public.register_for_club_event(e)->>'registration_id')::uuid;
  PERFORM cancellation_lifecycle_test.expect_error(denied,'42501');
  PERFORM set_config('request.jwt.claim.sub',other_student::text,true);
  PERFORM public.register_for_club_event(e);
  PERFORM set_config('request.jwt.claim.sub',f.admin::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(denied,'42501');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  PERFORM public.set_club_event_permission_flags(f.club,appointment,true,false,false,false,false,false);
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  SELECT registration_id INTO STRICT first_id FROM public.get_club_event_attendance_roster(e,p_limit=>1);
  SELECT registration_id INTO STRICT second_id FROM public.get_club_event_attendance_roster(e,p_after=>first_id,p_limit=>1);
  ASSERT first_id<second_id;
  ASSERT NOT EXISTS (SELECT FROM public.get_club_event_attendance_roster(e,p_after=>second_id));
  ASSERT (SELECT count(*)=2 FROM public.get_club_event_attendance_roster(e,'example',false,'no_check_in'));
  ASSERT (SELECT registration_id=record_id FROM public.get_club_event_attendance_roster(e,' SYNTHETIC-ROSTER-01 ',true));
  ASSERT NOT EXISTS (SELECT FROM public.get_club_event_attendance_roster(e,'roster-01',true));
  PERFORM cancellation_lifecycle_test.expect_error(format('select * from public.get_club_event_attendance_roster(%L)',foreign_event),'42501');
  PERFORM cancellation_lifecycle_test.expect_error(format('select * from public.get_club_event_attendance_roster(%L,p_limit=>51)',e),'22023');
  PERFORM cancellation_lifecycle_test.expect_error(format('select * from public.get_club_event_attendance_roster(%L)',gen_random_uuid()),'42501');
  RESET ROLE;
  INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,registration_id)
    VALUES(e,f.leader,'walk_in',record_id),(e,f.leader,'check_in',record_id);
  SET LOCAL ROLE authenticated;
  ASSERT (SELECT walk_in AND checked_in AND checked_in_at IS NOT NULL FROM public.get_club_event_attendance_roster(e,p_filter=>'checked_in'));
  RESET ROLE;
  INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,registration_id,reason)
    VALUES(e,f.leader,'check_in_corrected',record_id,'Synthetic correction');
  SET LOCAL ROLE authenticated;
  ASSERT NOT EXISTS (SELECT FROM public.get_club_event_attendance_roster(e,p_filter=>'checked_in'));
  ASSERT (SELECT count(*)=2 AND bool_and(checked_in_at IS NULL) FROM public.get_club_event_attendance_roster(e,p_filter=>'no_check_in'));
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  PERFORM public.set_club_event_permission_flags(f.club,appointment,true,true,true,true,true,true);
  PERFORM public.cancel_published_club_event(e,1,'Synthetic cancellation');
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  ASSERT (SELECT count(*)=2 FROM public.get_club_event_attendance_roster(e));
  PERFORM cancellation_lifecycle_test.expect_error(format('select record_club_event_attendance(%L,%L)',e,record_id),'PT422');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  PERFORM public.set_club_event_officer_permissions(f.club,appointment,false,true);
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(denied,'42501');
  PERFORM set_config('request.jwt.claim.sub',f.leader::text,true);
  PERFORM public.set_club_event_officer_permissions(f.club,appointment,true,false);
  PERFORM public.dismiss_club_officer(f.club,appointment);
  PERFORM set_config('request.jwt.claim.sub',officer::text,true);
  PERFORM cancellation_lifecycle_test.expect_error(denied,'42501');
  RESET ROLE;
END;
$test$;
ROLLBACK;
