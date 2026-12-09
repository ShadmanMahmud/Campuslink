-- Disposable local database ONLY. Everything in this fixture is rolled back.
begin;
create schema frontend_read_test;
grant usage on schema frontend_read_test to authenticated;
create function frontend_read_test.denied(command text,expected text default '42501') returns void language plpgsql as $$
begin
  begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
  raise exception 'Expected % but succeeded: %',expected,command;
end;
$$;
create function frontend_read_test.new_event(c uuid,title text,audience text default 'public',capacity integer default 10,
  mode text default 'open',fee numeric default 0,start_time timestamptz default statement_timestamp()+interval '2 days')
returns uuid language plpgsql as $$
declare p uuid; v bigint;
begin
  p:=public.create_leader_event_plan(c,title,'PRIVATE-BODY-MARKER',audience,'off_campus',mode,fee);
  v:=public.save_club_event_arrangements(p,1,title,'PRIVATE-BODY-MARKER',audience,'off_campus',start_time,
    start_time+interval '1 hour',null,'Outside campus',1,capacity,mode,fee);
  return public.publish_off_campus_club_event(p,v);
end;
$$;
-- Owner-only INSERT of valid historical snapshots represents clock progression
-- without sleeps, disabling guards, or editing an existing immutable revision.
create function frontend_read_test.historical_event(c uuid,actor uuid,title text,audience text,
  start_time timestamptz,end_time timestamptz,frozen boolean default false)
returns uuid language plpgsql as $$
declare p uuid; r uuid; e uuid; epoch uuid; base_time timestamptz:=statement_timestamp()-interval '10 days';
begin
  select leadership_revision into epoch from public.clubs where id=c;
  insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,registration_mode,
    status,origin,concept_decision,concept_decided_by,concept_decided_at,created_at,updated_at,closed_at)
  values(c,actor,title,'PRIVATE-HISTORY-MARKER',audience,'off_campus','open','published','leader','accepted',actor,
    base_time,base_time,base_time,base_time) returning id into p;
  insert into public.club_event_revisions(plan_id,revision_number,title,description,audience,campus_kind,
    external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,
    submitted_by,leader_id_snapshot,leadership_revision,submitted_at)
  values(p,1,title,'PRIVATE-HISTORY-MARKER',audience,'off_campus','Historic location',start_time,end_time,1,10,'open',0,
    actor,actor,epoch,base_time) returning id into r;
  insert into public.club_events(plan_id,club_id,effective_revision_id,published_by,published_at,frozen_at,freeze_cancellation_at)
  values(p,c,r,actor,base_time,case when frozen then start_time-interval '1 day' end,
    case when frozen then start_time end) returning id into e;
  return e;
end;
$$;
revoke all on function frontend_read_test.historical_event(uuid,uuid,text,text,timestamptz,timestamptz,boolean) from public,authenticated;
do $$
declare
  leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); recipient_officer uuid:=gen_random_uuid(); member uuid:=gen_random_uuid();
  expired uuid:=gen_random_uuid(); departed uuid:=gen_random_uuid(); dismissed uuid:=gen_random_uuid();
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid();
  unverified uuid:=gen_random_uuid(); wrong_domain uuid:=gen_random_uuid(); nominee uuid:=gen_random_uuid(); uid uuid;
  club uuid; other_club uuid; application uuid; appointment uuid; second_appointment uuid; dismissed_appointment uuid;
  pub uuid; priv uuid; officers_event uuid; paid uuid; full_event uuid; frozen_event uuid; cancelled_event uuid;
  started uuid; completed uuid; past_private uuid; due_freeze uuid; draft uuid;
  offer uuid; reserved uuid; frozen_offer uuid; expired_offer uuid; officer_offer uuid; reg uuid; member_reg uuid; due_reg uuid;
  venue uuid; request uuid; stale_request uuid; latest_request uuid; reject_request uuid; approve_request uuid; cancel_request uuid; frozen_request uuid;
  queued_event uuid; reject_event uuid; approve_event uuid; cancel_queue_event uuid;
  blocked_event uuid; blocked_request uuid; terms_event uuid; terms_request uuid;
  conflict_event uuid; conflict_request uuid; venue_event uuid; venue_request uuid; other_venue uuid; other_version bigint;
  at_time timestamptz:=statement_timestamp(); v bigint; result jsonb; caps jsonb; item record; row_count bigint; old_count bigint;
  old_event_hash text; old_invite_hash text; old_audit_count bigint; revision uuid; nomination uuid;
  old_deadline timestamptz; old_effective_revision uuid;
