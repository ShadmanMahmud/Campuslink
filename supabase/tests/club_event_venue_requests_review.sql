-- Disposable local test fixtures only. Never run against a hosted project.
-- Run with CAMPUSLINK_TEST_VENUE_REQUESTS=1 using run_club_home.cjs.
begin;
create schema venue_request_review_test;
grant usage on schema venue_request_review_test to authenticated;
create function venue_request_review_test.expect_error(command text, expected text) returns void
language plpgsql security invoker as $$ begin
 begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected %, command succeeded: %',expected,command;
end $$;
create function venue_request_review_test.save(plan uuid,v bigint,opts jsonb default '{}') returns bigint
language sql security invoker as $$
 select public.save_club_event_arrangements_request(plan,v,
 case when opts?'title' then opts->>'title' else 'Venue review' end,
 case when opts?'description' then opts->>'description' else 'Local venue review regression' end,
 case when opts?'audience' then opts->>'audience' else 'public' end,
 case when opts?'campus' then opts->>'campus' else 'on_campus' end,
 case when opts?'start' then (opts->>'start')::timestamptz else now()+interval '30 days' end,
 case when opts?'end' then (opts->>'end')::timestamptz else now()+interval '30 days 2 hours' end,
 (opts->>'venue')::uuid,opts->>'location',
 case when opts?'attendance' then (opts->>'attendance')::integer else 5 end,
 case when opts?'capacity' then (opts->>'capacity')::integer else 10 end,
 case when opts?'mode' then opts->>'mode' else 'open' end,
 case when opts?'fee' then (opts->>'fee')::numeric else 0 end,
 case when opts?'request' then opts->>'request' else 'LT21' end);
$$;
create function venue_request_review_test.fail_publication() returns trigger language plpgsql as $$ begin
 if current_setting('test.venue_publication_failure',true)='1' then raise exception 'Disposable publication failure'; end if;
 return new;
end $$;
create trigger venue_review_publication_failure before insert on public.club_event_status_history
 for each row execute function venue_request_review_test.fail_publication();
