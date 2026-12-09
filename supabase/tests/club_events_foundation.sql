-- Isolated local owner test only. Never run fixtures against a live project.
begin;
create schema events_test;
create function events_test.expect_error(command text, expected text)
returns void language plpgsql as $$
begin
  begin execute command;
  exception when others then
    if sqlstate = expected then return; end if;
    raise;
  end;
  raise exception 'Expected SQLSTATE %, command succeeded: %', expected, command;
end;
$$;

do $$
declare
  leader uuid := gen_random_uuid();
  officer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  admin uuid := gen_random_uuid();
  withdrawn_student uuid := gen_random_uuid();
  removed_student uuid := gen_random_uuid();
  pending_student uuid := gen_random_uuid();
  club uuid;
  application uuid;
  appointment uuid;
  plan uuid;
  second_plan uuid;
  rejected_plan uuid;
  cancelled_plan uuid;
  completed_plan uuid;
  completed_rev uuid;
  completed_event uuid;
  rev uuid;
  proposed uuid;
  rejected uuid;
  second_rev uuid;
  replacement uuid;
  event uuid;
  second_event uuid;
  venue uuid;
  offer uuid;
  registration uuid;
  notice uuid;
  pending_offer uuid;
  withdrawn_registration uuid;
  removed_registration uuid;
  decision_at timestamptz;
  fixture_user uuid;
  t timestamptz := '2035-03-01 02:00:00+00';
  item record;
