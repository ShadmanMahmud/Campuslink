-- Local-only regression fixtures. Entire test, including triggers, rolls back.
begin;
create schema event_proposals_test;
grant usage on schema event_proposals_test to authenticated;
create function event_proposals_test.expect_error(command text, expected text)
returns void language plpgsql security invoker as $$
begin
  begin execute command;
  exception when others then
    if sqlstate=expected then return; end if;
    raise;
  end;
  raise exception 'Expected SQLSTATE %, command succeeded: %',expected,command;
end;
$$;
create function event_proposals_test.fail_audit()
returns trigger language plpgsql as $$
begin
  if new.reason='force rollback' then raise exception 'Local audit failure fixture'; end if;
  return new;
end;
$$;
create trigger local_proposal_audit_failure before insert on public.club_event_audit
  for each row execute function event_proposals_test.fail_audit();

do $$
declare
  leader uuid := gen_random_uuid();
  officer uuid := gen_random_uuid();
  officer2 uuid := gen_random_uuid();
  member uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  admin uuid := gen_random_uuid();
  other_leader uuid := gen_random_uuid();
  nominee uuid := gen_random_uuid();
  unverified uuid := gen_random_uuid();
  wrong_domain uuid := gen_random_uuid();
  expired_officer uuid := gen_random_uuid();
  user_id uuid;
  club uuid;
  other_club uuid;
  application uuid;
  appointment uuid;
  officer2_appointment uuid;
  expired_appointment uuid;
  plan uuid;
  second_plan uuid;
  rejected_plan uuid;
  cancelled_plan uuid;
  vacancy_plan uuid;
  expired_plan uuid;
  dismissed_plan uuid;
  restricted_plan uuid;
  nomination uuid;
  revision uuid;
  previous_audit_count bigint;
  previous_plan_count bigint;
  lifecycle_status text;
  r record;
