-- Disposable local fixtures only. Never run against a live project.
begin;
create schema event_arrangements_test;
grant usage on schema event_arrangements_test to authenticated;
create function event_arrangements_test.expect_error(command text, expected text)
returns void language plpgsql security invoker as $$
begin
  begin execute command;
  exception when others then if sqlstate=expected then return; end if; raise;
  end;
  raise exception 'Expected SQLSTATE %, command succeeded: %',expected,command;
end;
$$;
create function event_arrangements_test.fail_publication()
returns trigger language plpgsql as $$
begin
  if current_setting('test.fail_event_publication',true)='true' then raise exception 'Local publication failure'; end if;
  return new;
end;
$$;
-- Fault occurs after review, event, booking, plan update and publication audit.
create trigger local_event_publication_failure before insert on public.club_event_status_history
  for each row execute function event_arrangements_test.fail_publication();

do $$
declare
  leader uuid := gen_random_uuid(); other_leader uuid := gen_random_uuid(); officer uuid := gen_random_uuid();
  admin uuid := gen_random_uuid(); guest uuid := gen_random_uuid(); nominee uuid := gen_random_uuid();
  user_id uuid; application uuid; club uuid; other_club uuid; appointment uuid;
  venue uuid; alternate uuid; unknown_venue uuid; disabled uuid;
  plan uuid; off_plan uuid; conflict_plan uuid; stale_plan uuid; unknown_plan uuid;
  revision1 uuid; revision2 uuid; revision3 uuid; stale_revision uuid; current_revision uuid;
  event1 uuid; event2 uuid; event3 uuid; ignored uuid; nomination uuid; leadership_revision uuid;
  v bigint; venue_v bigint; t timestamptz := date_trunc('hour',clock_timestamp())+interval '30 days';
  item record; lifecycle_status text;
