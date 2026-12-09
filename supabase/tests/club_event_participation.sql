-- Local-only Phase 4 fixtures. Roll back all test data/functions/triggers.
begin;
create schema event_participation_test;
grant usage on schema event_participation_test to authenticated;
create function event_participation_test.expect_error(command text,expected text)
returns void language plpgsql security invoker as $$
begin
  begin execute command;
  exception when others then if sqlstate=expected then return; end if; raise;
  end;
  raise exception 'Expected %, succeeded: %',expected,command;
end;
$$;
create function event_participation_test.new_event(c uuid,title text,audience text,mode text,fee numeric,capacity integer)
returns uuid language plpgsql security invoker as $$
declare p uuid; v bigint;
begin
  p:=public.create_leader_event_plan(c,title,'Confidential event description',audience,'off_campus',mode,fee);
  v:=public.save_club_event_arrangements(p,1,title,'Confidential event description',audience,'off_campus',
    clock_timestamp()+interval '2 days',clock_timestamp()+interval '3 days',null,'External attendance location',1,capacity,mode,fee);
  return public.publish_off_campus_club_event(p,v);
end;
$$;
-- Owner-only clock-boundary fixture: INSERT an immutable past revision, never
-- disable application guards or modify a previously applied migration.
create function event_participation_test.move_start(eid uuid,start_time timestamptz,replacement_title text default null)
returns void language plpgsql security invoker as $$
declare r public.club_event_revisions%rowtype; new_id uuid; n integer;
begin
  select v.* into strict r from public.club_events e join public.club_event_revisions v on v.id=e.effective_revision_id where e.id=eid;
  select max(revision_number)+1 into n from public.club_event_revisions where plan_id=r.plan_id;
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
    external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision)
  values(r.plan_id,n,r.id,coalesce(replacement_title,r.title),r.description,r.audience,r.campus_kind,r.external_location,start_time,start_time+interval '1 day',
    r.expected_attendance,r.capacity,r.registration_mode,r.fee_myr,r.submitted_by,r.leader_id_snapshot,r.leadership_revision) returning id into new_id;
  update public.club_events set effective_revision_id=new_id where id=eid;
end;
$$;
revoke execute on function event_participation_test.move_start(uuid,timestamptz,text) from public,authenticated;
create function event_participation_test.fail_registered_audit()
returns trigger language plpgsql as $$
begin
  if new.action='registered' and current_setting('test.fail_participation',true)='true' then
    raise exception 'Local participation audit failure';
  end if;
  return new;
end;
$$;
create trigger local_participation_audit_failure before insert on public.club_event_audit
  for each row execute function event_participation_test.fail_registered_audit();
create table event_participation_test.transition_trace(invitation_id uuid,depth integer);
create function event_participation_test.trace_transition()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into event_participation_test.transition_trace values(new.id,pg_trigger_depth());
  return null;
end;
$$;
create trigger local_event_transition_trace after update on public.club_event_invitations
  for each row execute function event_participation_test.trace_transition();

do $$
declare
  leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); officer2 uuid:=gen_random_uuid();
  student uuid:=gen_random_uuid(); student2 uuid:=gen_random_uuid(); student3 uuid:=gen_random_uuid();
  member uuid:=gen_random_uuid(); member2 uuid:=gen_random_uuid(); recipient_officer uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); nominee uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid();
  uid uuid; club uuid; app uuid; a1 uuid; a2 uuid; ar uuid; nomination uuid; leader_revision uuid;
  public_event uuid; paid_event uuid; club_event uuid; officers_event uuid; expire_event uuid;
  club_open_event uuid; officers_open_event uuid;
  frozen_event uuid; deadline_event uuid; cancelled_event uuid; started_event uuid;
  invite uuid; old_invite uuid; offer2 uuid; offer3 uuid; registration uuid; fresh_registration uuid;
  promotion_offer uuid;
  member_registration uuid; officer_registration uuid; saved_version uuid; at_time timestamptz; payload jsonb; item record;
