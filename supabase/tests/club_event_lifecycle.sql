-- Owner-run local fixtures only, rolled back. No production scheduler/delivery.
begin;
create schema lifecycle_test;
grant usage on schema lifecycle_test to authenticated;
create function lifecycle_test.expect_error(command text,expected text) returns void language plpgsql as $$
begin
  begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
  raise exception 'Expected %, succeeded: %',expected,command;
end $$;
create function lifecycle_test.new_offcampus(c uuid,title text,capacity integer default 10) returns uuid language plpgsql as $$
declare p uuid; v bigint;
begin
  p:=public.create_leader_event_plan(c,title,'Private Event body','public','off_campus','open',0);
  v:=public.save_club_event_arrangements(p,1,title,'Private Event body','public','off_campus',
    clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',null,'External location',1,capacity,'open',0);
  return public.publish_off_campus_club_event(p,v);
end $$;
create function lifecycle_test.fail_outbox() returns trigger language plpgsql as $$
begin
  if current_setting('test.fail_lifecycle_outbox',true)='true' then raise exception 'Local late lifecycle failure'; end if;
  return new;
end $$;
create trigger local_lifecycle_outbox_failure before insert on public.club_event_notification_outbox
  for each row execute function lifecycle_test.fail_outbox();

do $$
declare
  leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid();
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid();
  nominee uuid:=gen_random_uuid(); uid uuid; club uuid; app uuid; appointment uuid; venue uuid;
  off_event uuid; cancel_event uuid; deadline_event uuid; complete_event uuid; suspension_event uuid; venue_event uuid; blocker uuid;
  p uuid; rev uuid; old_revision uuid; request uuid; offer uuid; offer_b uuid; offer_c uuid; offer_d uuid;
  reg uuid; ended_reg uuid; v bigint; t timestamptz:=clock_timestamp()+interval '1 hour';
  result jsonb; data jsonb; i record; e public.club_events%rowtype; old_count bigint; ticket uuid; nomination uuid; leadership_revision uuid;
begin
  foreach uid in array array[leader,officer,admin,a,b,c,d,guest,nominee] loop
    insert into auth.users(id,email,email_confirmed_at) values(uid,uid::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name) values(uid,'Lifecycle name '||uid::text);
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Lifecycle club','Lifecycle regression fixture','approved',admin,clock_timestamp()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,leader,'Lifecycle club','Lifecycle regression fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,officer,clock_timestamp()-interval '1 day');
  perform set_config('request.jwt.claim.sub',leader::text,true); set local role authenticated;
  appointment:=public.appoint_club_officer(club,officer,'Basic officer',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true); perform public.respond_to_club_officer_appointment(appointment,'accept');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  off_event:=lifecycle_test.new_offcampus(club,'Off campus revision');
  cancel_event:=lifecycle_test.new_offcampus(club,'Frozen cancellation');
  deadline_event:=lifecycle_test.new_offcampus(club,'Automatic deadline');
  complete_event:=lifecycle_test.new_offcampus(club,'Automatic completion');
  suspension_event:=lifecycle_test.new_offcampus(club,'Suspension boundary');

  -- Role isolation and stale versions.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform lifecycle_test.expect_error(format('select public.cancel_published_club_event(%L,1,''Denied'')',off_event),'42501');
  perform lifecycle_test.expect_error(format('select public.freeze_club_event(%L,1,''Denied'')',off_event),'42501');
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform lifecycle_test.expect_error(format('select public.get_club_event_lifecycle(%L)',off_event),'42501');
  perform lifecycle_test.expect_error(format('select public.get_club_event_revision_requests(%L)',off_event),'42501');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  result:=public.revise_published_club_event(off_event,1,'Off campus revised','Revised body','public','off_campus',
    t+interval '1 hour',t+interval '2 hours',null,'New external location',1,10,'open',0,'Leader revision');
  assert result->>'status'='applied';
  perform lifecycle_test.expect_error(format('select public.cancel_published_club_event(%L,1,''Stale'')',off_event),'PT409');
  perform set_config('request.jwt.claim.sub',a::text,true);
  reg:=(public.register_for_club_event(off_event)->>'registration_id')::uuid;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  offer:=public.issue_club_event_invitation(off_event,b);

  -- Freeze: explicit ticket, preserved offer acceptance and voluntary withdrawal.
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.freeze_club_event(off_event,2,'Private safety reason','Event paused for review.')->>'status'='frozen';
  data:=public.get_club_event_lifecycle(off_event); v:=(data->>'version')::bigint;
  assert v=3;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform lifecycle_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',off_event,c),'PT422');
  perform lifecycle_test.expect_error(format('select public.cancel_club_event_invitation(%L,''Frozen'')',offer),'PT422');
  perform lifecycle_test.expect_error(format('select public.remove_club_event_participant(%L,''Frozen'')',reg),'PT422');
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert public.respond_to_club_event_invitation(offer,'accept')->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  result:=public.revise_published_club_event(off_event,v,'Frozen reschedule','Revised body','public','off_campus',
    t+interval '3 hours',t+interval '4 hours',null,'New external location',1,10,'open',0,'Proposed frozen date');
  request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.get_club_event_lifecycle(off_event)->>'freeze_deadline'=data->>'freeze_deadline';
  perform lifecycle_test.expect_error(format('select public.review_club_event_revision(%L,%L,''approved'',''Not separately authorized'')',request,v),'PT422');
  result:=public.review_club_event_revision(request,v,'approved','Explicit frozen reschedule',null,false,true);
  assert result->>'status'='applied'; v:=(result->>'version')::bigint;
  data:=public.get_club_event_lifecycle(off_event);
  assert (data->>'freeze_deadline')::timestamptz=t+interval '3 hours';
  reset role;
  assert exists(select 1 from public.club_event_reviews h join public.club_event_change_requests q on q.revision_id=h.revision_id
    where q.id=request and h.decision='approved' and h.availability_checked_at is null and h.availability_reference is null);
  set local role authenticated;
  perform lifecycle_test.expect_error(format('select public.review_club_event_revision(%L,%L,''approved'',''Replay'',null,false,true)',request,v-1),'PT409');
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert (public.get_club_event_participation_details(off_event)->>'starts_at')::timestamptz=t+interval '3 hours';
  assert public.cancel_club_event_registration(reg)->>'status'='cancelled';
  assert exists(select 1 from public.get_my_club_event_notifications(50,0) n where n->>'status'='arrangements_changed');
  assert not exists(select 1 from public.get_my_club_event_notifications(50,0) n where n::text like '%Private safety reason%');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform lifecycle_test.expect_error(format('select public.unfreeze_club_event(%L,%L,''Leader cannot unfreeze'')',off_event,v),'42501');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.unfreeze_club_event(off_event,v,'Review complete')->>'status'='active';
  v:=v+1;
  assert public.freeze_club_event(off_event,v,'Another freeze')->>'status'='frozen';
  v:=v+1;
  reset role;
  select min(id::text)::uuid into ticket from public.club_event_lifecycle_authorizations where event_id=off_event and operation='freeze';
  perform lifecycle_test.expect_error(format('update public.club_events set frozen_at=null,freeze_cancellation_at=null,lifecycle_authorization_id=%L,version=version+1 where id=%L',ticket,off_event),'42501');
  set local role authenticated;
  assert public.unfreeze_club_event(off_event,v,'Second review complete')->>'status'='active';

  -- Frozen Leader cancellation: confirmed/pending are distinct; ended/declined excluded.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  offer:=public.issue_club_event_invitation(cancel_event,a);
  offer_b:=public.issue_club_event_invitation(cancel_event,b);
  offer_c:=public.issue_club_event_invitation(cancel_event,c);
  offer_d:=public.issue_club_event_invitation(cancel_event,d);
  perform set_config('request.jwt.claim.sub',a::text,true);
  reg:=(public.respond_to_club_event_invitation(offer,'accept')->>'registration_id')::uuid;
  perform set_config('request.jwt.claim.sub',c::text,true); perform public.respond_to_club_event_invitation(offer_c,'decline');
  perform set_config('request.jwt.claim.sub',d::text,true);
  ended_reg:=(public.respond_to_club_event_invitation(offer_d,'accept')->>'registration_id')::uuid;
  perform public.cancel_club_event_registration(ended_reg);
  perform set_config('request.jwt.claim.sub',admin::text,true); perform public.freeze_club_event(cancel_event,1,'Cancellation review');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.cancel_published_club_event(cancel_event,2,'Private cancellation reason','Event cancelled; discuss external refunds.');
  assert (select count(*)=2 from public.get_club_event_cancellation_snapshot(cancel_event));
  assert exists(select 1 from public.get_club_event_cancellation_snapshot(cancel_event) h where h->>'category'='pending_invitee'
    and h->>'issuer_name'='Lifecycle name '||officer::text);
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert exists(select 1 from public.get_my_club_events(50,0) r where r->>'registration_id'=reg::text and r->>'registration_status'='confirmed');
  perform lifecycle_test.expect_error(format('select public.get_club_event_cancellation_snapshot(%L)',cancel_event),'42501');
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert public.respond_to_club_event_invitation(offer_b,'accept')->>'status'='invalidated';
  assert exists(select 1 from public.get_my_club_event_notifications(50,0) n where n->>'status'='cancelled');

  -- Exact on-campus approval/booking replacement; failed activation rolls back all.
  perform set_config('request.jwt.claim.sub',admin::text,true);
  venue:=public.save_club_event_venue(null,null,'Lifecycle Hall',100,true,null,'Initial venue');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  p:=public.create_leader_event_plan(club,'University Event','Body','public','on_campus','open',0);
  v:=public.save_club_event_arrangements(p,1,'University Event','Body','public','on_campus',t,t+interval '1 hour',venue,null,1,10,'open',0);
  rev:=public.submit_club_event_arrangements(p,v); v:=v+1;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  venue_event:=public.review_club_event_arrangements(rev,v,'approved','Approved','Manual university check',true);
  perform set_config('request.jwt.claim.sub',a::text,true); reg:=(public.register_for_club_event(venue_event)->>'registration_id')::uuid;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  result:=public.revise_published_club_event(venue_event,1,'University revised','Body','public','on_campus',
    t+interval '2 hours',t+interval '3 hours',venue,null,1,10,'open',0,'New university schedule');
  request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  reset role;
  select effective_revision_id into old_revision from public.club_events where id=venue_event;
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and revision_id=old_revision and state='active');
  perform set_config('request.jwt.claim.sub',admin::text,true); set local role authenticated;
  perform set_config('test.fail_lifecycle_outbox','true',true);
  perform lifecycle_test.expect_error(format('select public.review_club_event_revision(%L,%L,''approved'',''Approve new dates'',''Manual check'',true)',request,v),'P0001');
  perform set_config('test.fail_lifecycle_outbox','false',true);
  reset role;
  assert (select effective_revision_id=old_revision and version=v from public.club_events where id=venue_event);
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and state='active');
  assert not exists(select 1 from public.club_event_lifecycle_authorizations where event_id=venue_event);
  select q.revision_id into rev from public.club_event_change_requests q where q.id=request;
  perform lifecycle_test.expect_error(format('insert into public.club_event_reviews(revision_id,decision,reviewer_id,reason) values(%L,''approved'',%L,''Missing manual verification'')',rev,admin),'23514');
  set local role authenticated;
  result:=public.review_club_event_revision(request,v,'approved','Approved new dates','Manual availability',true);
  set constraints all immediate; set constraints all deferred;
  reset role;
  assert (select status='confirmed' from public.club_event_registrations where id=reg);
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and state='superseded');
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and state='active');
  perform set_config('request.jwt.claim.sub',a::text,true); set local role authenticated;
  assert (public.get_club_event_participation_details(venue_event)->>'starts_at')::timestamptz=t+interval '2 hours';

  -- A second approved Event blocks a conflicting revision, preserving old booking.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  p:=public.create_leader_event_plan(club,'Booking blocker','Body','public','on_campus','open',0);
  v:=public.save_club_event_arrangements(p,1,'Booking blocker','Body','public','on_campus',t+interval '4 hours',t+interval '5 hours',venue,null,1,10,'open',0);
  rev:=public.submit_club_event_arrangements(p,v);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  blocker:=public.review_club_event_arrangements(rev,v+1,'approved','Blocker approved','Manual check',true);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  v:=(public.get_club_event_lifecycle(venue_event)->>'version')::bigint;
  result:=public.revise_published_club_event(venue_event,v,'Conflict revision','Body','public','on_campus',t+interval '4 hours',t+interval '5 hours',venue,null,1,10,'open',0,'Conflicting proposal');
  request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform lifecycle_test.expect_error(format('select public.review_club_event_revision(%L,%L,''approved'',''Conflict'',''Manual'',true)',request,v),'PT409');
  reset role;
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and state='active' and starts_at=t+interval '2 hours');
  set local role authenticated;
  result:=public.review_club_event_revision(request,v,'rejected','Venue conflict');
  assert result->>'status'='rejected';

  -- On-campus -> off-campus decisions must have immutable review history.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  v:=(public.get_club_event_lifecycle(venue_event)->>'version')::bigint;
  result:=public.revise_published_club_event(venue_event,v,'Off-campus proposal','Body','public','off_campus',
    t+interval '6 hours',t+interval '7 hours',null,'External destination',1,10,'open',0,'Propose external location');
  request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.review_club_event_revision(request,v,'rejected','External proposal rejected')->>'status'='rejected';
  assert exists(select 1 from public.get_club_event_revision_requests(venue_event,50,0) h
    where h->>'request_id'=request::text and h->'review'->>'decision'='rejected');
  reset role;
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and state='active');
  assert exists(select 1 from public.club_event_reviews h join public.club_event_change_requests q on q.revision_id=h.revision_id
    where q.id=request and h.decision='rejected' and h.reviewer_id=admin and h.reason='External proposal rejected');
  set local role authenticated;
  v:=(public.get_club_event_lifecycle(venue_event)->>'version')::bigint;
  perform public.freeze_club_event(venue_event,v,'Frozen relocation review');
  data:=public.get_club_event_lifecycle(venue_event); v:=(data->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  result:=public.revise_published_club_event(venue_event,v,'Approved external destination','Body','public','off_campus',
    t+interval '6 hours',t+interval '7 hours',null,'External destination',1,10,'open',0,'Frozen relocation proposal');
  request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.get_club_event_lifecycle(venue_event)->>'freeze_deadline'=data->>'freeze_deadline';
  perform lifecycle_test.expect_error(format('select public.review_club_event_revision(%L,%L,''approved'',''No deadline authorization'')',request,v),'PT422');
  perform set_config('test.fail_lifecycle_outbox','true',true);
  perform lifecycle_test.expect_error(format('select public.review_club_event_revision(%L,%L,''approved'',''Relocation'',null,false,true)',request,v),'P0001');
  perform set_config('test.fail_lifecycle_outbox','false',true);
  reset role;
  assert not exists(select 1 from public.club_event_reviews h join public.club_event_change_requests q on q.revision_id=h.revision_id where q.id=request);
  assert (select count(*)=1 from public.club_event_reservations where event_id=venue_event and state='active');
  assert (select freeze_cancellation_at=(data->>'freeze_deadline')::timestamptz and version=v from public.club_events where id=venue_event);
  set local role authenticated;
  -- No availability reference/confirmation for the off-campus destination.
  result:=public.review_club_event_revision(request,v,'approved','External relocation authorized',null,false,true);
  v:=(result->>'version')::bigint;
  assert exists(select 1 from public.get_club_event_revision_requests(venue_event,50,0) h
    where h->>'request_id'=request::text and h->'review'->>'decision'='approved' and (h->>'applied')::boolean);
  reset role;
  select q.revision_id into rev from public.club_event_change_requests q where q.id=request;
  assert (select count(*)=1 from public.club_event_reviews where revision_id=rev and decision='approved'
    and reviewer_id=admin and availability_checked_at is null and availability_reference is null);
  perform lifecycle_test.expect_error(format('update public.club_event_reviews set reason=''Rewrite'' where revision_id=%L',rev),'23514');
  assert not exists(select 1 from public.club_event_reservations where event_id=venue_event and state='active');
  assert (select count(*)=2 from public.club_event_reservations where event_id=venue_event and state='superseded');
  assert (select status='confirmed' from public.club_event_registrations where id=reg);
  assert (select frozen_at=(data->>'frozen_at')::timestamptz and freeze_cancellation_at=t+interval '6 hours' from public.club_events where id=venue_event);
  set local role authenticated; perform set_config('request.jwt.claim.sub',leader::text,true);
  result:=public.revise_published_club_event(venue_event,v,'Text-only frozen edit','Body updated','public','off_campus',
    t+interval '6 hours',t+interval '7 hours',null,'External destination',1,10,'open',0,'Text only');
  assert result->>'status'='applied';
  reset role;
  assert (select frozen_at=(data->>'frozen_at')::timestamptz and freeze_cancellation_at=t+interval '6 hours' from public.club_events where id=venue_event);
  set constraints all immediate; set constraints all deferred;
  set local role authenticated; perform set_config('request.jwt.claim.sub',admin::text,true);

  -- Off-campus -> on-campus is NEVER a direct Leader activation.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  result:=public.revise_published_club_event(complete_event,1,'Move onto campus','Body','public','on_campus',
    t+interval '10 hours',t+interval '11 hours',venue,null,1,10,'open',0,'University approval required');
  request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  assert result->>'status'='awaiting_administrator';
  reset role;
  assert (select r.campus_kind='off_campus' from public.club_events x join public.club_event_revisions r on r.id=x.effective_revision_id where x.id=complete_event);
  assert not exists(select 1 from public.club_event_reservations where event_id=complete_event);
  set local role authenticated; perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.review_club_event_revision(request,v,'approved','Move approved','External venue checked',true)->>'status'='applied';
  reset role;
  assert (select count(*)=1 from public.club_event_reservations where event_id=complete_event and state='active');
  set local role authenticated;

  -- Database-time predicates deny due freezes even BEFORE materialization.
  perform public.freeze_club_event(deadline_event,1,'Deadline fixture');
  reset role;
  select * into e from public.club_events where id=deadline_event;
  assert campuslink_private.event_participation_state(e.id,e.freeze_cancellation_at+interval '1 microsecond')='cancelled';
  perform 1 from public.clubs where id=club for update;
  perform 1 from public.club_events where id=e.id for update;
  perform campuslink_private.maintain_event_locked(e.id,e.freeze_cancellation_at+interval '1 microsecond');
  assert (select status='cancelled' from public.club_events where id=e.id);
  select count(*) into old_count from public.club_event_audit where event_id=e.id;
  perform campuslink_private.maintain_event_locked(e.id,e.freeze_cancellation_at+interval '1 day');
  assert (select count(*)=old_count from public.club_event_audit where event_id=e.id);
  perform lifecycle_test.expect_error(format('update public.club_events set status=''published'',frozen_at=null,freeze_cancellation_at=null,version=version+1 where id=%L',e.id),'23514');
  perform set_config('request.jwt.claim.sub',admin::text,true); set local role authenticated;
  perform lifecycle_test.expect_error(format('select public.unfreeze_club_event(%L,2,''Too late'')',deadline_event),'PT409');

  -- Completion is idempotent and releases the effective approved booking.
  reset role;
  select e1.* into e from public.club_events e1 where e1.id=blocker;
  select ends_at into t from public.club_event_revisions where id=e.effective_revision_id;
  perform 1 from public.clubs where id=club for update; perform 1 from public.club_events where id=e.id for update;
  perform campuslink_private.maintain_event_locked(e.id,t+interval '1 microsecond');
  assert (select status='completed' from public.club_events where id=blocker);
  assert (select count(*)=1 from public.club_event_reservations where event_id=blocker and state='released');
  perform lifecycle_test.expect_error(format('update public.club_events set status=''published'',version=version+1 where id=%L',blocker),'23514');
  perform campuslink_private.maintain_event_locked(e.id,t+interval '1 day');
  set constraints all immediate; set constraints all deferred;

  -- Real club suspension/reactivation preserves offers before start; at start
  -- it enforces cancellation, not an event conducted during suspension.
  perform set_config('request.jwt.claim.sub',officer::text,true); set local role authenticated;
  offer:=public.issue_club_event_invitation(suspension_event,a);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.change_club_status(club,'active','suspended','Club paused','Club paused');
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert public.respond_to_club_event_invitation(offer,'accept')->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.change_club_status(club,'suspended','active','Club restored',null);
  assert public.get_club_event_lifecycle(suspension_event)->>'inactive_club_deadline' is null;
  perform public.change_club_status(club,'active','suspended','Club paused again','Club paused');
  reset role;
  select * into e from public.club_events where id=suspension_event;
  assert campuslink_private.event_participation_state(e.id,e.inactive_club_deadline+interval '1 microsecond')='cancelled';
  perform 1 from public.clubs where id=club for update; perform 1 from public.club_events where id=e.id for update;
  perform campuslink_private.maintain_event_locked(e.id,e.inactive_club_deadline+interval '1 microsecond');
  perform set_config('request.jwt.claim.sub',admin::text,true); set local role authenticated;
  perform public.change_club_status(club,'suspended','active','Restore does not revive cancelled Events',null);
  assert public.get_club_event_lifecycle(suspension_event)->>'status'='cancelled';
  perform lifecycle_test.expect_error(format('select public.freeze_club_event(%L,1,''No revival'')',suspension_event),'PT409');
  perform public.reconcile_club_event_lifecycles(50);
  -- Real leadership nomination: Officers gain no editing/cancellation rights
  -- during vacancy, former Leaders lose them, and incoming Leader uses version.
  reset role;
  select c1.leadership_revision into leadership_revision from public.clubs c1 where c1.id=club;
  set local role authenticated;
  nomination:=public.nominate_club_leader(club,leadership_revision,nominee,'Authorized succession','External authorization');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform lifecycle_test.expect_error(format('select public.cancel_published_club_event(%L,1,''Former Leader'')',complete_event),'42501');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform lifecycle_test.expect_error(format('select public.cancel_published_club_event(%L,1,''Vacancy'')',complete_event),'42501');
  perform lifecycle_test.expect_error(format('select public.revise_published_club_event(%L,1,''Denied'',''Body'',''public'',''off_campus'',clock_timestamp()+interval ''1 day'',clock_timestamp()+interval ''2 days'',null,''Outside'',1,10,''open'',0,''Officer edit'')',complete_event),'42501');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform public.respond_to_club_leadership_invitation(nomination,'accept');
  v:=(public.get_club_event_lifecycle(complete_event)->>'version')::bigint;
  assert public.cancel_published_club_event(complete_event,v,'Incoming Leader cancellation')->>'status'='cancelled';
  perform set_config('request.jwt.claim.sub',guest::text,true);
  assert (select count(*)=0 from public.get_my_club_event_notifications());
  perform lifecycle_test.expect_error('select public.reconcile_club_event_lifecycles()','42501');
  perform lifecycle_test.expect_error('select * from public.club_event_lifecycle_authorizations','42501');
  reset role;
  for i in select p1.oid,p1.proconfig,p1.prosecdef from pg_proc p1 join pg_namespace n on n.oid=p1.pronamespace
    where n.nspname='public' and p1.proname in ('freeze_club_event','unfreeze_club_event','cancel_published_club_event',
      'revise_published_club_event','review_club_event_revision','reconcile_club_event_lifecycles',
      'get_club_event_lifecycle','get_club_event_revision_requests','get_club_event_cancellation_snapshot',
      'get_club_event_status_history','get_my_club_event_notifications') loop
    assert i.prosecdef and 'search_path=""'=any(i.proconfig);
    assert has_function_privilege('authenticated',i.oid,'EXECUTE');
    assert not has_function_privilege('anon',i.oid,'EXECUTE');
    assert not has_function_privilege('service_role',i.oid,'EXECUTE');
  end loop;
end $$;

-- Integration regression: real local SQL generation -> account-bound outbox -> safe public read.
-- Disposable IDs only, rolled back with the surrounding suite.
do $$
declare
 l uuid:=gen_random_uuid(); ad uuid:=gen_random_uuid(); participant uuid:=gen_random_uuid(); invitee uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); u uuid;
 app uuid; club uuid; ev uuid; offer uuid; venue uuid; v bigint; result jsonb; req uuid; old_effective uuid;
 start_at timestamptz:=((date_trunc('day',clock_timestamp() at time zone 'Asia/Kuala_Lumpur')+interval '8 days 10 hours') at time zone 'Asia/Kuala_Lumpur');
 expected uuid[]; actual uuid[]; page_ids uuid[];