begin
  foreach user_id in array array[leader,other_leader,officer,admin,guest,nominee] loop
    insert into auth.users(id,email,email_confirmed_at) values(user_id,user_id::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name) values(user_id,'Local name '||user_id::text);
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Arrangements club','Local arrangements test fixture','approved',admin,clock_timestamp()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,leader,'Arrangements club','Local arrangements test fixture') returning id into club;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(other_leader,'Conflict club','Cross club booking test fixture','approved',admin,clock_timestamp()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,other_leader,'Conflict club','Cross club booking test fixture') returning id into other_club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,officer,clock_timestamp()-interval '1 day');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  appointment := public.appoint_club_officer(club,officer,'Event officer',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform public.respond_to_club_officer_appointment(appointment,'accept');
  plan := public.submit_club_event_proposal(club,'Officer concept','Original concept','club','on_campus','invitation_only',0);
  perform event_arrangements_test.expect_error(format('select public.create_leader_event_plan(%L,''Denied'',''Body'',''public'',''off_campus'',''open'',0)',club),'42501');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venues()'),'42501');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert public.review_club_event_proposal(plan,1,'accept','Concept accepted')=2;
  perform event_arrangements_test.expect_error(format('select public.save_club_event_venue(null,null,''Denied'',50,true,null,''Denied'')'),'42501');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  venue := public.save_club_event_venue(null,null,'Main Hall',50,true,'Managed manually','Initial venue record');
  alternate := public.save_club_event_venue(null,null,'Small Room',10,true,null,'Initial venue record');
  unknown_venue := public.save_club_event_venue(null,null,'Unknown capacity venue',null,true,null,'Capacity not supplied');
  disabled := public.save_club_event_venue(null,null,'Disabled venue',100,false,null,'Not available for booking');
  assert (select count(*)=4 from public.get_club_event_venues(true,50,0));
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert (select count(*)=3 from public.get_club_event_venues(false,50,0));
  assert not exists(select 1 from public.get_club_event_venues(false,50,0) where availability_reference is not null);
  perform event_arrangements_test.expect_error('select * from public.get_club_event_venues(true)','42501');
  v := public.save_club_event_arrangements(plan,2,'Final title','Leader arrangements','club','on_campus',t,t+interval '1 hour',venue,null,20,30,'invitation_only',0);
  assert v=3;
  perform event_arrangements_test.expect_error(format('select public.save_club_event_arrangements(%L,2,''Stale'',''Body'',''club'',''on_campus'',%L,%L,%L,null,20,30,''open'',0)',plan,t,t+interval '1 hour',venue),'PT409');
  perform event_arrangements_test.expect_error(format('select public.publish_off_campus_club_event(%L,3)',plan),'PT422');
  revision1 := public.submit_club_event_arrangements(plan,3); v := 4;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform event_arrangements_test.expect_error(format('select public.get_club_event_arrangements(%L)',plan),'42501');
  perform event_arrangements_test.expect_error(format('select public.get_club_event_submission(%L)',revision1),'42501');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_submissions(%L)',plan),'42501');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,4,''approved'',''Not admin'',''Manual'',true)',revision1),'42501');
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform event_arrangements_test.expect_error('select * from public.get_club_event_review_queue()','42501');
  perform event_arrangements_test.expect_error(format('select public.get_club_event_submission(%L)',revision1),'42501');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=1 from public.get_club_event_review_queue());
  assert exists(select 1 from public.get_club_event_review_queue() q where q->>'revision_id'=revision1::text
    and (q->>'expected_attendance')::integer=20 and (q->>'capacity')::integer=30
    and q->>'venue_id'=venue::text and q->>'venue_name'='Main Hall' and (q->>'venue_capacity')::integer=50
    and (q->>'starts_at')::timestamptz=t and (q->>'ends_at')::timestamptz=t+interval '1 hour'
    and q->>'club_id'=club::text and q->>'club_name'='Arrangements club' and q->>'title'='Final title');
  perform event_arrangements_test.expect_error('select * from public.get_club_event_review_queue(51,0)','22023');
  assert not (public.get_club_event_submission(revision1)->'revision' ? 'submitted_by');
  perform event_arrangements_test.expect_error(format('select public.get_club_event_arrangements(%L)',plan),'42501');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,4,''approved'',''Approve'')',revision1),'22023');
  ignored := public.save_club_event_venue(venue,1,'Main Hall',20,true,null,'Capacity correction before approval');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,4,''approved'',''Approve'',''External check'',true)',revision1),'PT422');
  ignored := public.save_club_event_venue(venue,2,'Main Hall',50,false,null,'Temporarily unavailable');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,4,''approved'',''Approve'',''External check'',true)',revision1),'PT422');
  ignored := public.save_club_event_venue(venue,3,'Main Hall',50,true,null,'Reenabled');
  perform event_arrangements_test.expect_error(format('select public.save_club_event_venue(%L,3,''Main Hall'',50,true,null,''Stale'')',venue),'PT409');
  ignored := public.review_club_event_arrangements(revision1,4,'changes_requested','Please revise the schedule',null,false,alternate,t+interval '2 hours',t+interval '3 hours');
  assert public.get_club_event_submission(revision1)->'review'->>'decision'='changes_requested';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  v := public.save_club_event_arrangements(plan,5,'Final title','Updated arrangements','club','on_campus',t+interval '1 hour',t+interval '2 hours',venue,null,20,30,'invitation_only',0);
  revision2 := public.submit_club_event_arrangements(plan,v); v := v+1;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,4,''approved'',''Old'',''External'',true)',revision1),'PT409');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,6,''approved'',''Stale'',''External'',true)',revision2),'PT409');
  ignored := public.review_club_event_arrangements(revision2,v,'rejected','Please submit a revised request');
  v := v+1;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  v := public.save_club_event_arrangements(plan,v,'Final title','Second revision','club','on_campus',t+interval '1 hour',t+interval '2 hours',venue,null,20,30,'invitation_only',0);
  revision3 := public.submit_club_event_arrangements(plan,v); v := v+1;
  reset role;
  perform event_arrangements_test.expect_error(format('update public.club_event_revisions set starts_at=starts_at+interval ''1 hour'' where id=%L',revision3),'23514');
  assert not exists(select 1 from public.club_events where plan_id=plan);
  assert not exists(select 1 from public.club_event_reservations where plan_id=plan);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  perform set_config('test.fail_event_publication','true',true);
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Approve'',''Manual external check'',true)',revision3,v),'P0001');
  perform set_config('test.fail_event_publication','false',true);
  reset role;
  assert not exists(select 1 from public.club_event_reviews where revision_id=revision3);
  assert not exists(select 1 from public.club_events where plan_id=plan);
  assert not exists(select 1 from public.club_event_reservations where plan_id=plan);
  assert (select version=v and status='arrangements' from public.club_event_plans where id=plan);
  set local role authenticated;
  event1 := public.review_club_event_arrangements(revision3,v,'approved','Approved after checks','Manual university availability check',true);
  assert (select count(*)=3 from public.get_club_event_submissions(plan,50,0));
  assert (select count(*)=1 from public.get_club_event_submissions(plan,1,1));
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Replay'',''Manual'',true)',revision3,v),'PT409');
  set constraints all immediate; set constraints all deferred;
  reset role;
  assert (select proposer_id=officer and origin='officer' from public.club_event_plans where id=plan);
  perform event_arrangements_test.expect_error(format('update public.club_event_plans set origin=''leader'' where id=%L',plan),'23514');
  assert (select effective_revision_id=revision3 and published_by=admin from public.club_events where id=event1);
  assert (select count(*)=1 from public.club_event_reservations where event_id=event1 and state='active');
  assert (select count(*)=3 from public.club_event_reviews where revision_id in (revision1,revision2,revision3));
  assert not exists(select 1 from public.club_event_reservations where revision_id in (revision1,revision2));
  set local role authenticated;
  perform event_arrangements_test.expect_error(format('select public.save_club_event_venue(%L,4,''Main Hall'',20,true,null,''Too small'')',venue),'PT422');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform event_arrangements_test.expect_error(format('select public.save_club_event_arrangements(%L,%L,''Edit published'',''Body'',''club'',''on_campus'',%L,%L,%L,null,20,30,''open'',0)',plan,v+1,t,t+interval '1 hour',venue),'PT409');
  off_plan := public.create_leader_event_plan(club,'External event','Leader initiated','public','off_campus','invitation_only',5);
  v := public.save_club_event_arrangements(off_plan,1,'External event','Final external event','public','off_campus',t,t+interval '1 hour',null,'External venue',10,20,'invitation_only',5);
  event2 := public.publish_off_campus_club_event(off_plan,v);
  perform event_arrangements_test.expect_error(format('select public.publish_off_campus_club_event(%L,%L)',off_plan,v),'PT409');
  reset role;
  assert (select proposer_id=leader and origin='leader' from public.club_event_plans where id=off_plan);
  assert not exists(select 1 from public.club_event_reservations where event_id=event2);
  assert not exists(select 1 from public.club_event_reviews w join public.club_event_revisions r on r.id=w.revision_id where r.plan_id=off_plan);
  select effective_revision_id into current_revision from public.club_events where id=event2;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  perform event_arrangements_test.expect_error(format('select public.get_club_event_submission(%L)',current_revision),'42501');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_submissions(%L)',off_plan),'42501');

  -- Conflicts across DIFFERENT clubs: booking constraint rolls back approval too.
  perform set_config('request.jwt.claim.sub',other_leader::text,true);
  conflict_plan := public.create_leader_event_plan(other_club,'Conflicting event','Body','public','on_campus','open',0);
  v := public.save_club_event_arrangements(conflict_plan,1,'Conflicting event','Body','public','on_campus',t+interval '90 minutes',t+interval '150 minutes',venue,null,10,20,'open',0);
  current_revision := public.submit_club_event_arrangements(conflict_plan,v); v := v+1;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Conflict'',''Manual'',true)',current_revision,v),'PT409');
  reset role;
  assert not exists(select 1 from public.club_event_reviews where revision_id=current_revision);
  assert not exists(select 1 from public.club_events where plan_id=conflict_plan);
  assert (select version=v from public.club_event_plans where id=conflict_plan);
  perform set_config('request.jwt.claim.sub',other_leader::text,true);
  set local role authenticated;
  v := public.save_club_event_arrangements(conflict_plan,v,'Adjacent event','Body','public','on_campus',t+interval '2 hours',t+interval '3 hours',venue,null,10,20,'open',0);
  current_revision := public.submit_club_event_arrangements(conflict_plan,v); v := v+1;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  event3 := public.review_club_event_arrangements(current_revision,v,'approved','Adjacent booking approved','Manual availability',true);
  set constraints all immediate; set constraints all deferred;
  -- Administrative cross-club booking reads are distinct from external availability.
  assert (select count(*)=2 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours'));
  assert exists(select 1 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours') b
    where b.event_id=event1 and b.club_id=club and b.club_name='Arrangements club'
      and b.event_title='Final title' and b.venue_name='Main Hall' and b.expected_attendance=20
      and b.participant_capacity=30 and b.venue_capacity=50 and b.reservation_state='active'
      and b.starts_at=t+interval '1 hour' and b.ends_at=t+interval '2 hours');
  assert exists(select 1 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours') b
    where b.event_id=event3 and b.club_id=other_club and b.event_title='Adjacent event');
  assert (select count(*)=1 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours',1,1));
  assert (select count(*)=0 from public.get_club_event_venue_bookings(venue,t,t+interval '1 hour'));
  assert (select count(*)=1 from public.get_club_event_venue_bookings(venue,t+interval '1 hour',t+interval '2 hours'));
  assert (select count(*)=1 from public.get_club_event_venue_bookings(venue,t+interval '2 hours',t+interval '3 hours'));
  assert (select count(*)=0 from public.get_club_event_venue_bookings(alternate,t,t+interval '4 hours'));
  assert not exists(select 1 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours') b
    where to_jsonb(b) ?| array['student_id','recipient_id','issuer_id','email','student_id_number','registrations','invitations','description']);
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L)',venue,t,t),'22023');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L)',venue,t+interval '1 hour',t),'22023');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,''infinity''::timestamptz)',venue,t),'22023');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L)',venue,t,t+interval '367 days'),'22023');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L,51,0)',venue,t,t+interval '4 hours'),'22023');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L,20,-1)',venue,t,t+interval '4 hours'),'22023');
  foreach user_id in array array[leader,other_leader,officer,guest] loop
    perform set_config('request.jwt.claim.sub',user_id::text,true);
    perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L)',venue,t,t+interval '4 hours'),'42501');
    perform event_arrangements_test.expect_error('select * from public.get_club_event_review_queue()','42501');
  end loop;

  -- Actual leadership nomination and acceptance invalidate the old endorsement.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  stale_plan := public.create_leader_event_plan(club,'Leadership change','Body','club','on_campus','open',0);
  v := public.save_club_event_arrangements(stale_plan,1,'Leadership change','Body','club','on_campus',t+interval '4 hours',t+interval '5 hours',venue,null,10,20,'open',0);
  stale_revision := public.submit_club_event_arrangements(stale_plan,v); v := v+1;
  reset role;
  select c.leadership_revision into leadership_revision from public.clubs c where id=club;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  nomination := public.nominate_club_leader(club,leadership_revision,nominee,'Authorized replacement','External university reference');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Vacant'',''Manual'',true)',stale_revision,v),'42501');
  assert exists(select 1 from public.get_club_event_review_queue() q where q->>'revision_id'=stale_revision::text and not (q->>'can_review')::boolean);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform event_arrangements_test.expect_error(format('select public.get_club_event_arrangements(%L)',stale_plan),'42501');
  perform event_arrangements_test.expect_error(format('select public.create_leader_event_plan(%L,''Vacant'',''Body'',''public'',''off_campus'',''open'',0)',club),'42501');
  perform event_arrangements_test.expect_error(format('select public.publish_off_campus_club_event(%L,%L)',stale_plan,v),'42501');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform public.respond_to_club_leadership_invitation(nomination,'accept');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Stale leader'',''Manual'',true)',stale_revision,v),'PT409');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  v := public.save_club_event_arrangements(stale_plan,v,'Leadership adopted','Body','club','on_campus',t+interval '4 hours',t+interval '5 hours',venue,null,10,20,'open',0);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert not exists(select 1 from public.get_club_event_review_queue() q where q->>'revision_id'=stale_revision::text);
  assert not (public.get_club_event_submission(stale_revision)->>'is_current_submission')::boolean;
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  current_revision := public.submit_club_event_arrangements(stale_plan,v); v := v+1;
  perform event_arrangements_test.expect_error(format('select public.publish_off_campus_club_event(%L,%L)',stale_plan,v),'PT422');
  reset role;
  foreach lifecycle_status in array array['suspended','archived'] loop
    update public.clubs set status=lifecycle_status where id=club;
    perform set_config('request.jwt.claim.sub',admin::text,true);
    set local role authenticated;
    perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Inactive'',''Manual'',true)',current_revision,v),'PT422');
    perform set_config('request.jwt.claim.sub',nominee::text,true);
    perform event_arrangements_test.expect_error(format('select public.create_leader_event_plan(%L,''Inactive'',''Body'',''public'',''off_campus'',''open'',0)',club),'PT422');
    perform event_arrangements_test.expect_error(format('select public.publish_off_campus_club_event(%L,%L)',stale_plan,v),'PT422');
    reset role;
  end loop;
  update public.clubs set status='active' where id=club;
  update auth.users set email_confirmed_at=null where id=nominee;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Unverified leader'',''Manual'',true)',current_revision,v),'42501');
  reset role;
  update auth.users set email_confirmed_at=clock_timestamp() where id=nominee;
  delete from campuslink_private.platform_administrators a where a.user_id=admin;
  set local role authenticated;
  perform event_arrangements_test.expect_error('select * from public.get_club_event_review_queue()','42501');
  perform event_arrangements_test.expect_error(format('select * from public.get_club_event_venue_bookings(%L,%L,%L)',venue,t,t+interval '4 hours'),'42501');
  perform event_arrangements_test.expect_error(format('select public.review_club_event_arrangements(%L,%L,''approved'',''Revoked'',''Manual'',true)',current_revision,v),'42501');
  reset role;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  set local role authenticated;
  ignored := public.review_club_event_arrangements(current_revision,v,'approved','New Leader endorsement accepted','Manual availability',true);
  set constraints all immediate; set constraints all deferred;
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  unknown_plan := public.create_leader_event_plan(club,'Unknown capacity','Body','public','on_campus','open',0);
  v := public.save_club_event_arrangements(unknown_plan,1,'Unknown capacity','Body','public','on_campus',t+interval '6 hours',t+interval '7 hours',unknown_venue,null,10,20,'open',0);
  current_revision := public.submit_club_event_arrangements(unknown_plan,v); v := v+1;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  ignored := public.review_club_event_arrangements(current_revision,v,'approved','External capacity/availability checked','Manual external capacity and availability confirmation',true);
  set constraints all immediate; set constraints all deferred;
  perform event_arrangements_test.expect_error('select * from public.club_event_arrangement_drafts','42501');
  perform event_arrangements_test.expect_error('select * from public.club_event_venue_audit','42501');
  reset role;
  -- Owner-only history fixture, not a new completion RPC. Historical bookings
  -- are opt-in and cannot be mistaken for active venue occupancy.
  update public.club_event_reservations set state='released',closed_at=clock_timestamp() where event_id=event3 and state='active';
  update public.club_events set status='completed' where id=event3;
  set constraints all immediate; set constraints all deferred;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  assert (select count(*)=1 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours'));
  assert (select count(*)=2 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours',50,0,true));
  assert exists(select 1 from public.get_club_event_venue_bookings(venue,t,t+interval '4 hours',50,0,true) b
    where b.event_id=event3 and b.reservation_state='released' and b.event_status='completed'
      and b.expected_attendance=10 and b.participant_capacity=20);
  reset role;
  perform event_arrangements_test.expect_error(format('delete from public.club_event_venue_audit where venue_id=%L',venue),'23514');
  assert (select count(*)>=4 from public.club_event_venue_audit where venue_id=venue);
  assert not exists(select 1 from public.club_event_invitations i join public.club_events e on e.id=i.event_id where e.club_id=club);
  assert not exists(select 1 from public.club_event_registrations i join public.club_events e on e.id=i.event_id where e.club_id=club);
  for item in select p.oid,p.proconfig,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('create_leader_event_plan','save_club_event_arrangements','submit_club_event_arrangements',
      'publish_off_campus_club_event','review_club_event_arrangements','save_club_event_venue','get_club_event_venues',
      'get_club_event_arrangements','get_club_event_submission','get_club_event_review_queue','get_club_event_submissions',
      'get_club_event_venue_bookings') loop
    assert item.prosecdef and 'search_path=""'=any(item.proconfig);
    assert has_function_privilege('authenticated',item.oid,'EXECUTE');
    assert not has_function_privilege('anon',item.oid,'EXECUTE');
    assert not has_function_privilege('service_role',item.oid,'EXECUTE');
  end loop;
  for item in select p.oid,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='campuslink_private' and p.proname in ('lock_initial_event_plan',
      'validate_initial_event_arrangements','snapshot_event_arrangements','publish_initial_club_event') loop
    assert 'search_path=""'=any(item.proconfig);
    assert not has_function_privilege('authenticated',item.oid,'EXECUTE');
    assert not has_function_privilege('anon',item.oid,'EXECUTE');
    assert not has_function_privilege('service_role',item.oid,'EXECUTE');
  end loop;
end;
$$;
set local role anon;
do $$ begin
  begin
    perform public.get_club_event_venue_bookings(gen_random_uuid(),now(),now()+interval '1 day');
    raise exception 'Anonymous booking RPC unexpectedly executable';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
