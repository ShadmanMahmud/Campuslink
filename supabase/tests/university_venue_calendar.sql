-- Disposable local fixtures only; never hosted. Requires proposed reads+hours.
begin;
do $$
declare admin uuid:=gen_random_uuid();leader uuid:=gen_random_uuid();student uuid:=gen_random_uuid();app uuid;club uuid;venue uuid;p uuid;r uuid;e uuid;q uuid;
 v bigint;n bigint;typed_revision uuid;typed_plan uuid;label text;result jsonb;t timestamptz:=((date_trunc('day',now() at time zone 'Asia/Kuala_Lumpur')+interval '60 days 9 hours') at time zone 'Asia/Kuala_Lumpur');
begin
 assert campuslink_private.venue_window_within_hours('2030-01-01 08:00+08','2030-01-01 10:00+08',0,0);
 assert not campuslink_private.venue_window_within_hours('2030-01-01 07:30+08','2030-01-01 09:00+08',0,0);
 assert campuslink_private.venue_window_within_hours('2030-01-01 22:00+08','2030-01-02 00:00+08',0,0);
 assert not campuslink_private.venue_window_within_hours('2030-01-01 22:00+08','2030-01-02 00:00+08',0,1);
 assert not campuslink_private.venue_window_within_hours('2030-01-01 23:00+08','2030-01-02 01:00+08',0,0);
 assert not campuslink_private.venue_window_within_hours('2030-01-01 08:00+08','2030-01-01 10:00+08',1,0);
 insert into auth.users(id,email,email_confirmed_at) values(admin,'calendar-admin@sd.taylors.edu.my',now()),(leader,'calendar-leader@sd.taylors.edu.my',now()),(student,'calendar-student@sd.taylors.edu.my',now());
 insert into public.profiles(id,full_name) values(admin,'Calendar Administrator'),(leader,'Calendar Leader'),(student,'Calendar Student');
 insert into campuslink_private.platform_administrators(user_id) values(admin);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) values(leader,'Calendar Club','Calendar regression fixture','approved',admin,now()) returning id into app;
 insert into public.clubs(application_id,leader_id,name,description) values(app,leader,'Calendar Club','Calendar regression fixture') returning id into club;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 set local role authenticated;
 venue:=public.save_club_event_venue(null,null,'Calendar LT20',100,true,null,'Registered facilities fixture');
 perform public.set_club_event_venue_buffers(venue,1,60,60,'Occupancy fixture');
 assert (public.get_university_venue_policy()->>'enforced')::boolean;
 assert exists(select 1 from public.get_admin_university_venues('cALeNDar lt') x where x.venue_id=venue);
 assert not exists(select 1 from public.get_admin_university_venues('does not match'));
 reset role;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'Calendar approved','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(p,1,'Calendar approved','Body','public','on_campus',t,t+interval '1 hour',venue,null,20,50,'open',0);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 e:=public.review_club_event_arrangements(r,v,'approved','Approved','Facilities confirmed',true);
 assert (select count(*)=3 from public.get_admin_venue_calendar(venue,t-interval '2 hours',t+interval '3 hours') x where x->>'event_id'=e::text);
 -- Initial occupancy outside hours rolls back the review, Event and booking.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'Too early with preparation','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(p,1,'Too early with preparation','Body','public','on_campus',t+interval '1 day'-interval '1 hour',t+interval '1 day',venue,null,20,50,'open',0);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert exists(select 1 from public.get_admin_venue_calendar(venue,t+interval '23 hours',t+interval '27 hours') x where x->>'kind'='request' and x->>'revision_id'=r::text);
 assert (select not (x->>'available')::boolean from public.get_admin_venue_options(r,t+interval '23 hours',t+interval '24 hours',venue) x);
 begin perform public.review_club_event_arrangements(r,v,'approved','Reject occupancy','Facilities checked',true);raise exception 'Early occupancy approved';exception when sqlstate 'PT422' then null;end;
 assert not exists(select 1 from public.club_events where plan_id=p);
 assert not exists(select 1 from public.club_event_reviews where revision_id=r);
 -- Typed names, including an exact registered-name match, remain unassigned.
 -- No name matching ever turns these requests into venue occupancy.
 foreach label in array array['LT20','Calendar LT20','Unknown university room'] loop
   perform set_config('request.jwt.claim.sub',leader::text,true);
   typed_plan:=public.create_leader_event_plan(club,'Typed '||label,'Private planning body','officers','on_campus','open',0);
   v:=public.save_club_event_arrangements_request(typed_plan,1,'Typed '||label,'Private planning body','officers','on_campus',
     t+interval '3 days',t+interval '3 days 1 hour',null,null,20,50,'open',0,label);
   typed_revision:=public.submit_club_event_arrangements(typed_plan,v);
   perform set_config('request.jwt.claim.sub',admin::text,true);
   set local role authenticated;
   assert exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days',label) x
     where x->>'revision_id'=typed_revision::text and x->>'requested_venue'=label
       and x->>'assignment_state'='unassigned' and x->>'venue_id' is null and x->>'booking_id' is null);
   assert not exists(select 1 from public.get_admin_venue_calendar(venue,t,t+interval '5 days') x
     where x->>'revision_id'=typed_revision::text), 'Typed venue text must not assign a calendar venue';
   reset role;
 end loop;
 assert (select count(*)=3 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days'));
 assert (select count(*)=2 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','lt20'));
 assert (select count(*)=1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','unknown'));
 assert not exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','%'));
 assert not exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days') x where x->>'revision_id'=r::text),
   'Registered pending requests belong only in the assigned venue calendar';
 assert (select count(*)=1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','',1,0));
 assert (select x->>'revision_id' from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','',1,0) x)
   is distinct from (select x->>'revision_id' from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','',1,1) x);
 assert not exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','',1,3));
 -- Resolve the final unknown-text request explicitly. Its original text and
 -- revision survive; only the resolved approved revision supplies the booking.
 select version into v from public.club_event_plans where id=typed_plan;
 result:=to_jsonb(public.review_club_event_venue_request(typed_revision,v,venue,'approved','Resolved to registered room','Facilities confirmed',true));
 assert not exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days') x where x->>'revision_id'=typed_revision::text);
 assert (select venue_id is null and requested_venue='Unknown university room' from public.club_event_revisions where id=typed_revision);
 assert exists(select 1 from public.get_admin_venue_calendar(venue,t,t+interval '5 days') x
   where x->>'kind'='booking' and x->>'revision_id'<>typed_revision::text and x->>'event_id'=(result#>>'{}'));
 -- Rejection removes the still-unresolved request from the actionable inbox.
 select (x->>'revision_id')::uuid,(x->>'plan_id')::uuid,(x->>'plan_version')::bigint into typed_revision,typed_plan,v
 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','LT20',1,0) x;
 perform public.review_club_event_venue_request(typed_revision,v,null,'rejected','Cannot accommodate request');
 assert not exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days') x where x->>'revision_id'=typed_revision::text);
 -- A draft edit supersedes the remaining submission; stale private requests
 -- must not remain discoverable as current requests.
 select (x->>'plan_id')::uuid,(x->>'plan_version')::bigint into typed_plan,v
 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days','',1,0) x;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 perform public.save_club_event_arrangements_request(typed_plan,v,'Revised draft','Body','officers','on_campus',
   t+interval '4 days',t+interval '4 days 1 hour',null,null,20,50,'open',0,'LT20');
 set local role authenticated;
 begin perform public.get_admin_unresolved_venue_requests(t,t+interval '5 days');raise exception 'Leader unresolved inbox access';exception when insufficient_privilege then null;end;
 reset role;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert not exists(select 1 from public.get_admin_unresolved_venue_requests(t,t+interval '5 days'));
 begin perform public.get_admin_unresolved_venue_requests(t,t+interval '43 days');raise exception 'Oversized date range';exception when invalid_parameter_value then null;end;
 begin perform public.get_admin_unresolved_venue_requests(t,t+interval '5 days',repeat('x',301));raise exception 'Oversized text';exception when invalid_parameter_value then null;end;
 -- Revised approval is covered by the same reservation trigger; old booking
 -- remains active when the replacement fails its occupancy boundary.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e;
 result:=public.revise_published_club_event(e,v,'Too early revision','Body','public','on_campus',t+interval '47 hours',t+interval '48 hours',venue,null,20,50,'open',0,'Reschedule fixture');
 q:=(result->>'request_id')::uuid;select version into v from public.club_events where id=e;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 begin perform public.review_club_event_revision(q,v,'approved','Attempt reschedule','University checked',true);raise exception 'Early replacement approved';exception when sqlstate 'PT422' then null;end;
 assert (select count(*)=1 from public.club_event_reservations where event_id=e and state='active');
 -- Enlarging buffers cannot push existing occupancy past the opening boundary.
 select version into v from public.club_event_venues where id=venue;
 begin perform public.set_club_event_venue_buffers(venue,v,61,60,'Too much preparation');raise exception 'Invalid occupancy configured';exception when sqlstate 'PT422' then null;end;
 assert (select preparation_minutes=60 from public.club_event_venue_buffer_settings where venue_id=venue);
 perform set_config('request.jwt.claim.sub',student::text,true);
 set local role authenticated;
 begin perform public.get_admin_venue_calendar(venue,t,t+interval '1 day');raise exception 'Student calendar access';exception when insufficient_privilege then null;end;
 begin perform public.get_admin_unresolved_venue_requests(t,t+interval '5 days');raise exception 'Student unresolved access';exception when insufficient_privilege then null;end;
 begin perform public.get_admin_university_venues();raise exception 'Student directory access';exception when insufficient_privilege then null;end;
 reset role;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform 1 from public.clubs where id=club for update;perform 1 from public.club_events where id=e for update;
 perform campuslink_private.maintain_event_locked(e,t+interval '1 hour 1 second');
 assert exists(select 1 from public.get_admin_venue_calendar(venue,t+interval '1 hour 15 minutes',t+interval '1 hour 45 minutes') x where x->>'kind'='cleanup' and x->>'event_id'=e::text),
   'Completed booking cleanup holds must remain visible in the current calendar';
 set constraints all immediate;set constraints all deferred;
end $$;
rollback;
