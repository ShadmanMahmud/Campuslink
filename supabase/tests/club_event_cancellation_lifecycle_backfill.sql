-- Local disposable runner fixture BEFORE the proposed lifecycle migration. Never hosted.
CREATE SCHEMA cancellation_lifecycle_test;
GRANT USAGE ON SCHEMA cancellation_lifecycle_test TO authenticated;
CREATE TABLE cancellation_lifecycle_test.fixture(leader uuid,admin uuid,other_admin uuid,club uuid,rescheduled uuid,unchanged uuid,old_request jsonb,admin_rescheduled uuid);
CREATE FUNCTION cancellation_lifecycle_test.new_event(c uuid,title text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE p uuid; v bigint; t timestamptz:=((date_trunc('day',clock_timestamp() at time zone 'Asia/Kuala_Lumpur')+interval '140 days 10 hours') at time zone 'Asia/Kuala_Lumpur');
BEGIN
 p:=public.create_leader_event_plan(c,title,'Body','public','off_campus','open',0);
 v:=public.save_club_event_arrangements(p,1,title,'Body','public','off_campus',t,t+interval '2 hours',NULL,'Hall',1,20,'open',0);
 RETURN public.publish_off_campus_club_event(p,v);
END $$;
CREATE FUNCTION cancellation_lifecycle_test.revise(e uuid,d interval,location text DEFAULT 'Hall',venue uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE life jsonb:=public.get_club_event_lifecycle(e); a jsonb:=life->'arrangements';
BEGIN
 RETURN public.revise_published_club_event(e,(life->>'version')::bigint,a->>'title','Body updated','public',CASE WHEN venue IS NULL THEN 'off_campus' ELSE 'on_campus' END,
 (a->>'starts_at')::timestamptz+d,(a->>'ends_at')::timestamptz+d,venue,CASE WHEN venue IS NULL THEN location END,1,20,'open',0,'Local revision fixture');
END $$;
CREATE FUNCTION cancellation_lifecycle_test.expect_error(command text,expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE command;EXCEPTION WHEN OTHERS THEN IF sqlstate=expected THEN RETURN; END IF;RAISE;END;RAISE EXCEPTION 'Expected %, command succeeded',expected;END $$;
DO $$
DECLARE l uuid:=gen_random_uuid();ad uuid:=gen_random_uuid();ad2 uuid:=gen_random_uuid();c uuid;app uuid;e uuid;e2 uuid;r uuid;before jsonb;u uuid;e3 uuid;venue uuid;proposal jsonb;
BEGIN
 FOREACH u IN ARRAY ARRAY[l,ad,ad2] LOOP
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(u,u::text||'@sd.taylors.edu.my',clock_timestamp());
 INSERT INTO public.profiles(id,full_name) VALUES(u,'Local lifecycle actor');END LOOP;
 INSERT INTO campuslink_private.platform_administrators(user_id) VALUES(ad),(ad2);
 INSERT INTO public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) VALUES(l,'Request lifecycle fixture','Local regression application description','approved',ad,clock_timestamp()) RETURNING id INTO app;
 INSERT INTO public.clubs(application_id,leader_id,name,description) VALUES(app,l,'Request lifecycle fixture','Local regression club description') RETURNING id INTO c;
 PERFORM set_config('request.jwt.claim.sub',l::text,false);SET LOCAL ROLE authenticated;
 e3:=cancellation_lifecycle_test.new_event(c,'Historical administrator activation');
 e:=cancellation_lifecycle_test.new_event(c,'Historical reschedule');e2:=cancellation_lifecycle_test.new_event(c,'Historical body edit');
 PERFORM set_config('request.jwt.claim.sub',ad::text,false);
 PERFORM public.request_club_event_cancellation(e3,1,'Historical approved reschedule');
 venue:=public.save_club_event_venue(NULL,NULL,'Historical lifecycle hall',50,true,NULL,'Disposable fixture');
 r:=public.request_club_event_cancellation(e,1,'Original historical reason');PERFORM public.request_club_event_cancellation(e2,1,'Unchanged schedule reason');
 RESET ROLE;SELECT to_jsonb(x) INTO before FROM public.club_event_cancellation_requests x WHERE id=r;
 SET LOCAL ROLE authenticated;PERFORM set_config('request.jwt.claim.sub',l::text,false);
 PERFORM cancellation_lifecycle_test.revise(e,interval '1 day');PERFORM cancellation_lifecycle_test.revise(e2,interval '0');
 proposal:=cancellation_lifecycle_test.revise(e3,interval '1 day',NULL,venue);
 PERFORM set_config('request.jwt.claim.sub',ad::text,false);
 PERFORM public.review_club_event_revision((proposal->>'request_id')::uuid,(proposal->>'version')::bigint,'approved','Disposable approval','Disposable external verification',true);
 RESET ROLE;
 INSERT INTO cancellation_lifecycle_test.fixture VALUES(l,ad,ad2,c,e,e2,before,e3);
END $$;