begin
  foreach user_id in array array[leader,officer,officer2,member,guest,admin,other_leader,nominee,unverified,wrong_domain,expired_officer] loop
    insert into auth.users(id,email,email_confirmed_at)
      values(user_id,user_id::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name) values(user_id,'Name '||user_id::text);
  end loop;
  update auth.users set email_confirmed_at=null where id=unverified;
  update auth.users set email='outsider@example.org' where id=wrong_domain;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Proposal club','Phase two proposal regression fixture','approved',admin,clock_timestamp()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,leader,'Proposal club','Phase two proposal regression fixture') returning id into club;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(other_leader,'Other club','Cross club privacy regression fixture','approved',admin,clock_timestamp()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,other_leader,'Other club','Cross club privacy regression fixture') returning id into other_club;
  insert into public.club_membership_terms(club_id,student_id,started_at)
    select club,s,clock_timestamp()-interval '2 days' from unnest(array[officer,officer2,expired_officer,member]) s;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  appointment := public.appoint_club_officer(club,officer,'Basic officer',false,false);
  officer2_appointment := public.appoint_club_officer(club,officer2,'Other officer',false,false);
  expired_appointment := public.appoint_club_officer(club,expired_officer,'Expiring officer',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform public.respond_to_club_officer_appointment(appointment,'accept');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  perform public.respond_to_club_officer_appointment(officer2_appointment,'accept');
  perform set_config('request.jwt.claim.sub',expired_officer::text,true);
  perform public.respond_to_club_officer_appointment(expired_appointment,'accept');
  expired_plan := public.submit_club_event_proposal(club,'Before expiry','Concept text','public','off_campus','open',0);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  plan := public.submit_club_event_proposal(club,'Original title','Concept text','club','on_campus','invitation_only',0);
  rejected_plan := public.submit_club_event_proposal(club,'To reject','Concept text','public','off_campus','invitation_only',25);
  cancelled_plan := public.submit_club_event_proposal(club,'To cancel','Concept text','officers','off_campus','open',0);
  vacancy_plan := public.submit_club_event_proposal(club,'Vacancy edit','Concept text','club','on_campus','open',0);
  select * into r from public.get_club_event_proposal(plan);
  assert r.status='pending_concept' and r.version=1 and r.can_edit and r.can_cancel and not r.can_review;
  assert (select count(*)=4 from public.get_club_event_proposals(club));
  assert (select count(*)=1 from public.get_club_event_proposals(club,'pending_concept',1,1));
  assert (select count(*)=1 from public.get_club_event_proposal_history(plan));
  -- Targeted check of the ACTUAL existing membership lock helper and both
  -- inactive lifecycle states, with otherwise eligible Officer/Leader actors.
  reset role;
  assert campuslink_private.lock_club_for_membership(club,false,true)=leader;
  select count(*) into previous_plan_count from public.club_event_plans where club_id=club;
  select count(*) into previous_audit_count from public.club_event_audit a
    join public.club_event_plans p on p.id=a.plan_id where p.club_id=club;
  foreach lifecycle_status in array array['suspended','archived'] loop
    update public.clubs set status=lifecycle_status where id=club;
    perform set_config('request.jwt.claim.sub',officer::text,true);
    perform event_proposals_test.expect_error(format('select campuslink_private.lock_club_for_membership(%L,false,true)',club),'PT422');
    set local role authenticated;
    perform event_proposals_test.expect_error(format('select public.submit_club_event_proposal(%L,''Inactive'',''Body'',''public'',''off_campus'',''open'',0)',club),'PT422');
    perform event_proposals_test.expect_error(format('select public.edit_club_event_proposal(%L,1,''Inactive'',''Body'',''public'',''off_campus'',''open'',0)',plan),'42501');
    perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,1,''Inactive'')',plan),'42501');
    perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',plan),'42501');
    perform set_config('request.jwt.claim.sub',leader::text,true);
    perform event_proposals_test.expect_error(format('select public.edit_club_event_proposal(%L,1,''Leader inactive'',''Body'',''public'',''off_campus'',''open'',0)',plan),'42501');
    perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,1,''accept'')',plan),'42501');
    perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,1,''reject'',''Inactive'')',plan),'42501');
    perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,1,''Leader inactive'')',plan),'42501');
    reset role;
    assert (select count(*)=previous_plan_count from public.club_event_plans where club_id=club);
    assert (select count(*)=previous_audit_count from public.club_event_audit a
      join public.club_event_plans p on p.id=a.plan_id where p.club_id=club);
    assert (select version=1 and status='pending_concept' from public.club_event_plans where id=plan);
  end loop;
  update public.clubs set status='active' where id=club;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  set local role authenticated;
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposals(%L)',other_club),'42501');
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposals(%L,''bad'')',club),'22023');
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposals(%L,null,51,0)',club),'22023');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,1,''accept'')',plan),'42501');
  perform event_proposals_test.expect_error(format('select public.submit_club_event_proposal(%L,''Bad'',''Body'',''public'',''off_campus'',''open'',1)',club),'22023');
  perform event_proposals_test.expect_error(format('select public.submit_club_event_proposal(%L,''Bad'',''Body'',''public'',''off_campus'',''invitation_only'',0.001)',club),'22023');
  assert public.edit_club_event_proposal(plan,1,'Edited title','Concept text','club','on_campus','invitation_only',0)=2;
  perform event_proposals_test.expect_error(format('select public.edit_club_event_proposal(%L,1,''Stale'',''Body'',''club'',''on_campus'',''open'',0)',plan),'PT409');
  assert public.cancel_club_event_proposal(cancelled_plan,1,'Officer withdrew')=2;
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,2,''Repeat'')',cancelled_plan),'PT409');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  second_plan := public.submit_club_event_proposal(club,'Second officer','Concept text','public','off_campus','open',0);
  assert (select count(*)=1 from public.get_club_event_proposals(club));
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',plan),'42501');
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal_history(%L)',plan),'42501');
  perform event_proposals_test.expect_error(format('select public.edit_club_event_proposal(%L,2,''Unauthorized'',''Body'',''public'',''off_campus'',''open'',0)',plan),'42501');
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,2,''Unauthorized'')',plan),'42501');

  foreach user_id in array array[member,guest,admin,other_leader,unverified,wrong_domain] loop
    perform set_config('request.jwt.claim.sub',user_id::text,true);
    perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposals(%L)',club),'42501');
    perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',plan),'42501');
    perform event_proposals_test.expect_error(format('select public.submit_club_event_proposal(%L,''Denied'',''Body'',''public'',''off_campus'',''open'',0)',club),'42501');
  end loop;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert (select count(*)=5 from public.get_club_event_proposals(club));
  assert (select can_review from public.get_club_event_proposal(plan));
  perform event_proposals_test.expect_error(format('select public.submit_club_event_proposal(%L,''Leader direct'',''Body'',''public'',''off_campus'',''open'',0)',club),'42501');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,1,''accept'')',plan),'PT409');
  -- Leader may edit pending proposals; a previously displayed version cannot be approved.
  assert public.edit_club_event_proposal(plan,2,'Leader revision','Concept text','club','on_campus','invitation_only',0)=3;
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,2,''accept'')',plan),'PT409');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,3,''accept'',''force rollback'')',plan),'P0001');
  assert (select version=3 and status='pending_concept' from public.get_club_event_proposal(plan));
  assert (select count(*)=3 from public.get_club_event_proposal_history(plan));
  assert public.review_club_event_proposal(plan,3,'accept','Leader accepts the concept')=4;
  assert (select status='arrangements' and concept_decision='accepted' and not can_edit and not can_review
    from public.get_club_event_proposal(plan));
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,3,''accept'')',plan),'PT409');
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,4,''Too late'')',plan),'PT409');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,1,''reject'','' '')',rejected_plan),'22023');
  assert public.review_club_event_proposal(rejected_plan,1,'reject','Not suitable this term')=2;
  assert (select status='rejected' and rejection_reason='Not suitable this term' and decided_at is not null
    from public.get_club_event_proposal(rejected_plan));
  assert public.cancel_club_event_proposal(second_plan,1,'Leader cancelled')=2;

  -- Existing nomination RPC opens a real vacancy; accepted officers remain eligible.
  reset role;
  select leadership_revision into revision from public.clubs where id=club;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  set local role authenticated;
  nomination := public.nominate_club_leader(club,revision,nominee,'Local authorized nomination','Local authorization reference');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  reset role;
  -- The helper itself permits a vacancy; submit must explicitly reject NULL.
  assert campuslink_private.lock_club_for_membership(club,false,true) is null;
  set local role authenticated;
  assert public.edit_club_event_proposal(vacancy_plan,1,'Edited while vacant','Concept text','club','on_campus','open',0)=2;
  perform event_proposals_test.expect_error(format('select public.submit_club_event_proposal(%L,''Vacancy'',''Body'',''public'',''off_campus'',''open'',0)',club),'42501');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,2,''accept'')',vacancy_plan),'42501');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',vacancy_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,2,''accept'')',vacancy_plan),'42501');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert public.cancel_club_event_proposal(vacancy_plan,2,'Cancelled while vacant')=3;
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform public.respond_to_club_leadership_invitation(nomination,'accept');
  assert (select count(*)=1 from public.get_club_event_proposals(club));
  -- Officer expiry removes access; the incoming Leader can still decide that plan.
  reset role;
  update public.club_membership_terms set expires_at=clock_timestamp()-interval '1 hour'
    where club_id=club and student_id=expired_officer;
  perform set_config('request.jwt.claim.sub',expired_officer::text,true);
  set local role authenticated;
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',expired_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,1,''Expired'')',expired_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.edit_club_event_proposal(%L,1,''Expired'',''Body'',''public'',''off_campus'',''open'',0)',expired_plan),'42501');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  assert public.review_club_event_proposal(expired_plan,1,'reject','Leader reviewed after officer expiry')=2;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  dismissed_plan := public.submit_club_event_proposal(club,'Before dismissal','Body','public','off_campus','open',0);
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  perform public.dismiss_club_officer(club,appointment);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',rejected_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,1,''Dismissed'')',dismissed_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.edit_club_event_proposal(%L,1,''Dismissed'',''Body'',''public'',''off_campus'',''open'',0)',dismissed_plan),'42501');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  assert public.review_club_event_proposal(dismissed_plan,1,'accept','Leader can continue')=2;
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  -- The remaining pending proposal proves dismissal/vacancy decisions did not publish anything.
  assert (select count(*)=0 from public.get_club_event_proposals(club));
  reset role;
  assert (select proposer_id=officer and proposer_name_snapshot='Name '||officer::text and concept_decided_by=leader
    from public.club_event_plans where id=plan);
  assert not exists(select 1 from public.club_events where club_id=club);
  assert not exists(select 1 from public.club_event_revisions where plan_id=plan);
  assert not exists(select 1 from public.club_event_invitations i join public.club_events e on e.id=i.event_id where e.club_id=club);
  assert (select count(*)=4 from public.club_event_audit where plan_id=plan);
  -- Private later-stage audit reasons never leak through proposal history reads.
  insert into public.club_event_audit(plan_id,actor_id,action,reason) values(plan,admin,'reviewed','Private later university review');
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  set local role authenticated;
  assert not exists(select 1 from public.get_club_event_proposal_history(plan) where reason='Private later university review');
  perform event_proposals_test.expect_error(format('select * from public.club_event_plans where id=%L',plan),'42501');
  perform event_proposals_test.expect_error(format('update public.club_event_plans set status=''published'' where id=%L',plan),'42501');
  perform event_proposals_test.expect_error(format('select campuslink_private.lock_event_proposal(%L)',plan),'42501');
  perform set_config('request.jwt.claim.sub',officer2::text,true);
  restricted_plan := public.submit_club_event_proposal(club,'Before restriction','Body','public','off_campus','open',0);
  reset role;
  insert into public.club_rejoin_restrictions(club_id,student_id,imposed_by) values(club,officer2,nominee);
  set local role authenticated;
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',restricted_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,1,''Restricted'')',restricted_plan),'42501');
  reset role;
  update public.clubs set status='suspended' where id=club;
  perform set_config('request.jwt.claim.sub',nominee::text,true);
  set local role authenticated;
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposals(%L)',club),'42501');
  perform event_proposals_test.expect_error(format('select public.review_club_event_proposal(%L,1,''accept'')',restricted_plan),'42501');
  perform event_proposals_test.expect_error(format('select public.cancel_club_event_proposal(%L,1,''Suspended'')',restricted_plan),'42501');
  reset role;
  update public.clubs set status='archived' where id=club;
  set local role authenticated;
  perform event_proposals_test.expect_error(format('select * from public.get_club_event_proposal(%L)',restricted_plan),'42501');
  reset role;
  update public.clubs set status='active' where id=club;
  -- All new definer APIs are authenticated-only with fixed search paths.
  for r in select p.oid,p.proconfig,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('submit_club_event_proposal','edit_club_event_proposal',
      'review_club_event_proposal','cancel_club_event_proposal','get_club_event_proposals',
      'get_club_event_proposal','get_club_event_proposal_history') loop
    assert r.prosecdef and 'search_path=""'=any(r.proconfig);
    assert has_function_privilege('authenticated',r.oid,'EXECUTE');
    assert not has_function_privilege('anon',r.oid,'EXECUTE');
    assert not has_function_privilege('service_role',r.oid,'EXECUTE');
  end loop;
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='campuslink_private' and p.proname in ('can_read_event_proposal','lock_event_proposal',
      'validate_event_concept','read_event_proposals') loop
    assert not has_function_privilege('authenticated',r.oid,'EXECUTE');
    assert not has_function_privilege('anon',r.oid,'EXECUTE');
  end loop;
  assert strpos(pg_get_functiondef('campuslink_private.lock_event_proposal(uuid)'::regprocedure),'lock_club_for_membership')
    < strpos(pg_get_functiondef('campuslink_private.lock_event_proposal(uuid)'::regprocedure),'for update');
end;
$$;
set local role anon;
do $$ begin
  begin
    perform public.get_club_event_proposal(gen_random_uuid());
    raise exception 'Anonymous RPC unexpectedly executable';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