do $$
declare leader uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid();
 application uuid; club uuid; p uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; r uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid;
 venue uuid; disabled uuid; small uuid; result uuid; published uuid; v bigint; opts jsonb; data jsonb; f record;
 count_r bigint; count_a bigint; d_before jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at) values(leader,'venue-review-leader@sd.taylors.edu.my',now()),(admin,'venue-review-admin@sd.taylors.edu.my',now()),(stranger,'venue-review-student@sd.taylors.edu.my',now()),(unverified,'venue-review-unverified@sd.taylors.edu.my',null);
 insert into public.profiles(id,full_name) values(leader,'Leader'),(admin,'Verified administrator'),(stranger,'Student');
 insert into campuslink_private.platform_administrators(user_id) values(admin),(unverified);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) values(leader,'Venue review club','Disposable local test','approved',admin,now()) returning id into application;
 insert into public.clubs(application_id,leader_id,name,description) values(application,leader,'Venue review club','Disposable local test') returning id into club;
 assert exists(select 1 from pg_constraint where conrelid='public.club_event_revisions'::regclass and conname='club_event_revisions_check4'); -- paid-event rule retained
 assert exists(select 1 from pg_constraint where conrelid='public.club_event_arrangement_drafts'::regclass and conname='club_event_arrangement_drafts_check3');
 assert not exists(select 1 from pg_constraint where conrelid='public.club_event_revisions'::regclass and conname='club_event_revisions_check5');
 assert exists(select 1 from pg_constraint where conrelid='public.club_event_revisions'::regclass and conname='club_event_revisions_location_shape');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'Venue review','Local test concept','public','on_campus','open',0);
 for opts in select value from jsonb_array_elements('[{"request":null},{"request":""},{"request":"   "},{"request":"\t\n"},{"location":"Mixed campus"},{"campus":"off_campus","location":"Hall"},{"campus":"wrong"},{"audience":"wrong"},{"mode":"wrong"},{"fee":1},{"fee":-1},{"fee":"NaN"},{"fee":0.001},{"start":null},{"start":"infinity"},{"end":"-infinity"},{"start":"2000-01-01T00:00:00Z"},{"attendance":null},{"attendance":0},{"capacity":0},{"attendance":11,"capacity":10},{"title":""},{"description":""}]'::jsonb) loop
  perform venue_request_review_test.expect_error(format('select venue_request_review_test.save(%L,1,%L::jsonb)',p,opts),'22023');
 end loop;
 perform venue_request_review_test.expect_error(format('select venue_request_review_test.save(%L,1,%L::jsonb)',p,jsonb_build_object('request',repeat('X',301))),'22023');
 perform venue_request_review_test.expect_error(format('select venue_request_review_test.save(%L,1,%L::jsonb)',p,jsonb_build_object('start',now()+interval '31 days','end',now()+interval '30 days')),'22023');
 assert (select version=1 from public.club_event_plans where id=p);
 assert not exists(select 1 from public.club_event_arrangement_drafts where plan_id=p);
 v:=venue_request_review_test.save(p,1,'{"request":"  LT21  "}');
 assert v=2;
 data:=public.get_club_event_arrangements(p);
 assert data->'draft'->>'requested_venue'='LT21' and data->'draft'->>'venue_id' is null;
 assert data ?& array['plan','draft','event_id'];
 perform venue_request_review_test.expect_error(format('select venue_request_review_test.save(%L,1)',p),'PT409');
 r:=public.submit_club_event_arrangements(p,v);
 select version into v from public.club_event_plans where id=p;
 assert (select requested_venue='LT21' and venue_id is null and external_location is null from public.club_event_revisions where id=r);
 perform venue_request_review_test.expect_error(format('update public.club_event_revisions set requested_venue=''LT12'' where id=%L',r),'23514');
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 perform venue_request_review_test.expect_error(format('select venue_request_review_test.save(%L,%s)',p,v),'42501');
 perform venue_request_review_test.expect_error(format('select * from public.get_club_event_review_queue()'),'42501');
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,null,''approved'',''Forged'')',r,v),'42501');
 perform set_config('request.jwt.claim.sub',unverified::text,true);
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,null,''approved'',''Forged'')',r,v),'42501');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 venue:=public.save_club_event_venue(null,null,'Review LT21',20,true,'University office','Register test venue');
 disabled:=public.save_club_event_venue(null,null,'Disabled review room',20,false,'University office','Disabled');
 small:=public.save_club_event_venue(null,null,'Small review room',4,true,'University office','Small capacity');
 select value into data from public.get_club_event_review_queue() value where value->>'revision_id'=r::text;
 assert data ?& array['revision_id','plan_id','plan_version','club_id','club_name','title','submitted_at','venue_id','venue_name','venue_capacity','starts_at','ends_at','expected_attendance','capacity','can_review','requested_venue'];
 assert data->>'requested_venue'='LT21' and data->>'venue_id' is null and (data->>'can_review')::boolean;
 select to_jsonb(d) into d_before from public.club_event_arrangement_drafts d where plan_id=p;
 select count(*) into count_a from public.club_event_audit where plan_id=p;
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,null,''Invalid'')',r,v,venue),'22023');
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Disabled'',''Checked'',true)',r,v,disabled),'PT422');
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Small'',''Checked'',true)',r,v,small),'PT422');
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Missing check'',''Checked'',false)',r,v,venue),'22023');
 assert (select count(*) from public.club_event_revisions where plan_id=p)=1;
 assert not exists(select 1 from public.club_event_reviews where revision_id=r);
 assert not exists(select 1 from public.club_events where plan_id=p);
 assert (select to_jsonb(d) from public.club_event_arrangement_drafts d where plan_id=p)=d_before;
 assert (select count(*) from public.club_event_audit where plan_id=p)=count_a;
 perform set_config('test.venue_publication_failure','1',true);
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Rollback'',''Checked'',true)',r,v,venue),'P0001');
 perform set_config('test.venue_publication_failure','0',true);
 assert not exists(select 1 from public.club_events where plan_id=p);
 assert (select count(*) from public.club_event_revisions where plan_id=p)=1;
 assert (select count(*) from public.club_event_audit where plan_id=p)=count_a;
 -- A higher historical revision must not cause numbering collision. Supported
 -- writers serialize on the same plan lock; this fixture also checks robustness
 -- when the selected current submission is not the highest historical number.
 insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision,requested_venue)
 select plan_id,revision_number+1,id,title,description,audience,campus_kind,venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision,requested_venue from public.club_event_revisions where id=r;
 -- Raw padded availability exceeds 1,000 chars, but its normalized value is
 -- valid. Both approval rows must copy the canonical metadata from the core RPC.
 published:=public.review_club_event_venue_request(r,v,venue,'approved','  Approved  ',repeat(' ',600)||'Facilities verified'||repeat(' ',600),true);
 assert (select status='published' from public.club_event_plans where id=p);
 assert (select count(*) from public.club_event_reviews x join public.club_event_revisions z on z.id=x.revision_id where z.plan_id=p)=2;
 assert (select count(*) from public.club_event_reviews x join public.club_event_revisions z on z.id=x.revision_id where z.plan_id=p and x.reason='Approved' and x.availability_reference='Facilities verified')=2;
 assert (select requested_venue='LT21' and venue_id is null from public.club_event_revisions where id=r);
 assert (select z.revision_number=3 and z.venue_id=venue and z.base_revision_id=r and z.requested_venue='LT21' from public.club_events e join public.club_event_revisions z on z.id=e.effective_revision_id where e.id=published);
 assert (select count(*) from public.club_event_reservations where event_id=published and state='active' and venue_id=venue)=1;
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Replay'',''Checked'',true)',r,v,venue),'PT409');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p2:=public.create_leader_event_plan(club,'Booking conflict','Body','public','on_campus','open',0);
 v:=venue_request_review_test.save(p2,1); r2:=public.submit_club_event_arrangements(p2,v);
 select version into v from public.club_event_plans where id=p2;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Conflict'',''Checked'',true)',r2,v,venue),'PT409');
 assert (select count(*) from public.club_event_revisions where plan_id=p2)=1;
 assert not exists(select 1 from public.club_event_reviews where revision_id=r2);
 result:=public.review_club_event_venue_request(r2,v,null,'rejected','Unavailable');
 assert result is not null and exists(select 1 from public.club_event_reviews where id=result and revision_id=r2 and decision='rejected');
 assert not exists(select 1 from public.club_events where plan_id=p2); -- review UUID is NOT a publication result
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_event_plans where id=p2;
 v:=venue_request_review_test.save(p2,v,'{"request":"LT12"}');
 r3:=public.submit_club_event_arrangements(p2,v);
 select version into v from public.club_event_plans where id=p2;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 result:=public.review_club_event_venue_request(r3,v,null,'changes_requested','Try a later time',null,false,venue,now()+interval '31 days',now()+interval '31 days 2 hours');
 assert exists(select 1 from public.club_event_reviews where id=result and revision_id=r3 and decision='changes_requested' and alternative_venue_id=venue);
 assert (select requested_venue='LT12' from public.club_event_revisions where id=r3);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p3:=public.create_leader_event_plan(club,'Legacy switch','Body','public','on_campus','open',0);
 v:=venue_request_review_test.save(p3,1);
 v:=public.save_club_event_arrangements(p3,v,'Off-campus','Body','public','off_campus',now()+interval '35 days',now()+interval '35 days 2 hours',null,'External hall',5,10,'open',0);
 assert (select requested_venue is null and venue_id is null and external_location='External hall' from public.club_event_arrangement_drafts where plan_id=p3);
 result:=public.publish_off_campus_club_event(p3,v);
 assert exists(select 1 from public.club_events where id=result);
 p4:=public.create_leader_event_plan(club,'Registered compatibility','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(p4,1,'Registered','Body','public','on_campus',now()+interval '36 days',now()+interval '36 days 2 hours',venue,null,5,10,'open',0);
 r4:=public.submit_club_event_arrangements(p4,v); select version into v from public.club_event_plans where id=p4;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Forged substitution'',''Checked'',true)',r4,v,small),'22023');
 result:=public.review_club_event_arrangements(r4,v,'approved','Existing path','External check',true);
 assert (select count(*) from public.club_event_revisions where plan_id=p4)=1;
 assert (select count(*) from public.club_event_reviews where revision_id=r4)=1;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 -- Published rescheduling cannot use a typed/unregistered venue: the original
 -- validator remains strict, and the initial-plan RPC rejects published plans.
 select version into v from public.club_events where id=result;
 perform venue_request_review_test.expect_error(format('select public.revise_published_club_event(%L,%s,''Registered'',''Body'',''public'',''on_campus'',now()+interval ''37 days'',now()+interval ''37 days 2 hours'',null,null,5,10,''open'',0,''Unresolved forbidden'')',result,v),'22023');
 perform venue_request_review_test.expect_error(format('select venue_request_review_test.save(%L,5)',p4),'PT409');
 p5:=public.create_leader_event_plan(club,'Leadership stale','Body','public','on_campus','open',0);
 v:=venue_request_review_test.save(p5,1);r5:=public.submit_club_event_arrangements(p5,v);select version into v from public.club_event_plans where id=p5;
 update public.clubs set leadership_revision=gen_random_uuid() where id=club;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Stale leader'',''Checked'',true)',r5,v,venue),'PT409');
 update public.clubs set status='suspended' where id=club;
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Suspended'',''Checked'',true)',r5,v,venue),'PT422');
 update public.clubs set status='active' where id=club;
 update public.clubs set leader_id=null where id=club;
 perform venue_request_review_test.expect_error(format('select public.review_club_event_venue_request(%L,%s,%L,''approved'',''Vacant'',''Checked'',true)',r5,v,venue),'42501');
 assert not exists(select 1 from public.club_event_reviews where revision_id=r5);
 for f in select oid,proowner,prosecdef,proconfig from pg_proc where pronamespace='public'::regnamespace and proname=any(array['save_club_event_arrangements_request','review_club_event_venue_request','get_club_event_venue_request_features']) loop
  assert f.prosecdef and pg_get_userbyid(f.proowner)=current_user;
  assert array_to_string(f.proconfig,',')='search_path=""';
  assert has_function_privilege('authenticated',f.oid,'EXECUTE');
  assert not has_function_privilege('anon',f.oid,'EXECUTE');
  assert not has_function_privilege('service_role',f.oid,'EXECUTE');
 end loop;
 assert not has_function_privilege('authenticated','campuslink_private.validate_requested_event_arrangements(text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text)','EXECUTE');
 assert not has_table_privilege('authenticated','public.club_event_revisions','INSERT');
 assert not has_table_privilege('authenticated','public.club_event_arrangement_drafts','UPDATE');
end $$;
rollback;