begin
  foreach uid in array array[leader,officer,recipient_officer,member,expired,departed,dismissed,a,b,c,admin,unverified,wrong_domain,nominee] loop
    insert into auth.users values(uid,uid::text||case when uid=wrong_domain then '@example.com' else '@sd.taylors.edu.my' end,
      case when uid<>unverified then at_time end);
    insert into public.profiles(id,full_name,student_id) values(uid,
      case when uid=a then 'Candidate Alpha' when uid in (b,c) then 'Candidate Duplicate'
        when uid=unverified then 'Candidate Unverified' else 'Display '||uid::text end,
      case when uid=a then ' STUD-001 ' when uid in (b,unverified) then 'STUD-DUPE' when uid=member then 'MEMBER-001' end);
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin),(unverified);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Frontend reads club','Local fixtures','approved',admin,at_time) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description) values(application,leader,'Frontend reads club','Local fixtures') returning id into club;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Other reads club','Other club','approved',admin,at_time) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description) values(application,leader,'Other reads club','Other club') returning id into other_club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values
    (club,officer,at_time-interval '3 days'),(club,recipient_officer,at_time-interval '3 days'),
    (club,member,at_time-interval '3 days'),(club,dismissed,at_time-interval '3 days');
  insert into public.club_membership_terms(club_id,student_id,started_at,expires_at) values(club,expired,at_time-interval '3 days',at_time-interval '1 day');
  insert into public.club_membership_terms(club_id,student_id,started_at,ended_at,end_reason)
    values(club,departed,at_time-interval '3 days',at_time-interval '1 day','left');
  perform set_config('request.jwt.claim.sub',leader::text,true); set local role authenticated;
  appointment:=public.appoint_club_officer(club,officer,'Basic organizer',false,false);
  second_appointment:=public.appoint_club_officer(club,recipient_officer,'Recipient officer',false,false);
  dismissed_appointment:=public.appoint_club_officer(club,dismissed,'Former officer',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true); perform public.respond_to_club_officer_appointment(appointment,'accept');
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true); perform public.respond_to_club_officer_appointment(second_appointment,'accept');
  perform set_config('request.jwt.claim.sub',dismissed::text,true); perform public.respond_to_club_officer_appointment(dismissed_appointment,'accept');
  perform set_config('request.jwt.claim.sub',leader::text,true); perform public.dismiss_club_officer(club,dismissed_appointment);
  pub:=frontend_read_test.new_event(club,'Alpha Scientific Calculator Fair','public',5);
  priv:=frontend_read_test.new_event(club,'SECRET-CLUB Gathering','club');
  officers_event:=frontend_read_test.new_event(club,'SECRET-OFFICER Gathering','officers',10,'invitation_only');
  paid:=frontend_read_test.new_event(club,'Paid gathering','public',3,'invitation_only',20);
  full_event:=frontend_read_test.new_event(club,'Reserved last place','public',1);
  frozen_event:=frontend_read_test.new_event(club,'Frozen meeting');
  cancelled_event:=frontend_read_test.new_event(club,'Cancelled meeting');
  perform public.cancel_published_club_event(cancelled_event,1,'Fixture cancellation');
  draft:=public.create_leader_event_plan(club,'PRIVATE-UNPUBLISHED','Private draft','public','off_campus','open',0);
  reset role;
  started:=frontend_read_test.historical_event(club,leader,'Already started','public',at_time-interval '1 hour',at_time+interval '1 hour');
  completed:=frontend_read_test.historical_event(club,leader,'Already ended','public',at_time-interval '2 days',at_time-interval '1 day');
  past_private:=frontend_read_test.historical_event(club,leader,'SECRET-PAST Club','club',at_time-interval '2 days',at_time-interval '1 day');
  due_freeze:=frontend_read_test.historical_event(club,leader,'EFFECTIVE-CANCELLED','public',at_time-interval '1 hour',at_time+interval '1 hour',true);
  select effective_revision_id into revision from public.club_events where id=due_freeze;
  insert into public.club_event_registrations(event_id,student_id,student_name_snapshot,registered_revision_id,confirmed_at)
    values(due_freeze,a,'Candidate Alpha',revision,at_time-interval '2 hours') returning id into due_reg;
  set local role authenticated; perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.freeze_club_event(frozen_event,1,'Frozen fixture');
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert exists(select 1 from public.discover_club_events(club,' CALCULATOR ') x where x.event_id=pub);
  assert not exists(select 1 from public.discover_club_events(club,'SECRET'));
  assert not exists(select 1 from public.discover_club_events(club) x where x.event_id in (priv,officers_event,frozen_event,cancelled_event,started,completed,due_freeze));
  assert not exists(select 1 from public.discover_club_events(club,'UNPUBLISHED'));
  assert not exists(select 1 from public.discover_club_events(other_club));
  assert exists(select 1 from public.discover_club_events(null,'CAL') x where x.event_id=pub);
  assert (select count(*)=1 from public.discover_club_events(club,'','started'));
  assert (select count(*)=1 from public.discover_club_events(club,'','completed'));
  assert not exists(select 1 from public.discover_club_events(club,'SECRET','completed'));
  assert not exists(select 1 from public.discover_club_events(club,'EFFECTIVE'));
  assert not exists(select 1 from public.discover_club_events(club,'ALPHA%'));
  -- Search/authorization before pagination, deterministic ID tie-breaks.
  assert (select array_agg(x.event_id order by x.event_id) from public.discover_club_events(club) x)
    = (select array_agg(x.event_id order by x.event_id) from (
      select d.event_id from public.discover_club_events(club,'','upcoming','soonest',1,0) d
      union all select d.event_id from public.discover_club_events(club,'','upcoming','soonest',1,1) d
      union all select d.event_id from public.discover_club_events(club,'','upcoming','soonest',1,2) d
    ) x);
  assert (select event_id from public.discover_club_events(club,'','upcoming','soonest',1,0))
    = (select event_id from public.discover_club_events(club,'','upcoming','latest',1,2));
  assert not exists(select 1 from public.discover_club_events(club) x where to_jsonb(x)::text like '%PRIVATE-BODY%');
  caps:=public.get_club_event_capabilities(pub);
  assert (caps->>'can_register')::boolean and not (caps->>'can_invite')::boolean and not (caps->>'can_cancel_event')::boolean;
  assert caps->>'server_now' is not null and caps->>'registration_id' is null;
  assert not (public.get_club_event_capabilities(started)->>'can_register')::boolean;
  assert not (public.get_club_event_capabilities(completed)->>'can_register')::boolean;
  caps:=public.get_club_event_capabilities(due_freeze);
  assert caps->>'effective_status'='cancelled' and not (caps->>'can_withdraw')::boolean;
  perform frontend_read_test.denied(format('select public.get_club_event_capabilities(%L)',officers_event));
  perform frontend_read_test.denied(format('select public.get_club_event_capabilities(%L)',gen_random_uuid()));
  foreach uid in array array[member,officer,leader] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    assert exists(select 1 from public.discover_club_events(club,'SECRET-CLUB') x where x.event_id=priv);
    assert exists(select 1 from public.discover_club_events(club,'SECRET-PAST','completed') x where x.event_id=past_private);
  end loop;
  foreach uid in array array[officer,recipient_officer,leader] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    assert exists(select 1 from public.discover_club_events(club,'SECRET-OFFICER'));
  end loop;
  foreach uid in array array[member,expired,departed,dismissed,admin] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    assert not exists(select 1 from public.discover_club_events(club,'SECRET-OFFICER'));
  end loop;
  foreach uid in array array[expired,departed,admin] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    assert not exists(select 1 from public.discover_club_events(club,'SECRET-CLUB'));
  end loop;
  foreach uid in array array[unverified,wrong_domain] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    perform frontend_read_test.denied('select * from public.discover_club_events()');
    perform frontend_read_test.denied(format('select public.get_club_event_capabilities(%L)',pub));
    perform frontend_read_test.denied('select * from public.get_pending_club_event_revisions()');
  end loop;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform frontend_read_test.denied('select * from public.discover_club_events(null,'''',''all'')','22023');
  perform frontend_read_test.denied('select * from public.discover_club_events(null,'''',''upcoming'',''soonest'',51,0)','22023');

  -- Exact Phase 5 policy: current Leader may cancel an ongoing Event, but
  -- cannot edit its arrangements, mutate invitations, or revive terminal Events.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  caps:=public.get_club_event_capabilities(started);
  assert (caps->>'can_cancel_event')::boolean and not (caps->>'can_edit_arrangements')::boolean;
  assert not (caps->>'can_invite')::boolean and not (caps->>'can_manage_participants')::boolean;
  assert not (caps->>'can_cancel_invitations')::boolean and (caps->>'can_view_participants')::boolean;
  assert public.cancel_published_club_event(started,1,'Ongoing Event cancellation')->>'status'='cancelled';
  assert not (public.get_club_event_capabilities(started)->>'can_cancel_event')::boolean;
  assert not (public.get_club_event_capabilities(completed)->>'can_cancel_event')::boolean;
  assert not (public.get_club_event_capabilities(due_freeze)->>'can_cancel_event')::boolean;
  perform frontend_read_test.denied(format('select public.cancel_published_club_event(%L,1,''Completed'')',completed),'PT409');
  perform frontend_read_test.denied(format('select public.cancel_published_club_event(%L,1,''Due freeze'')',due_freeze),'PT409');

  -- Basic Officer searches are Event-scoped, with safe ambiguity and conflicts.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert (select count(*)=3 from public.search_club_event_invite_candidates(pub,'Candidate'));
  assert (select count(*)=1 from public.search_club_event_invite_candidates(pub,' stuD-001 ','student_id'));
  assert not exists(select 1 from public.search_club_event_invite_candidates(pub,'STUD-DUPE','student_id'));
  assert not exists(select 1 from public.search_club_event_invite_candidates(pub,'MISSING','student_id'));
  assert (select bool_and(ambiguous_name) from public.search_club_event_invite_candidates(pub,'Duplicate'));
  assert not exists(select 1 from public.search_club_event_invite_candidates(priv,'Candidate'));
  assert not exists(select 1 from public.search_club_event_invite_candidates(officers_event,'Candidate'));
  assert exists(select 1 from public.search_club_event_invite_candidates(priv,'MEMBER-001','student_id') x where x.student_uuid=member);
  perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Ca'')',pub),'22023');
  perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Candidate'')',frozen_event),'PT422');
  offer:=public.issue_club_event_invitation(pub,a);
  frozen_offer:=public.issue_club_event_invitation(paid,a);
  reserved:=public.issue_club_event_invitation(full_event,c);
  assert exists(select 1 from public.search_club_event_invite_candidates(pub,'Candidate') x where x.student_uuid=a and x.has_pending_invitation and not x.can_invite);
  -- General capability is not permission to cancel another organizer's offer.
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true);
  assert (public.get_club_event_capabilities(pub)->>'can_cancel_invitations')::boolean;
  assert exists(select 1 from public.get_club_event_invitations(pub) i where i->>'invitation_id'=offer::text and not (i->>'can_cancel')::boolean);
  perform frontend_read_test.denied(format('select public.cancel_club_event_invitation(%L,''Not mine'')',offer));
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert exists(select 1 from public.get_club_event_invitations(pub) i where i->>'invitation_id'=offer::text and (i->>'can_cancel')::boolean);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Candidate'')',full_event),'PT409');
  perform set_config('request.jwt.claim.sub',b::text,true);
  reg:=(public.register_for_club_event(pub)->>'registration_id')::uuid;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert exists(select 1 from public.search_club_event_invite_candidates(pub,'Candidate') x where x.student_uuid=b and x.has_confirmed_registration and not x.can_invite);
  assert exists(select 1 from public.search_club_event_invite_candidates(pub,'Candidate') x where x.student_uuid=c and x.can_invite);
  assert not exists(select 1 from public.search_club_event_invite_candidates(pub,'Candidate') x where to_jsonb(x)::text like '%STUD-%' or to_jsonb(x)::text like '%@%');
  foreach uid in array array[a,member,expired,dismissed,admin,unverified,wrong_domain] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Candidate'')',pub));
    if uid<>admin then perform frontend_read_test.denied('select * from public.get_pending_club_event_revisions()'); end if;
  end loop;
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert (public.get_club_event_capabilities(pub)->>'confirmed_registration_id')::uuid=reg;
  assert not (public.get_club_event_capabilities(pub)->>'can_register')::boolean;
  assert (public.get_club_event_capabilities(pub)->>'can_withdraw')::boolean;
  perform set_config('request.jwt.claim.sub',c::text,true);
  caps:=public.get_club_event_capabilities(full_event);
  assert (caps->>'can_register')::boolean and (caps->>'can_respond')::boolean;
  assert (caps->>'pending_invitation_id')::uuid=reserved and (caps->>'invitation_milliseconds_remaining')::bigint>0;
  assert (select occupied=1 and available_places=0 from public.discover_club_events(club,'Reserved last'));
  assert public.register_for_club_event(full_event)->>'status'='confirmed';
  reg:=(public.get_club_event_capabilities(full_event)->>'registration_id')::uuid;
  assert (public.get_club_event_capabilities(full_event)->>'pending_invitation_id') is null;
  perform public.cancel_club_event_registration(reg);
  assert (public.get_club_event_capabilities(full_event)->>'can_register')::boolean;
  assert public.get_club_event_capabilities(full_event)->>'registration_status'='cancelled';

  -- Pending expiry remains physically pending: every new RPC is read-only.
  reset role;
  select effective_revision_id into revision from public.club_events where id=paid;
  insert into public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,offered_revision_id,issued_at,expires_at,recipient_audience)
    select e.id,e.plan_id,c,officer,revision,at_time-interval '13 hours',at_time-interval '1 hour','public'
    from public.club_events e where e.id=paid returning id into expired_offer;
  select md5(string_agg(to_jsonb(e)::text,',' order by e.id)) into old_event_hash from public.club_events e;
  select md5(string_agg(to_jsonb(i)::text,',' order by i.id)) into old_invite_hash from public.club_event_invitations i;
  select count(*) into old_audit_count from public.club_event_audit;
  perform set_config('request.jwt.claim.sub',c::text,true); set local role authenticated;
  assert not (public.get_club_event_capabilities(paid)->>'can_respond')::boolean;
  perform * from public.discover_club_events(club);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert exists(select 1 from public.search_club_event_invite_candidates(paid,'Candidate') x where x.student_uuid=c and not x.has_pending_invitation and x.can_invite);
  reset role;
  assert old_event_hash=(select md5(string_agg(to_jsonb(e)::text,',' order by e.id)) from public.club_events e);
  assert old_invite_hash=(select md5(string_agg(to_jsonb(i)::text,',' order by i.id)) from public.club_event_invitations i);
  assert old_audit_count=(select count(*) from public.club_event_audit);
  assert (select status='pending' from public.club_event_invitations where id=expired_offer);

  -- Confirmed participation survives eligibility loss, but discovery does not.
  set local role authenticated; perform set_config('request.jwt.claim.sub',member::text,true);
  member_reg:=(public.register_for_club_event(priv)->>'registration_id')::uuid;
  reset role;
  update public.club_membership_terms set expires_at=at_time-interval '1 second' where club_id=club and student_id=member;
  set local role authenticated;
  assert not exists(select 1 from public.discover_club_events(club,'SECRET'));
  caps:=public.get_club_event_capabilities(priv);
  assert (caps->>'registration_id')::uuid=member_reg and (caps->>'can_withdraw')::boolean and not (caps->>'can_register')::boolean;

  -- Recipient eligibility loss revokes an Officer-audience outstanding offer.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  officer_offer:=public.issue_club_event_invitation(officers_event,recipient_officer);
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true);
  assert (public.get_club_event_capabilities(officers_event)->>'can_respond')::boolean;
  reset role;
  update public.club_membership_terms set expires_at=at_time-interval '1 second' where club_id=club and student_id=recipient_officer;
  set local role authenticated;
  assert not (public.get_club_event_capabilities(officers_event)->>'can_respond')::boolean;
  assert not (public.get_club_event_capabilities(officers_event)->>'can_invite')::boolean;
  assert not exists(select 1 from public.discover_club_events(club,'SECRET-OFFICER'));

  -- Frozen invitation acceptance is valid; suspension preserves existing rights.
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.freeze_club_event(paid,1,'Freeze offered Event');
  perform set_config('request.jwt.claim.sub',a::text,true);
  caps:=public.get_club_event_capabilities(paid);
  assert (caps->>'can_respond')::boolean and not (caps->>'can_register')::boolean and not (caps->>'can_invite')::boolean;
  assert public.respond_to_club_event_invitation(frozen_offer,'accept')->>'status'='confirmed';
  assert (public.get_club_event_capabilities(paid)->>'can_withdraw')::boolean;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  caps:=public.get_club_event_capabilities(paid);
  assert (caps->>'can_edit_arrangements')::boolean and (caps->>'can_cancel_event')::boolean and not (caps->>'can_invite')::boolean;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  caps:=public.get_club_event_capabilities(paid);
  assert (caps->>'can_view_participants')::boolean and not (caps->>'can_manage_participants')::boolean and not (caps->>'can_edit_arrangements')::boolean;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.change_club_status(club,'active','suspended','Pause','Club paused');
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert not exists(select 1 from public.discover_club_events(club));
  assert (public.get_club_event_capabilities(pub)->>'can_respond')::boolean;
  assert not (public.get_club_event_capabilities(pub)->>'can_register')::boolean;
  assert (public.get_club_event_capabilities(paid)->>'can_withdraw')::boolean;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert not (public.get_club_event_capabilities(pub)->>'can_cancel_event')::boolean;
  perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Candidate'')',pub));
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.change_club_status(club,'suspended','active','Resume',null);

  -- Server-filtered revision queue: filter before LIMIT, never client pagination.
  venue:=public.save_club_event_venue(null,null,'Frontend Hall',100,true,null,'Fixture venue');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  v:=(public.get_club_event_lifecycle(pub)->>'version')::bigint;
  result:=public.revise_published_club_event(pub,v,'Reviewed public date','PRIVATE-PROPOSED','public','on_campus',
    at_time+interval '5 days',at_time+interval '5 days 1 hour',venue,null,1,5,'open',0,'Current request');
  request:=(result->>'request_id')::uuid;
  queued_event:=frontend_read_test.new_event(club,'New revision queue target');
  result:=public.revise_published_club_event(queued_event,1,'Stale proposal','Body','public','on_campus',
    at_time+interval '6 days',at_time+interval '6 days 1 hour',venue,null,1,10,'open',0,'First proposal');
  stale_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  result:=public.revise_published_club_event(queued_event,v,'Latest proposal','Body','public','on_campus',
    at_time+interval '7 days',at_time+interval '7 days 1 hour',venue,null,1,10,'open',0,'Second proposal');
  latest_request:=(result->>'request_id')::uuid;
  reject_event:=frontend_read_test.new_event(club,'Rejected revision');
  result:=public.revise_published_club_event(reject_event,1,'Rejected proposal','Body','public','on_campus',
    at_time+interval '8 days',at_time+interval '8 days 1 hour',venue,null,1,10,'open',0,'Reject this');
  reject_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.review_club_event_revision(reject_request,v,'rejected','Rejected by administrator');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  approve_event:=frontend_read_test.new_event(club,'Approved revision');
  result:=public.revise_published_club_event(approve_event,1,'Approved proposal','Body','public','on_campus',
    at_time+interval '9 days',at_time+interval '9 days 1 hour',venue,null,1,10,'open',0,'Approve this');
  approve_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.review_club_event_revision(approve_request,v,'approved','Approved by administrator','Manual availability',true);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  cancel_queue_event:=frontend_read_test.new_event(club,'Cancelled revision target');
  result:=public.revise_published_club_event(cancel_queue_event,1,'Cancelled proposal','Body','public','on_campus',
    at_time+interval '10 days',at_time+interval '10 days 1 hour',venue,null,1,10,'open',0,'Cancel this');
  cancel_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform public.cancel_published_club_event(cancel_queue_event,v,'Cancel pending target');
  old_deadline:=(public.get_club_event_lifecycle(paid)->>'freeze_deadline')::timestamptz;
  -- Frozen off-campus text edits can apply, but cannot alter the deadline.
  v:=(public.get_club_event_lifecycle(paid)->>'version')::bigint;
  result:=public.revise_published_club_event(paid,v,'Frozen text edit','Updated description','public','off_campus',
    at_time+interval '2 days',at_time+interval '2 days 1 hour',null,'Outside campus',1,3,'invitation_only',20,'Text edit only');
  assert result->>'status'='applied';
  assert (public.get_club_event_lifecycle(paid)->>'freeze_deadline')::timestamptz=old_deadline;
  old_effective_revision:=(public.get_club_event_lifecycle(paid)->'arrangements'->>'id')::uuid;
  v:=(public.get_club_event_lifecycle(paid)->>'version')::bigint;
  result:=public.revise_published_club_event(paid,v,'Frozen external revision','Body','public','off_campus',
    at_time+interval '11 days',at_time+interval '11 days 1 hour',null,'Other outside location',1,3,'invitation_only',20,'Frozen schedule request');
  frozen_request:=(result->>'request_id')::uuid;
  assert result->>'status'='awaiting_administrator';
  assert (public.get_club_event_lifecycle(paid)->>'freeze_deadline')::timestamptz=old_deadline;
  assert (public.get_club_event_lifecycle(paid)->'arrangements'->>'id')::uuid=old_effective_revision;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform frontend_read_test.denied(format('select public.review_club_event_revision(%L,%L,''approved'',''No separate authorization'')',frozen_request,(result->>'version')::bigint),'PT422');
  assert (select count(*)=3 from public.get_pending_club_event_revisions(club));
  assert (select count(*)=1 from public.get_pending_club_event_revisions(club,1,1));
  assert (select count(*)=1 from public.get_pending_club_event_revisions(club,1,2));
  assert exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=frozen_request::text
    and (q->>'requires_frozen_reschedule_authorization')::boolean and not (q->>'requires_external_availability_verification')::boolean);
  assert not exists(select 1 from public.get_pending_club_event_revisions() q where (q->>'request_id')::uuid in (stale_request,reject_request,approve_request,cancel_request));
  assert exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=request::text and q->'revision'->>'description'='PRIVATE-PROPOSED');
  assert not exists(select 1 from public.get_pending_club_event_revisions(other_club));
  assert exists(select 1 from public.get_club_event_revision_requests(queued_event) q where q->>'request_id'=stale_request::text);
  assert not (public.get_club_event_capabilities(pub)->>'can_invite')::boolean; -- admin is not organizer
  perform frontend_read_test.denied('select * from public.get_pending_club_event_revisions(null,51,0)','22023');

  -- Approval blockers acquired after submission must not consume queue pages.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  blocked_event:=frontend_read_test.new_event(club,'Capacity changed after submission');
  result:=public.revise_published_club_event(blocked_event,1,'Capacity proposal','Body','public','on_campus',
    at_time+interval '12 days',at_time+interval '12 days 1 hour',venue,null,1,1,'open',0,'Reduce capacity');
  blocked_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',a::text,true); perform public.register_for_club_event(blocked_event);
  perform set_config('request.jwt.claim.sub',b::text,true); perform public.register_for_club_event(blocked_event);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform frontend_read_test.denied(format('select public.review_club_event_revision(%L,%L,''approved'',''Blocked'',''Manual'',true)',blocked_request,v),'PT422');
  assert not exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=blocked_request::text);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  terms_event:=frontend_read_test.new_event(club,'Terms changed after submission');
  result:=public.revise_published_club_event(terms_event,1,'Terms proposal','Body','club','on_campus',
    at_time+interval '13 days',at_time+interval '13 days 1 hour',venue,null,1,10,'open',0,'Narrow audience');
  terms_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',a::text,true); perform public.register_for_club_event(terms_event);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform frontend_read_test.denied(format('select public.review_club_event_revision(%L,%L,''approved'',''Blocked'',''Manual'',true)',terms_request,v),'PT422');
  assert not exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=terms_request::text);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  conflict_event:=frontend_read_test.new_event(club,'Booking conflict request');
  result:=public.revise_published_club_event(conflict_event,1,'Conflict proposal','Body','public','on_campus',
    at_time+interval '9 days',at_time+interval '9 days 1 hour',venue,null,1,10,'open',0,'Overlapping booking');
  conflict_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform frontend_read_test.denied(format('select public.review_club_event_revision(%L,%L,''approved'',''Conflict'',''Manual'',true)',conflict_request,v),'PT409');
  assert not exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=conflict_request::text);
  other_venue:=public.save_club_event_venue(null,null,'Mutable capacity venue',100,true,null,'Create');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  venue_event:=frontend_read_test.new_event(club,'Venue changed after submission');
  result:=public.revise_published_club_event(venue_event,1,'Venue proposal','Body','public','on_campus',
    at_time+interval '14 days',at_time+interval '14 days 1 hour',other_venue,null,1,10,'open',0,'Venue request');
  venue_request:=(result->>'request_id')::uuid; v:=(result->>'version')::bigint;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=venue_request::text);
  select x.version into other_version from public.get_club_event_venues(true) x where x.venue_id=other_venue;
  perform public.save_club_event_venue(other_venue,other_version,'Mutable capacity venue',5,true,null,'Reduce capacity');
  assert not exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=venue_request::text);
  perform frontend_read_test.denied(format('select public.review_club_event_revision(%L,%L,''approved'',''Too small'',''Manual'',true)',venue_request,v),'PT422');
  perform public.save_club_event_venue(other_venue,other_version+1,'Mutable capacity venue',100,false,null,'Disable venue');
  assert not exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=venue_request::text);
  perform frontend_read_test.denied(format('select public.review_club_event_revision(%L,%L,''approved'',''Disabled'',''Manual'',true)',venue_request,v),'PT422');
  perform public.save_club_event_venue(other_venue,other_version+2,'Mutable capacity venue',100,true,null,'Restore venue');
  assert exists(select 1 from public.get_pending_club_event_revisions(club) q where q->>'request_id'=venue_request::text);
  -- Only four approvable requests: the three original requests plus restored venue.
  assert (select count(*)=4 from public.get_pending_club_event_revisions(club));
  assert (select count(*)=1 from public.get_pending_club_event_revisions(club,1,3));
  assert not exists(select 1 from public.get_pending_club_event_revisions(club,50,0) q
    where (q->>'request_id')::uuid in (blocked_request,terms_request,conflict_request));
  assert exists(select 1 from public.get_club_event_revision_requests(blocked_event) q where q->>'request_id'=blocked_request::text);

  -- Leadership revision invalidates requests; basic Officers still organize.
  reset role; select leadership_revision into revision from public.clubs where id=club; set local role authenticated;
  nomination:=public.nominate_club_leader(club,revision,nominee,'Fixture succession','External authorization');
  assert not exists(select 1 from public.get_pending_club_event_revisions(club));
  perform set_config('request.jwt.claim.sub',officer::text,true);
  caps:=public.get_club_event_capabilities(pub);
  assert (caps->>'can_invite')::boolean and (caps->>'can_manage_participants')::boolean and not (caps->>'can_cancel_event')::boolean;
  assert (select count(*)>0 from public.search_club_event_invite_candidates(pub,'Candidate'));
  assert not (select manage_invitations from public.get_my_club_officer_permissions(club));
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert not (public.get_club_event_capabilities(pub)->>'can_cancel_event')::boolean;
  perform set_config('request.jwt.claim.sub',nominee::text,true); perform public.respond_to_club_leadership_invitation(nomination,'accept');
  perform public.dismiss_club_officer(club,appointment);
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert (public.get_club_event_capabilities(pub)->>'can_respond')::boolean; -- issuer dismissal does not revoke recipient's place
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert not (public.get_club_event_capabilities(pub)->>'can_invite')::boolean;
  perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Candidate'')',pub));
  perform set_config('request.jwt.claim.sub',admin::text,true); assert not exists(select 1 from public.get_pending_club_event_revisions(club));
  perform public.change_club_status(club,'active','archived','Archive','Club archived');
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert not exists(select 1 from public.discover_club_events(club));
  assert not (public.get_club_event_capabilities(pub)->>'can_respond')::boolean;
  assert (public.get_club_event_capabilities(paid)->>'can_withdraw')::boolean;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform frontend_read_test.denied(format('select * from public.search_club_event_invite_candidates(%L,''Candidate'')',pub));
  perform frontend_read_test.denied('select * from public.club_events');
  perform frontend_read_test.denied('select * from public.club_event_change_requests');
  reset role;
  for item in select p.oid,p.prosecdef,p.provolatile,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('discover_club_events','search_club_event_invite_candidates','get_club_event_capabilities','get_pending_club_event_revisions') loop
    assert item.prosecdef and item.provolatile='s' and 'search_path=""'=any(item.proconfig);
    assert has_function_privilege('authenticated',item.oid,'EXECUTE');
    assert not has_function_privilege('anon',item.oid,'EXECUTE');
    assert not has_function_privilege('service_role',item.oid,'EXECUTE');
  end loop;
  set constraints all immediate;
end;
$$;
rollback;