begin
  foreach fixture_user in array array[leader, officer, guest, admin, withdrawn_student, removed_student, pending_student] loop
    insert into auth.users values(fixture_user, fixture_user::text || '@sd.taylors.edu.my', now());
    insert into public.profiles(id, full_name) values(fixture_user, 'Local event fixture');
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Event foundation','Standalone event regression fixture','approved',admin,now()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,leader,'Event foundation','Standalone event regression fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at)
    values(club,officer,clock_timestamp() - interval '1 day');
  perform set_config('request.jwt.claim.sub', leader::text, true);
  appointment := public.appoint_club_officer(club,officer,'Event helper',false,false);
  perform set_config('request.jwt.claim.sub', officer::text, true);
  assert public.respond_to_club_officer_appointment(appointment,'accept') = 'accepted';
  assert campuslink_private.club_event_role_eligible(club,officer,clock_timestamp());
  assert not campuslink_private.club_event_role_eligible(club,guest,clock_timestamp());
  update public.clubs set leader_id = null where id = club;
  assert campuslink_private.club_event_role_eligible(club,officer,clock_timestamp());
  assert not campuslink_private.has_club_management_permission(club,officer,'manage_invitations',clock_timestamp());
  update public.clubs set leader_id = leader where id = club;

  insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,registration_mode)
    values(club,officer,'Local event','Private concept','club','on_campus','invitation_only') returning id into plan;
  insert into public.club_event_plans(club_id,proposer_id,proposer_name_snapshot,title,description,audience,campus_kind,registration_mode)
    values(club,guest,'Original proposer','Rejected concept','Private rejected concept','club','off_campus','open') returning id into rejected_plan;
  perform events_test.expect_error(format('update public.club_event_plans set status=''rejected'',closed_at=clock_timestamp() where id=%L',rejected_plan),'23514');
  decision_at := clock_timestamp();
  perform events_test.expect_error(format('update public.club_event_plans set status=''rejected'',concept_decision=''rejected'',concept_decided_by=%L,concept_decided_at=%L,concept_rejection_reason='''',closed_at=%L,updated_at=%L where id=%L',leader,decision_at,decision_at,decision_at,rejected_plan),'23514');
  update public.club_event_plans set status='rejected',concept_decision='rejected',concept_decided_by=leader,
    concept_leader_name_snapshot='Deciding leader',concept_decided_at=decision_at,
    concept_rejection_reason='Concept needs a different scope',closed_at=decision_at,updated_at=decision_at
    where id=rejected_plan;
  assert (select proposer_id=guest and concept_decided_by=leader and concept_rejection_reason='Concept needs a different scope'
    and concept_decided_at=decision_at from public.club_event_plans where id=rejected_plan);
  perform events_test.expect_error(format('update public.club_event_plans set concept_rejection_reason=''Rewritten history'' where id=%L',rejected_plan),'23514');
  perform events_test.expect_error(format('update public.club_event_plans set proposer_id=%L where id=%L',leader,rejected_plan),'23514');
  insert into public.club_event_audit(plan_id,actor_id,action,reason)
    values(rejected_plan,leader,'concept_rejected','Concept needs a different scope');
  insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,registration_mode,status,closed_at)
    values(club,guest,'Cancelled concept','Voluntarily cancelled concept','club','off_campus','open','cancelled',clock_timestamp()) returning id into cancelled_plan;
  assert (select concept_decision is null from public.club_event_plans where id=cancelled_plan);
  -- Accepted concepts retain the deciding leader and can enter arrangements.
  decision_at := clock_timestamp();
  update public.club_event_plans set status='arrangements',concept_decision='accepted',concept_decided_by=leader,
    concept_leader_name_snapshot='Deciding leader',concept_decided_at=decision_at,updated_at=decision_at where id=plan;
  insert into public.club_event_venues(name,capacity,availability_source)
    values('Fixture Hall',100,'manual') returning id into venue;
  insert into public.club_event_revisions(plan_id,revision_number,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select plan,1,'Local event','Approved contents','club','on_campus',venue,t,t+interval '1 hour',20,30,
      'invitation_only',leader,leader,leadership_revision from public.clubs where id = club returning id into rev;
  perform events_test.expect_error(format('update public.club_event_revisions set title = %L where id = %L','Tamper',rev),'23514');
  perform events_test.expect_error(format('insert into public.club_events(plan_id,club_id,effective_revision_id,published_by) values(%L,%L,%L,%L); set constraints all immediate',plan,club,rev,leader),'23514');
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,availability_checked_at)
    values(rev,'approved',admin,now());
  insert into public.club_events(plan_id,club_id,effective_revision_id,published_by)
    values(plan,club,rev,leader) returning id into event;
  insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
    values(event,plan,rev,venue,t,t+interval '1 hour','active');
  set constraints all immediate;
  set constraints all deferred;

  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select plan,2,rev,'Local event','Proposed change','club','on_campus',venue,t+interval '2 hours',t+interval '3 hours',20,30,
      'invitation_only',leader,leader,leadership_revision from public.clubs where id = club returning id into proposed;
  assert (select effective_revision_id = rev from public.club_events where id = event);
  assert (select count(*) = 1 from public.club_event_reservations where event_id = event and state='active' and revision_id=rev);
  perform events_test.expect_error(format('update public.club_events set effective_revision_id=%L where id=%L; set constraints all immediate',proposed,event),'23514');
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,reason)
    values(proposed,'rejected',admin,'Local rejection');
  assert (select effective_revision_id = rev from public.club_events where id = event);
  perform events_test.expect_error(format('delete from public.club_event_reviews where revision_id=%L',proposed),'23514');
  perform events_test.expect_error(format('update public.club_events set effective_revision_id=%L where id=%L; set constraints all immediate',proposed,event),'23514');

  -- A second event cannot book an overlapping approved range; adjacency is valid.
  insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,registration_mode)
    values(club,leader,'Second event','Second private concept','public','on_campus','open') returning id into second_plan;
  insert into public.club_event_revisions(plan_id,revision_number,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select second_plan,1,'Second event','Overlapping','public','on_campus',venue,t,t+interval '1 hour',10,20,
      'open',leader,leader,leadership_revision from public.clubs where id=club returning id into second_rev;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,availability_checked_at)
    values(second_rev,'approved',admin,now());
  perform events_test.expect_error(format('update public.club_events set effective_revision_id=%L where id=%L',second_rev,event),'23503');
  insert into public.club_events(plan_id,club_id,effective_revision_id,published_by)
    values(second_plan,club,second_rev,leader) returning id into second_event;
  perform events_test.expect_error(format('insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state) values(%L,%L,%L,%L,%L,%L,''active'')',second_event,second_plan,second_rev,venue,t,t+interval '1 hour'),'23P01');
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select second_plan,2,second_rev,'Second event','Adjacent booking','public','on_campus',venue,t+interval '1 hour',t+interval '2 hours',10,20,
      'open',leader,leader,leadership_revision from public.clubs where id=club returning id into replacement;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,availability_checked_at)
    values(replacement,'approved',admin,now());
  update public.club_events set effective_revision_id=replacement where id=second_event;
  insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
    values(second_event,second_plan,replacement,venue,t+interval '1 hour',t+interval '2 hours','active');
  set constraints all immediate;
  set constraints all deferred;

  -- Completion closes the effective booking atomically and retains history.
  insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,registration_mode)
    values(club,leader,'Completed event','Historical booking fixture','public','on_campus','open') returning id into completed_plan;
  insert into public.club_event_revisions(plan_id,revision_number,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select completed_plan,1,'Completed event','Historical booking fixture','public','on_campus',venue,t-interval '6 hours',t-interval '5 hours',10,20,
      'open',leader,leader,leadership_revision from public.clubs where id=club returning id into completed_rev;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,availability_checked_at)
    values(completed_rev,'approved',admin,now());
  insert into public.club_events(plan_id,club_id,effective_revision_id,published_by)
    values(completed_plan,club,completed_rev,leader) returning id into completed_event;
  insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
    values(completed_event,completed_plan,completed_rev,venue,t-interval '6 hours',t-interval '5 hours','active');
  set constraints all immediate;
  set constraints all deferred;
  perform events_test.expect_error(format('update public.club_event_reservations set state=''released'',closed_at=clock_timestamp() where event_id=%L; set constraints all immediate',completed_event),'23514');
  perform events_test.expect_error(format('update public.club_events set status=''completed'' where id=%L; set constraints all immediate',completed_event),'23514');
  update public.club_event_reservations set state='released',closed_at=clock_timestamp() where event_id=completed_event;
  update public.club_events set status='completed' where id=completed_event;
  set constraints all immediate;
  set constraints all deferred;
  assert (select effective_revision_id=completed_rev and status='completed' from public.club_events where id=completed_event);
  assert (select count(*)=1 from public.club_event_reservations where event_id=completed_event and state='released' and closed_at is not null);
  perform events_test.expect_error(format('delete from public.club_event_reservations where event_id=%L',completed_event),'23514');
  perform events_test.expect_error(format('update public.club_event_reservations set state=''active'',closed_at=null where event_id=%L',completed_event),'23514');
  perform events_test.expect_error(format('update public.club_events set status=''published'' where id=%L',completed_event),'23514');

  -- A retained closed booking no longer excludes another approved reservation.
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select second_plan,3,replacement,'Second event','Reusing a closed booking range','public','on_campus',venue,t-interval '6 hours',t-interval '5 hours',10,20,
      'open',leader,leader,leadership_revision from public.clubs where id=club returning id into second_rev;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,availability_checked_at)
    values(second_rev,'approved',admin,now());
  update public.club_event_reservations set state='superseded',closed_at=clock_timestamp() where event_id=second_event and state='active';
  update public.club_events set effective_revision_id=second_rev where id=second_event;
  insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
    values(second_event,second_plan,second_rev,venue,t-interval '6 hours',t-interval '5 hours','active');
  set constraints all immediate;
  set constraints all deferred;
  assert (select count(*)=2 from public.club_event_reservations where venue_id=venue
    and starts_at=t-interval '6 hours' and ends_at=t-interval '5 hours');

  perform events_test.expect_error(format('update public.club_event_plans set fee_myr=10, registration_mode=''open'' where id=%L',plan),'23514');
  perform events_test.expect_error(format('update public.club_event_plans set fee_myr=''NaN''::numeric where id=%L',plan),'23514');
  insert into public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,offered_revision_id,issued_at,expires_at)
    values(event,plan,guest,officer,rev,t-interval '1 day',t-interval '12 hours') returning id into offer;
  perform events_test.expect_error(format('insert into public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,offered_revision_id,issued_at,expires_at) values(%L,%L,%L,%L,%L,%L,%L)',event,plan,guest,officer,rev,t,t+interval '12 hours'),'23505');
  perform events_test.expect_error(format('update public.club_event_invitations set expires_at=issued_at+interval ''13 hours'' where id=%L',offer),'23514');
  perform events_test.expect_error(format('update public.club_event_invitations set status=''cancelled'',decided_at=expires_at where id=%L',offer),'23514');
  update public.club_event_invitations set status='accepted',decided_at=t-interval '20 hours' where id=offer;
  insert into public.club_event_registrations(event_id,student_id,source_invitation_id,confirmed_at)
    values(event,guest,offer,t-interval '20 hours') returning id into registration;
  perform events_test.expect_error(format('insert into public.club_event_registrations(event_id,student_id) values(%L,%L)',event,guest),'23505');
  perform events_test.expect_error(format('update public.club_event_registrations set status=''removed'',ended_at=%L,ended_by=%L where id=%L',t,leader,registration),'23514');
  insert into public.club_event_status_history(event_id,status,effective_at,student_notice)
    values(event,'frozen',t-interval '2 hours','Event temporarily paused') returning id into notice;
  update public.club_events set frozen_at=t-interval '2 hours',freeze_cancellation_at=t where id=event;
  perform events_test.expect_error(format('update public.club_events set freeze_cancellation_at=freeze_cancellation_at+interval ''1 day'' where id=%L',event),'23514');
  perform events_test.expect_error(format('update public.club_events set frozen_at=null,freeze_cancellation_at=null where id=%L',event),'23514');
  perform events_test.expect_error(format('update public.club_events set frozen_at=null where id=%L',event),'23514');
  perform events_test.expect_error(format('update public.club_events set freeze_cancellation_at=null where id=%L',event),'23514');
  perform events_test.expect_error(format('update public.club_events set frozen_at=null,freeze_cancellation_at=null where id=%L; update public.club_events set frozen_at=clock_timestamp(),freeze_cancellation_at=clock_timestamp()+interval ''1 day'' where id=%L',event,event),'23514');
  perform events_test.expect_error(format('update public.club_events set status=''completed'' where id=%L',event),'23514');
  -- Even the migration owner acting with the administrator JWT gets no Phase 1 bypass.
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform events_test.expect_error(format('update public.club_events set frozen_at=null,freeze_cancellation_at=null where id=%L',event),'23514');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  -- A past cutoff cannot be hidden by clearing the fields either.
  update public.club_events set frozen_at=clock_timestamp()-interval '2 hours',freeze_cancellation_at=clock_timestamp()-interval '1 hour'
    where id=second_event;
  perform events_test.expect_error(format('update public.club_events set frozen_at=null,freeze_cancellation_at=null where id=%L',second_event),'23514');
  perform events_test.expect_error(format('insert into public.club_event_cancellation_cohort(event_id,student_id,category,registration_id,effective_at) values(%L,%L,''confirmed_participant'',%L,%L)',event,officer,registration,t),'23503');
  perform events_test.expect_error(format('insert into public.club_event_cancellation_cohort(event_id,student_id,category,registration_id,effective_at) values(%L,%L,''confirmed_participant'',%L,%L); set constraints all immediate',event,guest,registration,t),'23514');

  -- Owner fixture simulates a later RPC: rejected revisions never activate;
  -- approved replacement + reservation swap commit together without reconfirming.
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select plan,3,rev,'Local event','Approved reschedule','club','on_campus',venue,t+interval '4 hours',t+interval '5 hours',20,30,
      'invitation_only',leader,leader,leadership_revision from public.clubs where id=club returning id into replacement;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,availability_checked_at)
    values(replacement,'approved',admin,now());
  update public.club_event_reservations set state='superseded',closed_at=clock_timestamp()
    where event_id=event and state='active';
  insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
    values(event,plan,replacement,venue,t+interval '4 hours',t+interval '5 hours','active');
  update public.club_events set effective_revision_id=replacement where id=event;
  set constraints all immediate;
  set constraints all deferred;
  assert (select freeze_cancellation_at=t from public.club_events where id=event);
  assert (select status='confirmed' from public.club_event_registrations where id=registration);
  assert (select count(*)=1 from public.club_event_reservations where event_id=event and state='superseded');
  assert (select count(*)=1 from public.club_event_reservations where event_id=event and state='active' and revision_id=replacement);
  perform events_test.expect_error(format('delete from public.club_event_reservations where event_id=%L and state=''active''; set constraints all immediate',event),'23514');

  -- An administrator can request changes without changing effective arrangements.
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
      venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    select plan,4,replacement,'Local event','Needs changes','club','on_campus',venue,t+interval '6 hours',t+interval '7 hours',20,30,
      'invitation_only',leader,leader,leadership_revision from public.clubs where id=club returning id into proposed;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,reason,alternative_venue_id,alternative_starts_at,alternative_ends_at)
    values(proposed,'changes_requested',admin,'Please adjust the arrangements',venue,t+interval '8 hours',t+interval '9 hours');
  assert (select effective_revision_id=replacement from public.club_events where id=event);
  perform events_test.expect_error(format('update public.club_events set effective_revision_id=%L where id=%L; set constraints all immediate',proposed,event),'23514');
  assert not exists(select 1 from public.club_event_reservations where revision_id=proposed);

  -- Distinguish student withdrawal and organizer removal before whole-event cancellation.
  insert into public.club_event_registrations(event_id,student_id,confirmed_at)
    values(event,withdrawn_student,t-interval '1 day') returning id into withdrawn_registration;
  perform events_test.expect_error(format('update public.club_event_registrations set status=''cancelled'',ended_at=%L,ended_by=%L where id=%L',t-interval '1 hour',leader,withdrawn_registration),'23514');
  update public.club_event_registrations set status='cancelled',ended_at=t-interval '1 hour',ended_by=withdrawn_student
    where id=withdrawn_registration;
  insert into public.club_event_registrations(event_id,student_id,confirmed_at)
    values(event,removed_student,t-interval '1 day') returning id into removed_registration;
  update public.club_event_registrations set status='removed',ended_at=t-interval '30 minutes',ended_by=officer,
    removal_reason='Organizer removal fixture' where id=removed_registration;
  insert into public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,offered_revision_id,issued_at,expires_at)
    values(event,plan,pending_student,officer,replacement,t-interval '1 hour',t+interval '11 hours') returning id into pending_offer;

  -- Freeze-deadline cancellation is event-level and can have a system actor.
  -- Release the booking + record cancellation/cohorts in one transaction.
  update public.club_event_reservations set state='released',closed_at=clock_timestamp()
    where event_id=event and state='active';
  perform events_test.expect_error(format('update public.club_events set status=''cancelled'',cancelled_at=%L,cancellation_reason=''Invalid actor'' where id=%L',t,event),'23514');
  update public.club_events set status='cancelled',cancelled_at=t,cancelled_by_system=true,
    cancellation_reason='Automatic freeze deadline cancellation' where id=event;
  insert into public.club_event_cancellation_cohort(event_id,student_id,category,registration_id,effective_at)
    values(event,guest,'confirmed_participant',registration,t);
  insert into public.club_event_cancellation_cohort(event_id,student_id,category,invitation_id,effective_at)
    values(event,pending_student,'pending_invitee',pending_offer,t);
  update public.club_event_invitations set status='cancelled',decided_at=t,closed_by_system=true,
    internal_reason='Event cancelled at freeze deadline' where id=pending_offer;
  insert into public.club_event_audit(plan_id,event_id,actor_is_system,action,reason,recorded_at)
    values(plan,event,true,'cancelled','Automatic freeze deadline cancellation',t);
  set constraints all immediate;
  set constraints all deferred;
  assert (select status='confirmed' and ended_at is null from public.club_event_registrations where id=registration);
  assert (select status='cancelled' and ended_by=withdrawn_student from public.club_event_registrations where id=withdrawn_registration);
  assert (select status='removed' and ended_by=officer from public.club_event_registrations where id=removed_registration);
  assert (select count(*)=1 from public.club_event_cancellation_cohort where event_id=event and category='confirmed_participant');
  assert (select count(*)=1 from public.club_event_cancellation_cohort where event_id=event and category='pending_invitee');
  assert (select issuer_id=officer and issued_at=t-interval '1 hour' from public.club_event_invitations where id=pending_offer);
  assert (select frozen_at is not null and freeze_cancellation_at=t from public.club_events where id=event);
  assert (select count(*)=1 from public.club_event_reservations where event_id=event and revision_id=replacement and state='released');
  assert not exists(select 1 from public.club_event_cancellation_cohort where student_id in (withdrawn_student,removed_student));
  perform events_test.expect_error(format('update public.club_events set cancelled_at=cancelled_at+interval ''1 minute'' where id=%L; set constraints all immediate',event),'23514');
  perform events_test.expect_error(format('delete from public.club_event_cancellation_cohort where event_id=%L',event),'23514');
  perform events_test.expect_error(format('update public.club_events set frozen_at=null,freeze_cancellation_at=null where id=%L',event),'23514');
  perform events_test.expect_error(format('update public.club_events set status=''published'',cancelled_at=null,cancelled_by_system=false,cancellation_reason=null where id=%L',event),'23514');
  -- Human event cancellation also leaves registrations alone; no student actor is fabricated.
  update public.club_event_reservations set state='released',closed_at=clock_timestamp() where event_id=second_event and state='active';
  update public.club_events set status='cancelled',cancelled_at=t,cancellation_actor_id=leader,
    cancellation_reason='Leader cancelled the event' where id=second_event;
  set constraints all immediate;
  set constraints all deferred;

  -- No account/profile deletion cascades through retained event history.
  delete from auth.users where id=guest;
  assert exists(select 1 from public.club_event_registrations where id=registration and student_id=guest);
  assert exists(select 1 from public.club_event_plans where id=rejected_plan and proposer_id=guest
    and proposer_name_snapshot='Original proposer' and concept_leader_name_snapshot='Deciding leader');
  assert not exists(select 1 from information_schema.columns where table_schema='public' and table_name='club_posts' and column_name='post_type');

  for item in select c.oid,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and (c.relname like 'club_event_%' or c.relname='club_events') and c.relkind='r' loop
    assert (select relrowsecurity from pg_class where oid=item.oid);
    assert not has_table_privilege('authenticated',item.oid,'SELECT');
    assert not has_table_privilege('authenticated',item.oid,'INSERT');
    assert not has_table_privilege('authenticated',item.oid,'UPDATE');
    assert not has_table_privilege('authenticated',item.oid,'DELETE');
    assert not has_table_privilege('anon',item.oid,'SELECT');
    assert not has_table_privilege('service_role',item.oid,'SELECT');
    assert not exists(select 1 from pg_policy where polrelid=item.oid);
  end loop;
  assert not has_function_privilege('authenticated','campuslink_private.club_event_role_eligible(uuid,uuid,timestamp with time zone)','EXECUTE');
  assert not has_function_privilege('anon','campuslink_private.club_event_role_eligible(uuid,uuid,timestamp with time zone)','EXECUTE');
  for item in select p.oid,p.proconfig,p.proowner,p.prosecdef from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace where n.nspname='campuslink_private'
    and p.proname in ('club_event_immutable_record','guard_club_event_concept_decision',
      'check_club_event_arrangements','check_club_event_cancellation_history',
      'guard_club_event_freeze_deadline','club_event_role_eligible') loop
    assert not has_function_privilege('authenticated',item.oid,'EXECUTE');
    assert not has_function_privilege('anon',item.oid,'EXECUTE');
    assert not has_function_privilege('service_role',item.oid,'EXECUTE');
    assert 'search_path=""' = any(item.proconfig);
    assert item.proowner = (select oid from pg_roles where rolname=current_user);
  end loop;
end;
$$;

-- Assert private schema cannot be executed by a student, not just ACL metadata.
set local role authenticated;
do $$ begin
  begin
    perform campuslink_private.club_event_role_eligible(gen_random_uuid(),auth.uid(),now());
    raise exception 'Private helper unexpectedly executable';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.club_event_audit;
    raise exception 'Private audit unexpectedly readable';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Temporarily grant table access in this rolled-back fixture to exercise RLS too.
grant select on public.club_event_plans to authenticated;
set local role authenticated;
do $$ begin
  assert (select count(*)=0 from public.club_event_plans);
  begin
    insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,registration_mode)
      values(gen_random_uuid(),gen_random_uuid(),'Denied','Denied','public','off_campus','open');
    raise exception 'Browser INSERT unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
