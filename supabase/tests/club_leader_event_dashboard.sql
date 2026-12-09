-- Disposable local database only. No hosted execution.
begin;
do $$
declare l uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); t uuid:=gen_random_uuid();
  app uuid; c uuid; p uuid; r uuid; venue uuid; v bigint; e uuid; result uuid; row_data jsonb;
  request_id uuid; revised jsonb; appointment uuid; officer_plan uuid; pending_plan uuid;
  history_plan uuid; history_revision uuid; history_event uuid; leader_revision uuid;
  n integer; all_rows bigint; distinct_plans bigint; other_club uuid;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (l,'dashboard-leader@sd.taylors.edu.my',now()),
    (a,'dashboard-admin@sd.taylors.edu.my',now()),
    (s,'dashboard-student@sd.taylors.edu.my',now()),
    (t,'dashboard-other@sd.taylors.edu.my',now());
  insert into public.profiles(id,full_name) values(l,'Leader'),(a,'Administrator'),(s,'Officer'),(t,'Other student');
  insert into campuslink_private.platform_administrators(user_id) values(a);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(l,'Dashboard fixture','Local only','approved',a,now()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,l,'Dashboard fixture','Local only') returning id into c;
  perform set_config('request.jwt.claim.sub',l::text,true);
  p:=public.create_leader_event_plan(c,'Leader draft','Description','public','off_campus','open',0);
  set local role authenticated;
  select x into row_data from public.get_club_leader_event_dashboard(c) x;
  assert row_data->>'plan_id'=p::text and row_data->>'origin'='leader';
  assert not row_data ? 'proposer_id';
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'pending_approval'));
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'published') x
    where (x->>'submission_current')::boolean);
  reset role;
  v:=public.save_club_event_arrangements(p,1,'Draft schedule','Description','public','off_campus',
    now()+interval '30 days',now()+interval '30 days 2 hours',null,'External Hall',5,10,'open',0);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'drafts') x where x->>'title'='Draft schedule');
  e:=public.publish_off_campus_club_event(p,v);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=e::text);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'drafts'));
  -- The effective Event stays published even when its plan status is historical.
  assert (select x->>'title' from public.get_club_leader_event_dashboard(c,'published') x)='Draft schedule';
  p:=public.create_leader_event_plan(c,'Campus draft','Description','club','on_campus','open',0);
  perform set_config('request.jwt.claim.sub',a::text,true);
  venue:=public.save_club_event_venue(null,null,'Dashboard venue',20,true,'External verification','Fixture');
  perform set_config('request.jwt.claim.sub',l::text,true);
  v:=public.save_club_event_arrangements(p,1,'Campus schedule','Description','club','on_campus',
    now()+interval '40 days',now()+interval '40 days 2 hours',venue,null,5,10,'open',0);
  r:=public.submit_club_event_arrangements(p,v);
  select version into v from public.club_event_plans where id=p;
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'pending_approval') x where x->>'submitted_revision_id'=r::text);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'drafts') x where x->>'plan_id'=p::text);
  perform set_config('request.jwt.claim.sub',a::text,true);
  result:=public.review_club_event_arrangements(r,v,'rejected','Initial schedule rejected');
  assert result is not null; -- A review UUID is NOT evidence of publication.
  perform set_config('request.jwt.claim.sub',l::text,true);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention') x
    where x->>'initial_decision'='rejected' and x->>'event_id' is null);
  select version into v from public.club_event_plans where id=p;
  v:=public.save_club_event_arrangements(p,v,'Campus schedule','Description','club','on_campus',
    now()+interval '40 days',now()+interval '40 days 2 hours',venue,null,5,10,'open',0);
  r:=public.submit_club_event_arrangements(p,v);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'pending_approval') x where x->>'plan_id'=p::text);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention'));
  select version into v from public.club_event_plans where id=p;
  perform set_config('request.jwt.claim.sub',a::text,true);
  result:=public.review_club_event_arrangements(r,v,'changes_requested','Please adjust the schedule');
  perform set_config('request.jwt.claim.sub',l::text,true);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention') x
    where x->>'initial_decision'='changes_requested' and x->>'initial_reason'='Please adjust the schedule');
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'pending_approval'));
  select version into v from public.club_event_plans where id=p;
  v:=public.save_club_event_arrangements(p,v,'Revised campus schedule','Description','club','on_campus',
    now()+interval '41 days',now()+interval '41 days 2 hours',venue,null,5,10,'open',0);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'drafts') x where x->>'plan_id'=p::text);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention'));
  r:=public.submit_club_event_arrangements(p,v);
  select version into v from public.club_event_plans where id=p;
  perform set_config('request.jwt.claim.sub',a::text,true);
  e:=public.review_club_event_arrangements(r,v,'approved','Approved','External office confirmed',true);
  perform set_config('request.jwt.claim.sub',l::text,true);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=e::text);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'pending_approval'));
  assert (select count(*) from public.get_club_leader_event_dashboard(c,'published','CAMPUS'))=1;
  assert (select count(*) from public.get_club_leader_event_dashboard(c,'published','',1,1))=1;
  select version into v from public.club_events where id=e;
  revised:=public.revise_published_club_event(e,v,'Proposed private title','Description','club','on_campus',
    now()+interval '42 days',now()+interval '42 days 2 hours',venue,null,5,10,'open',0,'Move schedule');
  request_id:=(revised->>'request_id')::uuid;
  assert request_id is not null;
  select x into row_data from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=e::text;
  assert row_data->>'title'='Revised campus schedule'; -- Proposed title never becomes effective early.
  assert (row_data->>'revision_pending')::boolean;
  assert row_data->>'revision_state'='pending_approval';
  assert row_data->'pending_revision'->>'title'='Proposed private title';
  assert row_data->>'effective_revision_id'<>row_data->>'requested_revision_id';
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'pending_approval') x where x->>'plan_id'=p::text);
  select version into v from public.club_events where id=e;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.review_club_event_revision(request_id,v,'rejected','Keep approved schedule');
  perform set_config('request.jwt.claim.sub',l::text,true);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention') x
    where x->>'event_id'=e::text and x->>'revision_decision'='rejected');
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=e::text);
  -- Any later versioned lifecycle action makes this rejection historical.
  select version into v from public.club_events where id=e;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.freeze_club_event(e,v,'Freeze fixture','Temporarily frozen.');
  perform set_config('request.jwt.claim.sub',l::text,true);
  select x into row_data from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=e::text;
  assert row_data->>'effective_status'='frozen' and row_data->>'revision_state'='historical';
  assert not (row_data->>'revision_attention_current')::boolean;
  assert row_data->>'revision_decision'='rejected'; -- History retained, not active warning.
  select version into v from public.club_events where id=e;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.unfreeze_club_event(e,v,'Resume fixture','Event resumed.');
  perform set_config('request.jwt.claim.sub',l::text,true);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention'));
  -- Supersession and successful activation must not resurrect that rejection.
  for n in 1..2 loop
    select version into v from public.club_events where id=e;
    revised:=public.revise_published_club_event(e,v,'Revision attempt '||n,'Description','club','on_campus',
      now()+interval '43 days'+n*interval '1 day',now()+interval '43 days 2 hours'+n*interval '1 day',
      venue,null,5,10,'open',0,'Revised arrangements');
    request_id:=(revised->>'request_id')::uuid;
    assert exists(select 1 from public.get_club_leader_event_dashboard(c,'published') x
      where x->>'event_id'=e::text and (x->>'revision_pending')::boolean);
    assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention'));
    select version into v from public.club_events where id=e;
    perform set_config('request.jwt.claim.sub',a::text,true);
    if n=1 then
      perform public.review_club_event_revision(request_id,v,'changes_requested','Try another date');
    else
      perform public.review_club_event_revision(request_id,v,'approved','Approved revision','External office checked',true);
    end if;
    perform set_config('request.jwt.claim.sub',l::text,true);
    if n=1 then
      assert exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention') x
        where x->>'event_id'=e::text and x->>'revision_state'='changes_requested');
    else
      select x into row_data from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=e::text;
      assert row_data->>'title'='Revision attempt 2' and row_data->>'revision_state'='applied';
      assert not (row_data->>'revision_pending')::boolean and row_data->'pending_revision'='null'::jsonb;
      assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention'));
    end if;
  end loop;
  select version into v from public.club_events where id=e;
  perform public.cancel_published_club_event(e,v,'Cancel fixture','The fixture is cancelled.');
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'history') x where x->>'event_id'=e::text);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'needs_attention'));
  -- Accepted Officer concepts enter Drafts; pending concepts stay in Proposals.
  insert into public.club_membership_terms(club_id,student_id,started_at) values(c,s,now()-interval '1 day');
  appointment:=public.appoint_club_officer(c,s,'Basic Officer',false,false);
  perform set_config('request.jwt.claim.sub',s::text,true);
  perform public.respond_to_club_officer_appointment(appointment,'accept');
  officer_plan:=public.submit_club_event_proposal(c,'Officer concept','Description','public','off_campus','open',0);
  pending_plan:=public.submit_club_event_proposal(c,'Pending concept','Description','public','off_campus','open',0);
  perform set_config('request.jwt.claim.sub',l::text,true);
  perform public.review_club_event_proposal(officer_plan,1,'accept',null);
  assert exists(select 1 from public.get_club_leader_event_dashboard(c,'drafts') x
    where x->>'plan_id'=officer_plan::text and x->>'origin'='officer' and x->>'title'='Officer concept');
  -- Historical fixture inserts use only the disposable database owner. No
  -- server-clock edits, immutable-row updates, or hosted data manipulation.
  select leadership_revision into leader_revision from public.clubs where id=c;
  for n in 1..2 loop
    insert into public.club_event_plans(club_id,proposer_id,title,description,audience,campus_kind,
      registration_mode,status,closed_at,origin)
    values(c,l,'Historical fixture '||n,'Description','public','off_campus','open','published',clock_timestamp(),'leader')
    returning id into history_plan;
    insert into public.club_event_revisions(plan_id,revision_number,title,description,audience,campus_kind,
      external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
    values(history_plan,1,'Historical fixture '||n,'Description','public','off_campus','External Hall',
      now()-interval '2 hours',case when n=1 then now()-interval '1 hour' else now()+interval '1 hour' end,
      5,10,'open',l,l,leader_revision) returning id into history_revision;
    insert into public.club_events(plan_id,club_id,effective_revision_id,published_by)
      values(history_plan,c,history_revision,l) returning id into history_event;
    if n=1 then
      assert campuslink_private.event_participation_state(history_event,statement_timestamp())='completed';
      assert exists(select 1 from public.get_club_leader_event_dashboard(c,'history') x where x->>'event_id'=history_event::text);
    else
      assert campuslink_private.event_participation_state(history_event,statement_timestamp())='started';
      assert exists(select 1 from public.get_club_leader_event_dashboard(c,'published') x where x->>'event_id'=history_event::text);
    end if;
  end loop;
  set constraints all immediate;
  select count(*),count(distinct x->>'plan_id') into all_rows,distinct_plans
    from unnest(array['drafts','pending_approval','published','needs_attention','history']) tab
    cross join lateral public.get_club_leader_event_dashboard(c,tab) x;
  assert all_rows=distinct_plans and all_rows=5;
  assert not exists(select 1 from unnest(array['drafts','pending_approval','published','needs_attention','history']) tab
    cross join lateral public.get_club_leader_event_dashboard(c,tab) x where x->>'title' is null or x->>'plan_id'=pending_plan::text);
  assert (select x->>'plan_id' from public.get_club_leader_event_dashboard(c,'published','',1,0) x)
    is distinct from (select x->>'plan_id' from public.get_club_leader_event_dashboard(c,'published','',1,1) x);
  assert (select x->>'plan_id' from public.get_club_leader_event_dashboard(c,'published','',1,0) x)
    = (select x->>'plan_id' from public.get_club_leader_event_dashboard(c,'published','',1,0) x);
  assert not exists(select 1 from public.get_club_leader_event_dashboard(c,'published','unmatched title'));
  begin
    perform public.get_club_leader_event_dashboard(c,'unknown');
    raise exception 'Unknown category accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.get_club_leader_event_dashboard(c,'drafts','',51,0);
    raise exception 'Unbounded page accepted';
  exception when sqlstate '22023' then null; end;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(t,'Other dashboard','Other club','approved',a,now()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,t,'Other dashboard','Other club') returning id into other_club;
  begin
    perform public.get_club_leader_event_dashboard(other_club);
    raise exception 'Cross club private read succeeded';
  exception when insufficient_privilege then null; end;
  foreach row_data in array array['"suspended"'::jsonb,'"archived"'::jsonb] loop
    update public.clubs set status=row_data#>>'{}' where id=c;
    begin
      perform public.get_club_leader_event_dashboard(c);
      raise exception 'Inactive club dashboard read succeeded';
    exception when insufficient_privilege then null; end;
  end loop;
  update public.clubs set status='active' where id=c;
  -- No administrator bypass, Officer/ordinary student or former Leader access.
  foreach result in array array[a,s,t] loop
    perform set_config('request.jwt.claim.sub',result::text,true);
    set local role authenticated;
    begin
      perform public.get_club_leader_event_dashboard(c);
      raise exception 'Unauthorized dashboard read succeeded';
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
  perform set_config('request.jwt.claim.sub',l::text,true);
  update public.clubs set leader_id=null where id=c;
  begin
    perform public.get_club_leader_event_dashboard(c);
    raise exception 'Former Leader retained dashboard access';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