begin
 foreach u in array array[l,ad,participant,invitee,outsider] loop
  insert into auth.users(id,email,email_confirmed_at) values(u,u::text||'@sd.taylors.edu.my',clock_timestamp());
  insert into public.profiles(id,full_name) values(u,'Isolated notification fixture');
 end loop;
 insert into campuslink_private.platform_administrators(user_id) values(ad);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) values(l,'Notification fixture','Local only','approved',ad,clock_timestamp()) returning id into app;
 insert into public.clubs(application_id,leader_id,name,description) values(app,l,'Notification fixture','Local only') returning id into club;
 perform set_config('request.jwt.claim.sub',l::text,true);set local role authenticated;
 ev:=lifecycle_test.new_offcampus(club,'Isolated notification Event');
 offer:=public.issue_club_event_invitation(ev,invitee);
 perform set_config('request.jwt.claim.sub',participant::text,true);perform public.register_for_club_event(ev);
 perform set_config('request.jwt.claim.sub',ad::text,true);
 perform public.freeze_club_event(ev,1,'Local private reason','Freeze fixture notice');
 perform public.unfreeze_club_event(ev,2,'Local private reason','Resume fixture notice');
 perform set_config('request.jwt.claim.sub',l::text,true);
 result:=public.revise_published_club_event(ev,3,'Isolated notification Event','Local body','public','off_campus',start_at,start_at+interval '1 hour',null,'External location',1,10,'open',0,'Local time change');
 assert result->>'status'='applied';
 perform set_config('request.jwt.claim.sub',ad::text,true);
 venue:=public.save_club_event_venue(null,null,'Isolated notification venue',50,true,null,'Local fixture');
 perform set_config('request.jwt.claim.sub',l::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 old_effective:=(public.get_club_event_lifecycle(ev)->'arrangements'->>'id')::uuid;
 result:=public.revise_published_club_event(ev,v,'Isolated notification Event','Local body','public','on_campus',start_at,start_at+interval '1 hour',venue,null,1,10,'open',0,'Local venue request');req:=(result->>'request_id')::uuid;
 assert result->>'status'='awaiting_administrator';
 assert (public.get_club_event_lifecycle(ev)->'arrangements'->>'id')::uuid=old_effective;
 perform set_config('request.jwt.claim.sub',participant::text,true);
 assert (select count(*)=3 from public.get_my_club_event_notifications(50,0) n where n->>'event_id'=ev::text),'Pending arrangements must not create an effective-change notice';
 perform set_config('request.jwt.claim.sub',ad::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 perform public.review_club_event_revision(req,v,'rejected','Local rejected venue fixture');
 perform set_config('request.jwt.claim.sub',participant::text,true);
 assert (select count(*)=3 from public.get_my_club_event_notifications(50,0) n where n->>'event_id'=ev::text),'Rejected arrangements never become effective notices';
 perform set_config('request.jwt.claim.sub',l::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 result:=public.revise_published_club_event(ev,v,'Isolated notification Event','Local body','public','on_campus',start_at,start_at+interval '1 hour',venue,null,1,10,'open',0,'Local corrected venue request');req:=(result->>'request_id')::uuid;
 perform set_config('request.jwt.claim.sub',ad::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 perform public.review_club_event_revision(req,v,'approved','Local approval fixture','Isolated external verification fixture',true);
 -- Combined time and venue change: previously on-campus, now off-campus; approval still required.
 perform set_config('request.jwt.claim.sub',l::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 result:=public.revise_published_club_event(ev,v,'Isolated notification Event','Local body','public','off_campus',start_at+interval '1 day',start_at+interval '1 day 1 hour',null,'Replacement external location',1,10,'open',0,'Combined change fixture');req:=(result->>'request_id')::uuid;
 assert result->>'status'='awaiting_administrator';
 perform set_config('request.jwt.claim.sub',ad::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 perform public.review_club_event_revision(req,v,'approved','Combined change approval fixture',null,false);

 perform set_config('request.jwt.claim.sub',l::text,true);
 v:=(public.get_club_event_lifecycle(ev)->>'version')::bigint;
 perform public.cancel_published_club_event(ev,v,'Local cancellation','Cancellation fixture notice');
 reset role;
 select array_agg(id order by created_at desc,id desc) into expected from public.club_event_notification_outbox where event_id=ev and recipient_id=participant;
 assert cardinality(expected)=6;
 assert (select count(*)=6 from public.club_event_status_history where event_id=ev and status<>'active'),'Six effective changes, distinct from initial publication history';
 insert into public.club_event_notification_outbox(event_id,recipient_id,status_history_id)
  select event_id,recipient_id,status_history_id from public.club_event_notification_outbox where event_id=ev on conflict(status_history_id,recipient_id) do nothing;
 assert (select count(*)=12 from public.club_event_notification_outbox where event_id=ev),'Two affected recipients; no duplicate notifications';
 set local role authenticated;
 foreach u in array array[participant,invitee] loop
  perform set_config('request.jwt.claim.sub',u::text,true);
  assert (select count(*)=6 from public.get_my_club_event_notifications(50,0) n where n->>'event_id'=ev::text);
  assert (select count(*)=3 from public.get_my_club_event_notifications(50,0) n where n->>'status'='arrangements_changed');
  assert not exists(select 1 from public.get_my_club_event_notifications(50,0) n where n::text like '%Local private reason%');
 end loop;
 perform set_config('request.jwt.claim.sub',participant::text,true);
 select array_agg((n->>'notification_id')::uuid) into actual from public.get_my_club_event_notifications(50,0) n;
 assert actual=expected,'Stable newest-first account-bound read';
 select array_agg((n->>'notification_id')::uuid) into page_ids from public.get_my_club_event_notifications(2,2) n;
 assert page_ids=expected[3:4],'Backend pagination';
 assert (select count(*)=0 from public.get_my_club_event_notifications(2,10));
 foreach u in array array[l,ad,outsider] loop
  perform set_config('request.jwt.claim.sub',u::text,true);
  assert (select count(*)=0 from public.get_my_club_event_notifications(50,0)),'Organizer/admin/viewer is not an implicit recipient';
 end loop;
 perform lifecycle_test.expect_error('select * from public.club_event_notification_outbox','42501');
 reset role;
end $$;
rollback;