begin
  foreach uid in array array[leader,officer,officer2,student,student2,student3,member,member2,recipient_officer,admin,nominee,unverified] loop
    insert into auth.users(id,email,email_confirmed_at) values(uid,uid::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name) values(uid,'Name '||uid::text);
  end loop;
  update auth.users set email_confirmed_at=null where id=unverified;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Participation club','Participation regression fixture','approved',admin,clock_timestamp()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,leader,'Participation club','Participation regression fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at)
    select club,s,clock_timestamp()-interval '2 days' from unnest(array[officer,officer2,member,member2,recipient_officer,nominee]) s;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  a1:=public.appoint_club_officer(club,officer,'Basic officer',false,false);
  a2:=public.appoint_club_officer(club,officer2,'Other basic officer',false,false);
  ar:=public.appoint_club_officer(club,recipient_officer,'Recipient officer',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true); perform public.respond_to_club_officer_appointment(a1,'accept');
  perform set_config('request.jwt.claim.sub',officer2::text,true); perform public.respond_to_club_officer_appointment(a2,'accept');
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true); perform public.respond_to_club_officer_appointment(ar,'accept');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  public_event:=event_participation_test.new_event(club,'Public open','public','open',0,2);
  paid_event:=event_participation_test.new_event(club,'Paid invite','public','invitation_only',10,8);
  club_event:=event_participation_test.new_event(club,'Club private','club','invitation_only',0,8);
  officers_event:=event_participation_test.new_event(club,'Officers private','officers','invitation_only',0,8);
  expire_event:=event_participation_test.new_event(club,'Expiry test','public','invitation_only',0,1);
  frozen_event:=event_participation_test.new_event(club,'Frozen test','public','open',0,8);
  deadline_event:=event_participation_test.new_event(club,'Deadline test','public','invitation_only',0,8);
  cancelled_event:=event_participation_test.new_event(club,'Cancelled test','public','invitation_only',0,8);
  started_event:=event_participation_test.new_event(club,'Started test','public','open',0,8);
  club_open_event:=event_participation_test.new_event(club,'Member open','club','open',0,8);
  officers_open_event:=event_participation_test.new_event(club,'Officer open','officers','open',0,8);
  perform set_config('request.jwt.claim.sub',student::text,true);
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',public_event,student2),'42501');
  perform event_participation_test.expect_error(format('select public.get_club_event_participation_details(%L)',club_event),'42501');
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',club_event),'42501');
  perform event_participation_test.expect_error(format('select public.get_club_event_participants(%L)',public_event),'42501');
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',paid_event),'PT422');
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',club_open_event),'42501');
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',officers_open_event),'42501');
  perform set_config('request.jwt.claim.sub',member::text,true);
  assert public.register_for_club_event(club_open_event)->>'status'='confirmed';
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',officers_open_event),'42501');
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true);
  assert public.register_for_club_event(officers_open_event)->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',unverified::text,true);
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',public_event),'42501');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  invite:=public.issue_club_event_invitation(public_event,student);
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',public_event,student),'PT409');
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',club_event,student),'42501');
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',officers_event,member),'42501');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  perform event_participation_test.expect_error(format('select public.cancel_club_event_invitation(%L,''Other issuer'')',invite),'42501');
  perform set_config('request.jwt.claim.sub',student2::text,true);
  perform event_participation_test.expect_error(format('select public.respond_to_club_event_invitation(%L,''accept'')',invite),'42501');
  registration:=(public.register_for_club_event(public_event)->>'registration_id')::uuid;
  perform set_config('request.jwt.claim.sub',student3::text,true);
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',public_event),'PT409');
  perform set_config('request.jwt.claim.sub',student::text,true);
  -- Direct join converts an existing reservation, without needing another place.
  fresh_registration:=(public.register_for_club_event(public_event)->>'registration_id')::uuid;
  assert (public.respond_to_club_event_invitation(invite,'accept')->>'status')='already_accepted';
  assert (public.register_for_club_event(public_event)->>'registration_id')::uuid=fresh_registration;
  assert (public.cancel_club_event_registration(fresh_registration)->>'status')='cancelled';
  assert (public.respond_to_club_event_invitation(invite,'accept')->>'registration_status')='cancelled';
  old_invite:=invite;
  saved_version:=(public.register_for_club_event(public_event)->>'registration_id')::uuid;
  assert saved_version<>fresh_registration;
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  perform event_participation_test.expect_error(format('select public.remove_club_event_participant(%L,'' '')',saved_version),'22023');
  assert (public.remove_club_event_participant(saved_version,'Organizer removal')->>'status')='removed';
  perform set_config('request.jwt.claim.sub',student3::text,true);
  assert public.register_for_club_event(public_event)->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert (select count(*)=2 from public.get_club_event_participants(public_event));

  -- Issuer dismissal does NOT invalidate invitations issued to eligible others.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  invite:=public.issue_club_event_invitation(paid_event,student);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.dismiss_club_officer(club,a1);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform event_participation_test.expect_error(format('select public.cancel_club_event_invitation(%L,''Dismissed issuer'')',invite),'42501');
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='confirmed';
  assert (select count(*)>=1 from public.get_my_club_event_invitations(50,0));
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  invite:=public.issue_club_event_invitation(paid_event,student2);
  promotion_offer:=public.issue_club_event_invitation(club_event,nominee);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert public.cancel_club_event_invitation(invite,'Leader cancels any issuer')->>'status'='cancelled';
  perform set_config('request.jwt.claim.sub',student2::text,true);
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='cancelled';

  -- Actual expiry is tested with a legacy owner fixture already expired at issue.
  reset role;
  select effective_revision_id,plan_id into item from public.club_events where id=expire_event;
  at_time:=clock_timestamp()-interval '13 hours';
  insert into public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,offered_revision_id,
    issued_at,expires_at,recipient_audience)
    values(expire_event,item.plan_id,student,officer2,item.effective_revision_id,at_time,at_time+interval '12 hours','public') returning id into invite;
  perform set_config('request.jwt.claim.sub',student::text,true);
  set local role authenticated;
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='expired';
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  offer2:=public.issue_club_event_invitation(expire_event,student2);
  perform set_config('request.jwt.claim.sub',student2::text,true);
  assert public.respond_to_club_event_invitation(offer2,'decline')->>'status'='declined';

  -- Club audience: confirmed membership expiry does not end participation;
  -- pending loss invalidates permanently, even after restriction removal/rejoin.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  invite:=public.issue_club_event_invitation(club_event,member);
  offer2:=public.issue_club_event_invitation(club_event,member2);
  reset role;
  at_time:=clock_timestamp();
  update public.club_membership_terms set expires_at=at_time+interval '1 hour' where club_id=club and student_id=member2;
  assert (select expires_at-issued_at=interval '12 hours' from public.club_event_invitations where id=offer2);
  assert (select campuslink_private.event_invitation_valid(i,at_time) from public.club_event_invitations i where id=offer2);
  assert not (select campuslink_private.event_invitation_valid(i,at_time+interval '2 hours') from public.club_event_invitations i where id=offer2);
  assert not (select campuslink_private.event_invitation_valid(i,i.expires_at) from public.club_event_invitations i where id=offer2);
  update public.club_membership_terms set expires_at=null where club_id=club and student_id=member2;
  perform set_config('request.jwt.claim.sub',member::text,true);
  set local role authenticated;
  member_registration:=(public.respond_to_club_event_invitation(invite,'accept')->>'registration_id')::uuid;
  reset role;
  update public.club_membership_terms set expires_at=clock_timestamp()-interval '1 hour' where club_id=club and student_id=member;
  perform set_config('request.jwt.claim.sub',member::text,true);
  set local role authenticated;
  payload:=public.get_club_event_participation_details(club_event);
  assert (payload->>'essential_only')::boolean and not (payload ? 'description');
  assert exists(select 1 from public.get_my_club_events(50,0) x where x->>'registration_id'=member_registration::text and x->>'registration_status'='confirmed');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.remove_club_member(club,member2);
  perform public.lift_club_rejoin_restriction(club,member2);
  perform set_config('request.jwt.claim.sub',member2::text,true);
  assert public.respond_to_club_event_invitation(offer2,'accept')->>'status'='invalidated';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.set_club_membership_settings(club,'open');
  perform set_config('request.jwt.claim.sub',member2::text,true);
  perform public.join_open_club(club);
  assert public.respond_to_club_event_invitation(offer2,'accept')->>'status'='invalidated';

  -- Officer audience: confirmed survives dismissal; pending recipient does not.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  invite:=public.issue_club_event_invitation(officers_event,recipient_officer);
  offer2:=public.issue_club_event_invitation(officers_event,officer2);
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true);
  officer_registration:=(public.respond_to_club_event_invitation(invite,'accept')->>'registration_id')::uuid;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.dismiss_club_officer(club,ar);
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true);
  assert not (public.get_club_event_participation_details(officers_event) ? 'description');

  -- Leadership vacancy preserves offers and eligible organizer operations.
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  invite:=public.issue_club_event_invitation(paid_event,student2);
  reset role;
  select leadership_revision into leader_revision from public.clubs where id=club;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  nomination:=public.nominate_club_leader(club,leader_revision,nominee,'Authorized succession','External reference');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  assert (select count(*)>=1 from public.get_club_event_participants(paid_event));
  offer3:=public.issue_club_event_invitation(paid_event,student3);
  assert public.cancel_club_event_invitation(offer3,'Vacancy issuer cancellation')->>'status'='cancelled';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',paid_event,student3),'42501');
  perform set_config('request.jwt.claim.sub',student2::text,true);
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform public.respond_to_club_leadership_invitation(nomination,'accept');
  reset role;
  update public.club_membership_terms set expires_at=clock_timestamp() where club_id=club and student_id=nominee;
  perform set_config('request.jwt.claim.sub',nominee::text,true); set local role authenticated;
  assert public.respond_to_club_event_invitation(promotion_offer,'accept')->>'status'='confirmed';

  -- Suspension permits existing invitation acceptance but no new admission.
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  invite:=public.issue_club_event_invitation(paid_event,student3);
  reset role; update public.clubs set status='suspended' where id=club;
  perform set_config('request.jwt.claim.sub',officer2::text,true); set local role authenticated;
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',paid_event,member2),'42501');
  perform set_config('request.jwt.claim.sub',student3::text,true);
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',public_event),'PT422');
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='confirmed';
  assert (public.get_club_event_participation_details(paid_event)->>'essential_only')::boolean;
  reset role; update public.clubs set status='active' where id=club;

  -- Frozen events: accept/decline/own withdrawal still work, organizer changes do not.
  perform set_config('request.jwt.claim.sub',officer2::text,true); set local role authenticated;
  invite:=public.issue_club_event_invitation(frozen_event,student);
  offer3:=public.issue_club_event_invitation(frozen_event,student2);
  reset role;
  update public.club_events set frozen_at=clock_timestamp(),freeze_cancellation_at=(select starts_at from public.club_event_revisions where id=effective_revision_id) where id=frozen_event;
  perform set_config('request.jwt.claim.sub',student::text,true); set local role authenticated;
  registration:=(public.respond_to_club_event_invitation(invite,'accept')->>'registration_id')::uuid;
  assert not (public.get_club_event_participation_details(frozen_event) ? 'description');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  perform event_participation_test.expect_error(format('select public.remove_club_event_participant(%L,''Frozen'')',registration),'PT422');
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert public.cancel_club_event_registration(registration)->>'status'='cancelled';
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  perform event_participation_test.expect_error(format('select public.issue_club_event_invitation(%L,%L)',frozen_event,student3),'PT422');
  perform event_participation_test.expect_error(format('select public.cancel_club_event_invitation(%L,''Frozen'')',offer3),'PT422');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform event_participation_test.expect_error(format('select public.cancel_club_event_invitation(%L,''Leader frozen'')',offer3),'PT422');
  perform set_config('request.jwt.claim.sub',student2::text,true);
  assert public.respond_to_club_event_invitation(offer3,'decline')->>'status'='declined';
  perform set_config('request.jwt.claim.sub',student3::text,true);
  perform event_participation_test.expect_error(format('select public.get_club_event_participation_details(%L)',frozen_event),'42501');

  -- Late audit failure rolls acceptance and registration back together.
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  invite:=public.issue_club_event_invitation(deadline_event,student);
  perform set_config('request.jwt.claim.sub',student::text,true);
  perform set_config('test.fail_participation','true',true);
  perform event_participation_test.expect_error(format('select public.respond_to_club_event_invitation(%L,''accept'')',invite),'P0001');
  perform set_config('test.fail_participation','false',true);
  reset role;
  assert (select status='pending' from public.club_event_invitations where id=invite);
  assert not exists(select 1 from public.club_event_registrations where source_invitation_id=invite);
  -- Due freeze cancellation is enforced using database time, without a moderator API.
  perform event_participation_test.move_start(deadline_event,clock_timestamp()-interval '1 hour');
  update public.club_events set frozen_at=clock_timestamp()-interval '2 hours',freeze_cancellation_at=clock_timestamp()-interval '1 hour' where id=deadline_event;
  perform set_config('request.jwt.claim.sub',student::text,true); set local role authenticated;
  assert public.get_club_event_participation_details(deadline_event)->>'status'='cancelled';
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='invalidated';

  -- Event cancellation never relabels confirmed people as voluntary withdrawals.
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  invite:=public.issue_club_event_invitation(cancelled_event,student);
  perform set_config('request.jwt.claim.sub',student::text,true);
  registration:=(public.respond_to_club_event_invitation(invite,'accept')->>'registration_id')::uuid;
  reset role;
  update public.club_events set status='cancelled',cancelled_at=clock_timestamp(),cancellation_actor_id=nominee,cancellation_reason='Owner fixture cancellation' where id=cancelled_event;
  perform set_config('request.jwt.claim.sub',student::text,true); set local role authenticated;
  perform event_participation_test.expect_error(format('select public.cancel_club_event_registration(%L)',registration),'PT422');
  assert exists(select 1 from public.get_my_club_events(50,0) x where x->>'registration_id'=registration::text and x->>'registration_status'='confirmed');

  -- No admissions, withdrawals or organizer mutations after start.
  registration:=(public.register_for_club_event(started_event)->>'registration_id')::uuid;
  reset role; perform event_participation_test.move_start(started_event,clock_timestamp()-interval '1 minute');
  perform set_config('request.jwt.claim.sub',student::text,true); set local role authenticated;
  perform event_participation_test.expect_error(format('select public.cancel_club_event_registration(%L)',registration),'PT422');
  perform event_participation_test.expect_error(format('select public.register_for_club_event(%L)',started_event),'PT422');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  perform event_participation_test.expect_error(format('select public.remove_club_event_participant(%L,''After start'')',registration),'PT422');

  -- Recipient officer dismissal invalidates their PENDING offer; confirmed stays.
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform public.dismiss_club_officer(club,a2);
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  assert public.respond_to_club_event_invitation(offer2,'accept')->>'status'='invalidated';
  reset role;
  select starts_at into at_time from public.club_event_revisions where id=(select effective_revision_id from public.club_events where id=officers_event);
  perform event_participation_test.move_start(officers_event,at_time,'Updated private title');
  perform set_config('request.jwt.claim.sub',officer2::text,true); set local role authenticated;
  assert public.get_club_event_participation_details(officers_event)->>'title'='Officers private';
  perform set_config('request.jwt.claim.sub',recipient_officer::text,true);
  assert public.get_club_event_participation_details(officers_event)->>'title'='Updated private title';
  assert not (public.get_club_event_participation_details(officers_event) ? 'description');

  -- Archive invalidation is permanent, and confirmed participation is preserved.
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  invite:=public.issue_club_event_invitation(paid_event,member2);
  reset role; update public.clubs set status='archived' where id=club;
  assert (select status='invalidated' from public.club_event_invitations where id=invite);
  update public.clubs set status='active' where id=club;
  perform set_config('request.jwt.claim.sub',member2::text,true); set local role authenticated;
  assert public.respond_to_club_event_invitation(invite,'accept')->>'status'='invalidated';
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform event_participation_test.expect_error(format('select public.get_club_event_participants(%L)',paid_event),'42501');
  perform set_config('request.jwt.claim.sub',student::text,true);
  perform event_participation_test.expect_error('select * from public.club_event_invitations','42501');
  perform event_participation_test.expect_error('select * from public.club_event_registrations','42501');
  perform event_participation_test.expect_error('select * from public.get_my_club_events(51,0)','22023');
  reset role;
  perform event_participation_test.expect_error(format('delete from public.club_event_registrations where id=%L',registration),'23514');
  perform event_participation_test.expect_error(format('update public.club_event_registrations set status=''confirmed'',ended_at=null,ended_by=null where id=%L',fresh_registration),'23514');
  perform event_participation_test.expect_error(format('delete from public.club_event_audit where event_id=%L',paid_event),'23514');
  for item in select p.oid,p.proconfig,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('issue_club_event_invitation','respond_to_club_event_invitation',
      'cancel_club_event_invitation','register_for_club_event','cancel_club_event_registration','remove_club_event_participant',
      'get_club_event_participation_details','get_my_club_event_invitations','get_my_club_events',
      'get_club_event_participants','get_club_event_invitations') loop
    assert item.prosecdef and 'search_path=""'=any(item.proconfig);
    assert has_function_privilege('authenticated',item.oid,'EXECUTE');
    assert not has_function_privilege('anon',item.oid,'EXECUTE');
    assert not has_function_privilege('service_role',item.oid,'EXECUTE');
  end loop;
  for item in select p.oid,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='campuslink_private' and p.proname in ('event_participation_state','event_recipient_eligible',
      'event_invitation_valid','lock_participation_event','require_event_organizer','guard_event_participation_history',
      'audit_event_participation','reconcile_event_invitations','event_occupied','recheck_event_offers_after_club_change',
      'event_participation_details') loop
    assert 'search_path=""'=any(item.proconfig);
    assert not has_function_privilege('authenticated',item.oid,'EXECUTE');
    assert not has_function_privilege('anon',item.oid,'EXECUTE');
  end loop;
