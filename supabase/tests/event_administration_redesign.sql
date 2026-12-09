-- Disposable local fixtures only. Never hosted.
begin;
do $$
declare leader uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 app uuid; club uuid; venue uuid; small uuid; p uuid; r uuid; e uuid; second_plan uuid; second_revision uuid;
 v bigint; before_v bigint; n bigint; request uuid; result jsonb; stamp timestamptz:=now()+interval '30 days';
 private_image record; official_image record; effective_before uuid; old_request uuid; other_venue uuid; resolved_revision uuid;
begin
 assert exists(select 1 from event_buffer_backfill_fixture f join public.club_event_reservations b on b.id=f.reservation_id
   join public.club_event_venue_buffer_holds h on h.reservation_id=b.id join public.club_event_venue_buffer_settings s on s.venue_id=f.venue_id
   where (to_jsonb(b)-'preparation_minutes'-'cleanup_minutes')=f.booking_before
     and h.preparation_minutes=0 and h.cleanup_minutes=0 and s.preparation_minutes=0 and s.cleanup_minutes=0),
   'Migration preserves existing booking history and initializes matching zero-buffer holds';
 assert strpos(lower(pg_get_functiondef('public.set_club_event_venue_buffers(uuid,bigint,integer,integer,text)'::regprocedure)),'for update nowait')>0,
   'Buffer configuration must not wait for booking locks while holding a venue';
 insert into auth.users(id,email,email_confirmed_at) values(leader,'redesign-leader@sd.taylors.edu.my',now()),
   (admin,'redesign-admin@sd.taylors.edu.my',now()),(other,'redesign-other@sd.taylors.edu.my',now());
 insert into public.profiles(id,full_name) values(leader,'Club Leader'),(admin,'University Administrator'),(other,'Other Student');
 insert into campuslink_private.platform_administrators(user_id) values(admin);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
   values(leader,'Redesign Club','Local regression fixture','approved',admin,now()) returning id into app;
 insert into public.clubs(application_id,leader_id,name,description) values(app,leader,'Redesign Club','Local regression fixture') returning id into club;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 venue:=public.save_club_event_venue(null,null,'Buffer hall',50,true,null,'Add approved university venue');
 small:=public.save_club_event_venue(null,null,'Small hall',2,true,null,'Add small university venue');
 assert (select preparation_minutes=0 and cleanup_minutes=0 from public.club_event_venue_buffer_settings where venue_id=small),'New venues have explicit zero-minute defaults';
 other_venue:=public.save_club_event_venue(null,null,'Disabled hall',null,false,null,'Not requestable');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 assert (select buffer_configured and available_to_request from public.get_club_event_venue_availability(club,stamp,stamp+interval '1 hour',1,2) where venue_id=small);
 assert not exists(select 1 from public.get_club_event_venue_availability(club,stamp,stamp+interval '1 hour',1,2) where venue_id=other_venue);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 select version into v from public.club_event_venues where id=venue;
 v:=public.set_club_event_venue_buffers(venue,v,0,60,'Facilities requires a 60-minute turnaround');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'PRIVATE CONCEPT','PRIVATE UNSUBMITTED BODY','public','on_campus','open',0);
 select * into private_image from public.reserve_club_event_image(p,'image/jpeg');
 insert into storage.objects(bucket_id,name,metadata) values('club-event-images',private_image.path,'{"mimetype":"image/jpeg","size":100}'::jsonb);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 set local role authenticated;
 assert public.get_admin_event_administration_version()=1;
 assert not exists(select 1 from public.get_admin_published_club_events(club));
 begin perform public.get_admin_club_event_plan(p);raise exception 'Private plan exposed';exception when insufficient_privilege then null;end;
 assert not public.club_event_image_access(private_image.path,'read');
 reset role;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 assert public.club_post_image_access('unrelated','read') is not true;
 assert public.club_event_image_access(private_image.path,'read'),'An administrator boundary must not remove actual Leader privileges';
 select * into official_image from public.reserve_club_event_image(p,'image/jpeg');
 insert into storage.objects(bucket_id,name,metadata) values('club-event-images',official_image.path,'{"mimetype":"image/jpeg","size":100}'::jsonb);
 v:=public.save_club_event_arrangements_media(p,1,'OFFICIAL REQUEST','Official submitted description','public','on_campus',stamp,stamp+interval '2 hours',venue,null,5,10,'open',0,null,array[official_image.image_id]);
 r:=public.submit_club_event_arrangements(p,v);
 select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert (public.get_admin_club_event_plan(p)->'draft')='null'::jsonb;
 assert public.get_admin_club_event_plan(p)->'plan'->>'description'='Official submitted description';
 assert public.club_event_image_access(official_image.path,'read');
 assert not public.club_event_image_access(private_image.path,'read');
 assert exists(select 1 from public.get_admin_club_event_review_cases('new_requests') x where x->>'revision_id'=r::text and (x->>'actionable')::boolean);
 perform public.review_club_event_arrangements(r,v,'changes_requested','Correct the schedule');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_event_plans where id=p;
 v:=public.save_club_event_arrangements_media(p,v,'OFFICIAL RESPONSE','Revised submitted description','public','on_campus',stamp,stamp+interval '2 hours',venue,null,5,10,'open',0,null,array[official_image.image_id]);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 result:=(select x from public.get_admin_club_event_review_cases('responses',null,'',1,0) x);
 assert result->>'revision_id'=r::text and (result->>'actionable')::boolean and (result->>'is_response')::boolean;
 assert exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'reason'='Correct the schedule');
 e:=public.review_club_event_arrangements(r,v,'approved','Approved','Facilities office confirmation',true);
 assert exists(select 1 from public.get_admin_published_club_events(null,'upcoming') x where x->>'event_id'=e::text);
 assert not exists(select 1 from public.get_admin_published_club_events(null,'ongoing'));
 assert not exists(select 1 from public.get_admin_published_club_events(null,'completed'));
 result:=public.get_admin_published_club_event(p);
 assert result->'event'->>'id'=e::text and result->'draft'='null'::jsonb;
 assert result->'effective_arrangements'->>'id'=r::text;
 effective_before:=r;
 -- A pending replacement must never replace the effective inspection payload.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e;
 result:=public.revise_published_club_event(e,v,'UNAPPROVED REPLACEMENT','Private proposed details','public','on_campus',stamp,stamp+interval '2 hours',venue,null,5,10,'open',0,'Propose title change');
 old_request:=(result->>'request_id')::uuid;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 result:=public.get_admin_published_club_event(p);
 assert result->'plan'->>'title'='OFFICIAL RESPONSE';
 assert result->'effective_arrangements'->>'id'=effective_before::text;
 assert public.get_admin_club_event_plan(p)->'plan'->>'title'='OFFICIAL RESPONSE';
 assert exists(select 1 from public.get_admin_club_event_revisions(p) x where not (x->>'is_effective')::boolean and x->'revision'->>'title'='UNAPPROVED REPLACEMENT');
 assert (select count(*)=1 from public.get_admin_club_event_review_cases('responses') x where x->>'case_id'=old_request::text and (x->>'actionable')::boolean);
 -- Supersession leaves the previous request in history, with no active badge.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e;
 result:=public.revise_published_club_event(e,v,'Corrected replacement','Proposed correction','public','on_campus',stamp,stamp+interval '2 hours',venue,null,5,10,'open',0,'Correct the title');
 request:=(result->>'request_id')::uuid;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert (select not (x->>'actionable')::boolean from public.get_admin_club_event_review_cases('responses') x where x->>'case_id'=old_request::text);
 select version into v from public.club_events where id=e;
 perform public.review_club_event_revision(request,v,'rejected','Keep the approved title');
 assert exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'case_id'=request::text and x->>'decision'='rejected' and not (x->>'actionable')::boolean);
 assert public.get_admin_published_club_event(p)->'effective_arrangements'->>'id'=effective_before::text;
 -- Successful replacement closes the previous immutable booking and replaces
 -- its buffer hold in the same approval transaction.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e;
 result:=public.revise_published_club_event(e,v,'Approved replacement','Approved details','public','on_campus',stamp,stamp+interval '2 hours',venue,null,5,10,'open',0,'Final corrected title');
 request:=(result->>'request_id')::uuid;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 select version into v from public.club_events where id=e;
 perform public.review_club_event_revision(request,v,'approved','Approved correction','Facilities reconfirmed',true);
 assert public.get_admin_published_club_event(p)->'plan'->>'title'='Approved replacement';
 assert exists(select 1 from public.club_event_reservations where revision_id=effective_before and state='superseded');
 assert not exists(select 1 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.revision_id=effective_before);
 assert (select count(*)=1 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.event_id=e);
 assert (select h.cleanup_minutes=60 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.event_id=e and b.state='active');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 assert (select not available_to_request from public.get_club_event_venue_availability(club,stamp+interval '2 hours 30 minutes',stamp+interval '3 hours 30 minutes',5,10) where venue_id=venue);
 assert (select available_to_request from public.get_club_event_venue_availability(club,stamp+interval '3 hours',stamp+interval '4 hours',5,10) where venue_id=venue);
 assert not exists(select 1 from public.get_club_event_venue_availability(club,stamp+interval '3 hours',stamp+interval '4 hours',5,10) where venue_id=small);
 second_plan:=public.create_leader_event_plan(club,'Conflicting booking','Description','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(second_plan,1,'Conflicting booking','Description','public','on_campus',stamp+interval '2 hours 30 minutes',stamp+interval '3 hours 30 minutes',venue,null,5,10,'open',0);
 second_revision:=public.submit_club_event_arrangements(second_plan,v);select version into v from public.club_event_plans where id=second_plan;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 begin
   perform public.review_club_event_arrangements(second_revision,v,'approved','Attempt conflict','Facilities confirmed',true);
   raise exception 'Buffer conflict approved';
 exception when sqlstate 'PT409' then null;end;
 assert not exists(select 1 from public.club_events where plan_id=second_plan);
 assert not exists(select 1 from public.club_event_reviews where revision_id=second_revision),'Failed approval must roll back the immutable review too';
 select version into before_v from public.club_events where id=e;
 perform public.freeze_club_event(e,before_v,'Freeze fixture','Temporarily frozen');
 assert exists(select 1 from public.get_admin_published_club_events(null,'frozen') x where x->>'event_id'=e::text);
 assert not exists(select 1 from public.get_admin_published_club_events(null,'upcoming') x where x->>'event_id'=e::text);
 select version into before_v from public.club_events where id=e;
 perform public.unfreeze_club_event(e,before_v,'Unfreeze fixture','Event resumed');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into before_v from public.club_events where id=e;
 perform public.cancel_published_club_event(e,before_v,'Cancelled for fixture','Event cancelled');
 assert not exists(select 1 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.event_id=e);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert not exists(select 1 from public.get_admin_published_club_events() x where x->>'event_id'=e::text);
 assert exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'kind'='cancellation' and x->>'event_id'=e::text);
 assert public.get_admin_published_club_event(p)->'event'->>'cancellation_reason'='Cancelled for fixture';
 -- Released cancellation frees the place; the same previously failed request can
 -- now be approved, with the original exact version and manual verification.
 select version into v from public.club_event_plans where id=second_plan;
 e:=public.review_club_event_arrangements(second_revision,v,'approved','No remaining conflict','Facilities checked again',true);
 assert exists(select 1 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.event_id=e);
 -- Completion closes immutable booking history but retains the finite cleanup
 -- window. This invokes the same locked maintenance helper as the public job.
 perform 1 from public.clubs where id=club for update;
 perform 1 from public.club_events where id=e for update;
 perform campuslink_private.maintain_event_locked(e,stamp+interval '3 hours 30 minutes 1 microsecond');
 assert (select status='completed' from public.club_events where id=e);
 assert exists(select 1 from public.club_event_reservations where event_id=e and state='released');
 assert exists(select 1 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.event_id=e);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 assert (select not available_to_request from public.get_club_event_venue_availability(club,stamp+interval '4 hours',stamp+interval '5 hours',5,10) where venue_id=venue);
 assert (select available_to_request from public.get_club_event_venue_availability(club,stamp+interval '4 hours 30 minutes',stamp+interval '5 hours 30 minutes',5,10) where venue_id=venue);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert exists(select 1 from public.get_admin_published_club_events(null,'completed') x where x->>'event_id'=e::text);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'After turnaround','Description','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(p,1,'After turnaround','Description','public','on_campus',stamp+interval '4 hours 30 minutes',stamp+interval '5 hours 30 minutes',venue,null,5,10,'open',0);
 r:=public.submit_club_event_arrangements(p,v); select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 e:=public.review_club_event_arrangements(r,v,'approved','Turnaround respected','Facilities verified',true);
 select version into before_v from public.club_event_venues where id=venue;
 begin perform public.set_club_event_venue_buffers(venue,before_v,30,60,'Preparation would conflict');raise exception 'Conflicting configuration accepted';exception when sqlstate 'PT409' then null;end;
 assert (select preparation_minutes=0 and cleanup_minutes=60 from public.club_event_venue_buffer_settings where venue_id=venue);
 assert (select version=before_v from public.club_event_venues where id=venue);
 assert (select preparation_minutes=0 from public.club_event_reservations where event_id=e and state='active');
 set constraints all immediate; set constraints all deferred;
 select version into v from public.club_event_venues where id=venue;
 begin perform public.set_club_event_venue_buffers(venue,v-1,0,30,'Stale update');raise exception 'Stale venue version accepted';exception when sqlstate 'PT409' then null;end;
 assert (select count(*) from public.club_event_venue_buffer_audit where venue_id=venue)=1;
 begin update public.club_event_venue_buffer_audit set reason='Changed' where venue_id=venue;raise exception 'Audit mutable';exception when check_violation then null;end;
 -- First-time submission invalidated by a subsequent save is retained as
 -- nonactionable history; a correction is a response, not another first case.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'Typed venue request','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements_request(p,1,'Typed venue request','Body','public','on_campus',stamp+interval '3 days',stamp+interval '3 days 2 hours',null,null,5,10,'open',0,'LT21');
 r:=public.submit_club_event_arrangements(p,v);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert (select count(*)=1 from public.get_admin_club_event_review_cases('new_requests') x where x->>'plan_id'=p::text and (x->>'actionable')::boolean);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_event_plans where id=p;
 v:=public.save_club_event_arrangements_request(p,v,'Corrected typed request','Body','public','on_campus',stamp+interval '3 days',stamp+interval '3 days 2 hours',null,null,5,10,'open',0,'LT21');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert not exists(select 1 from public.get_admin_club_event_review_cases('new_requests') x where x->>'plan_id'=p::text);
 assert exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'revision_id'=r::text and not (x->>'actionable')::boolean);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'revision_id'=r::text and (x->>'actionable')::boolean and (x->>'is_response')::boolean);
 perform public.review_club_event_venue_request(r,v,null,'rejected','Requested time unsuitable');
 assert exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'revision_id'=r::text and x->>'decision'='rejected' and not (x->>'actionable')::boolean);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_event_plans where id=p;
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 e:=public.review_club_event_venue_request(r,v,venue,'approved','Venue resolved','Facilities confirmed LT21 mapping',true);
 select effective_revision_id into resolved_revision from public.club_events where id=e;
 assert resolved_revision<>r;
 assert (select count(*)=1 from public.get_admin_club_event_review_cases('responses') x where x->>'revision_id'=r::text);
 assert not exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'revision_id'=resolved_revision::text),'Resolution is not a second review case';
 assert (select count(*)=3 from public.get_admin_club_event_review_cases('responses') x where x->>'plan_id'=p::text);
 assert not exists(select 1 from public.get_admin_club_event_review_cases('responses') x where x->>'plan_id'=p::text and (x->>'actionable')::boolean);
 assert (select count(*)=2 from public.club_event_reviews where revision_id in (r,resolved_revision) and decision='approved');
 assert public.get_admin_published_club_event(p)->'effective_arrangements'->>'id'=resolved_revision::text;
 begin perform public.review_club_event_venue_request(r,v,venue,'approved','Replay','Old verification',true);raise exception 'Replayed resolution succeeded';exception when sqlstate 'PT409' then null;end;
 -- A buffer-only rescheduling conflict rolls back review, booking replacement,
 -- effective revision, lifecycle tickets and notices together.
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e;
 result:=public.revise_published_club_event(e,v,'Buffer conflict revision','Body','public','on_campus',stamp+interval '5 hours 45 minutes',stamp+interval '6 hours 45 minutes',venue,null,5,10,'open',0,'Attempt rescheduling');
 request:=(result->>'request_id')::uuid;
 select revision_id into effective_before from public.club_event_change_requests where id=request;
 select version into before_v from public.club_events where id=e;
 select count(*) into n from public.club_event_notification_outbox where event_id=e;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 begin perform public.review_club_event_revision(request,before_v,'approved','Attempt conflicting revision','Facilities verified',true);raise exception 'Buffer rescheduling conflict approved';exception when sqlstate 'PT409' then null;end;
 assert (select effective_revision_id=resolved_revision and version=before_v from public.club_events where id=e);
 assert exists(select 1 from public.club_event_reservations where event_id=e and revision_id=resolved_revision and state='active');
 assert not exists(select 1 from public.club_event_reviews where revision_id=effective_before);
 assert (select count(*)=n from public.club_event_notification_outbox where event_id=e);
 -- Administrator freeze followed by the authorized automatic cancellation
 -- path releases holds while retaining the official cancelled Event history.
 perform public.freeze_club_event(e,before_v,'University freeze fixture','Await further notice');
 perform 1 from public.clubs where id=club for update;
 perform 1 from public.club_events where id=e for update;
 perform campuslink_private.maintain_event_locked(e,stamp+interval '3 days 1 microsecond');
 assert (select status='cancelled' and cancelled_by_system from public.club_events where id=e);
 assert not exists(select 1 from public.club_event_venue_buffer_holds h join public.club_event_reservations b on b.id=h.reservation_id where b.event_id=e);
 assert (select count(*)=1 from public.get_admin_club_event_review_cases('responses') x where x->>'event_id'=e::text and x->>'kind'='cancellation');
 -- Both ends participate: existing cleanup 15m + candidate preparation 30m
 -- require a 45m gap. Availability and actual approval must agree exactly.
 select version into v from public.club_event_venues where id=small;
 perform public.set_club_event_venue_buffers(small,v,30,15,'Preparation and turnaround required');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'Preparation booking','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(p,1,'Preparation booking','Body','public','on_campus',stamp+interval '10 days',stamp+interval '10 days 1 hour',small,null,1,2,'open',0);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 e:=public.review_club_event_arrangements(r,v,'approved','Approved','Facilities confirmed',true);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 assert (select not available_to_request from public.get_club_event_venue_availability(club,stamp+interval '10 days 1 hour 30 minutes',stamp+interval '10 days 2 hours 30 minutes',1,2) where venue_id=small);
 assert (select available_to_request from public.get_club_event_venue_availability(club,stamp+interval '10 days 1 hour 45 minutes',stamp+interval '10 days 2 hours 45 minutes',1,2) where venue_id=small);
 p:=public.create_leader_event_plan(club,'Preparation conflict','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(p,1,'Preparation conflict','Body','public','on_campus',stamp+interval '10 days 1 hour 30 minutes',stamp+interval '10 days 2 hours 30 minutes',small,null,1,2,'open',0);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 begin perform public.review_club_event_arrangements(r,v,'approved','Cannot fit','Facilities checked',true);raise exception 'Preparation conflict approved';exception when sqlstate 'PT409' then null;end;
 assert not exists(select 1 from public.club_events where plan_id=p);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 v:=public.save_club_event_arrangements(p,v,'Exact preparation boundary','Body','public','on_campus',stamp+interval '10 days 1 hour 45 minutes',stamp+interval '10 days 2 hours 45 minutes',small,null,1,2,'open',0);
 r:=public.submit_club_event_arrangements(p,v);select version into v from public.club_event_plans where id=p;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 e:=public.review_club_event_arrangements(r,v,'approved','Boundary fits','Facilities confirmed independently',true);
 assert exists(select 1 from public.club_event_reservations where event_id=e and preparation_minutes=30 and cleanup_minutes=15);
 set constraints all immediate; set constraints all deferred;
 perform set_config('request.jwt.claim.sub',other::text,true);
 set local role authenticated;
 begin perform public.get_admin_published_club_events();raise exception 'Ordinary student inspected Events';exception when insufficient_privilege then null;end;
 begin perform public.get_admin_club_event_review_cases();raise exception 'Ordinary student read reviews';exception when insufficient_privilege then null;end;
 begin perform public.get_club_event_venue_availability(club,stamp,stamp+interval '1 hour',1,2);raise exception 'Unrelated leader availability read';exception when insufficient_privilege then null;end;
 reset role;
 assert not has_function_privilege('authenticated','public.get_admin_club_events(uuid,text,text,integer,integer)','execute');
end $$;
rollback;