end;
$$;

-- Focused compatibility matrix: the membership helper does NOT require an
-- appointment, and nested old/new lifecycle triggers terminate without duplicate
-- invitation transitions or disturbing a dismissed issuer's recipient offers.
do $$
declare
  leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); former uuid:=gen_random_uuid();
  member uuid:=gen_random_uuid(); expiring uuid:=gen_random_uuid(); ineligible uuid:=gen_random_uuid();
  other_member uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); uid uuid;
  app uuid; club uuid; a uuid; fa uuid; member_term uuid; event_id uuid; officers_event uuid; public_event uuid; leave_event uuid;
  mi uuid; oi uuid; li uuid; fi uuid; xi uuid; ii uuid; role_offer uuid; issuer_offer uuid; leave_offer uuid; new_offer uuid;
  at_time timestamptz;
begin
  foreach uid in array array[leader,officer,former,member,expiring,ineligible,other_member,outsider] loop
    insert into auth.users(id,email,email_confirmed_at) values(uid,uid::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name) values(uid,'Compatibility name '||uid::text);
  end loop;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Eligibility club','Targeted eligibility compatibility fixture','approved',leader,clock_timestamp()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,leader,'Eligibility club','Targeted eligibility compatibility fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at)
    select club,s,clock_timestamp()-interval '2 days' from unnest(array[officer,former,member,expiring,ineligible,other_member]) s;
  update public.club_membership_terms set expires_at=clock_timestamp()+interval '1 hour' where club_id=club and student_id=expiring;
  select id into member_term from public.club_membership_terms where club_id=club and student_id=member;
  assert not exists(select 1 from public.club_officer_appointments where club_id=club and student_id=member);
  assert campuslink_private.officer_membership_current(club,member,member_term,clock_timestamp());
  perform set_config('request.jwt.claim.sub',leader::text,true); set local role authenticated;
  a:=public.appoint_club_officer(club,officer,'Current officer',false,false);
  fa:=public.appoint_club_officer(club,former,'Future former officer',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true); perform public.respond_to_club_officer_appointment(a,'accept');
  perform set_config('request.jwt.claim.sub',former::text,true); perform public.respond_to_club_officer_appointment(fa,'accept');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  event_id:=event_participation_test.new_event(club,'Club eligibility matrix','club','invitation_only',0,20);
  officers_event:=event_participation_test.new_event(club,'Officer eligibility matrix','officers','invitation_only',0,20);
  public_event:=event_participation_test.new_event(club,'Issuer compatibility','public','invitation_only',0,20);
  leave_event:=event_participation_test.new_event(club,'Leave compatibility','club','invitation_only',0,20);
  mi:=public.issue_club_event_invitation(event_id,member);
  oi:=public.issue_club_event_invitation(event_id,officer);
  li:=public.issue_club_event_invitation(event_id,leader);
  fi:=public.issue_club_event_invitation(event_id,former);
  xi:=public.issue_club_event_invitation(event_id,expiring);
  ii:=public.issue_club_event_invitation(event_id,ineligible);
  role_offer:=public.issue_club_event_invitation(officers_event,former);
  leave_offer:=public.issue_club_event_invitation(leave_event,officer);
  perform set_config('request.jwt.claim.sub',former::text,true);
  issuer_offer:=public.issue_club_event_invitation(public_event,outsider);
  reset role;
  at_time:=clock_timestamp();
  assert (select bool_and(campuslink_private.event_invitation_valid(i,at_time)) from public.club_event_invitations i
    where i.id in (mi,oi,li,fi,xi,ii));
  assert (select recipient_term_id=member_term and recipient_appointment_id is null from public.club_event_invitations where id=mi);
  assert (select recipient_term_id is null and recipient_leadership_revision is not null from public.club_event_invitations where id=li);
  assert campuslink_private.event_occupied(event_id,at_time)=6;
  -- The future as-of count excludes natural term expiry without changing rows.
  assert campuslink_private.event_occupied(event_id,at_time+interval '2 hours')=5;
  assert (select status='pending' from public.club_event_invitations where id=xi);
  perform set_config('request.jwt.claim.sub',member::text,true); set local role authenticated;
  assert public.respond_to_club_event_invitation(mi,'accept')->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert public.respond_to_club_event_invitation(oi,'accept')->>'status'='confirmed';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert public.respond_to_club_event_invitation(li,'accept')->>'status'='confirmed';
  perform public.dismiss_club_officer(club,fa);
  reset role;
  assert (select status='pending' and campuslink_private.event_invitation_valid(i,clock_timestamp())
    from public.club_event_invitations i where i.id=fi);
  assert (select status='invalidated' from public.club_event_invitations where id=role_offer);
  assert (select count(*)=1 from event_participation_test.transition_trace where invitation_id=role_offer);
  assert not exists(select 1 from event_participation_test.transition_trace where invitation_id=issuer_offer);
  assert (select status='pending' and campuslink_private.event_invitation_valid(i,clock_timestamp())
    from public.club_event_invitations i where i.id=issuer_offer);
  perform set_config('request.jwt.claim.sub',former::text,true); set local role authenticated;
  assert public.respond_to_club_event_invitation(fi,'accept')->>'status'='confirmed';
  assert public.respond_to_club_event_invitation(role_offer,'accept')->>'status'='invalidated';
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert public.respond_to_club_event_invitation(issuer_offer,'accept')->>'status'='confirmed';

  -- Actual account eligibility loss also frees a slot before physical cleanup.
  reset role;
  update auth.users set email_confirmed_at=null where id=ineligible;
  assert (select status='pending' from public.club_event_invitations where id=ii);
  assert not (select campuslink_private.event_invitation_valid(i,clock_timestamp()) from public.club_event_invitations i where i.id=ii);
  assert campuslink_private.event_occupied(event_id,clock_timestamp())=5;
  perform set_config('request.jwt.claim.sub',leader::text,true); set local role authenticated;
  new_offer:=public.issue_club_event_invitation(event_id,other_member);
  reset role;
  assert (select status='invalidated' from public.club_event_invitations where id=ii);
  update auth.users set email_confirmed_at=clock_timestamp() where id=ineligible;
  update public.club_membership_terms set expires_at=clock_timestamp()-interval '1 hour' where club_id=club and student_id=expiring;
  assert (select status='invalidated' from public.club_event_invitations where id=xi);
  perform set_config('request.jwt.claim.sub',expiring::text,true); set local role authenticated;
  assert public.respond_to_club_event_invitation(xi,'accept')->>'status'='invalidated';
  perform set_config('request.jwt.claim.sub',ineligible::text,true);
  assert public.respond_to_club_event_invitation(ii,'accept')->>'status'='invalidated';

  -- leave_club -> term ending -> Officer dismissal -> recipient reconciliation
  -- has no feedback into source tables and persists exactly one close/audit.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform public.leave_club(club);
  reset role;
  assert (select status='dismissed' from public.club_officer_appointments where id=a);
  assert (select status='invalidated' from public.club_event_invitations where id=leave_offer);
  assert (select count(*)=1 from event_participation_test.transition_trace where invitation_id=leave_offer);
  assert (select count(*)=1 from public.club_event_audit a where a.event_id=leave_event and a.action='invitation_closed'
    and a.after_data->>'id'=leave_offer::text);
  assert (select status='confirmed' from public.club_event_registrations where source_invitation_id=oi);
  assert (select status='pending' from public.club_event_invitations where id=new_offer);
  assert (select coalesce(max(depth),0)<8 from event_participation_test.transition_trace);
end;
$$;
set local role anon;
do $$ begin
  begin perform public.register_for_club_event(gen_random_uuid());
    raise exception 'Anonymous participation unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
