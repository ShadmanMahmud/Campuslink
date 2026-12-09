-- Disposable local PostgreSQL fixtures only. Never run against live Supabase.
begin;
create schema moderation_test;
grant usage on schema moderation_test to authenticated;
create function moderation_test.denied(command text,expected text default '42501') returns void language plpgsql as $$
begin
  begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
  raise exception 'Expected % but succeeded: %',expected,command;
end;
$$;
create function moderation_test.fail_audit() returns trigger language plpgsql as $$
begin
  if current_setting('test.fail_moderation_audit',true)='true' then raise exception 'Local moderation audit failure'; end if;
  return new;
end;
$$;
create trigger moderation_test_audit_failure before insert on public.club_post_moderation_history
  for each row execute function moderation_test.fail_audit();
do $$
declare
  admin uuid:=gen_random_uuid(); leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid();
  member uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid(); nominee uuid:=gen_random_uuid();
  uid uuid; club uuid; app uuid; appointment uuid; pub uuid; priv uuid; off uuid; mine uuid;
  image uuid; path text; comment uuid; result jsonb; v bigint; command text; nomination uuid; revision uuid;
  pending uuid; rejected uuid; draft uuid; plan uuid; event uuid; cancelled_plan uuid; cancelled_event uuid; r uuid;
  submitted uuid; completed_plan uuid; completed_event uuid; venue uuid; snapshot public.club_events%rowtype;
  old_count bigint; record record;
begin
  foreach uid in array array[admin,leader,officer,member,stranger,unverified,nominee] loop
    insert into auth.users values(uid,uid::text||'@sd.taylors.edu.my',case when uid<>unverified then clock_timestamp() end);
    insert into public.profiles(id,full_name,student_id) values(uid,'Moderation display name','PRIVATE-STUDENT-ID');
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin),(unverified);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Moderation club','Local fixture','approved',admin,clock_timestamp()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description) values(app,leader,'Moderation club','Local fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,officer,clock_timestamp()-interval '1 day'),(club,member,clock_timestamp()-interval '1 day');
  perform set_config('request.jwt.claim.sub',leader::text,true); set local role authenticated;
  appointment:=public.appoint_club_officer(club,officer,'Secretary',false,false);
  perform set_config('request.jwt.claim.sub',officer::text,true); perform public.respond_to_club_officer_appointment(appointment,'accept');
  mine:=public.create_club_post(club,'Officer authored','Officer-only confidential body','officers');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  pub:=public.create_club_post(club,'Public announcement','Public body','public');
  priv:=public.create_club_post(club,'Club announcement','Club confidential body','club');
  select image_id,reserved.path into image,path from public.reserve_club_post_image(club,'image/png') reserved;
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('club-post-images',path,'{"mimetype":"image/png","size":1024}');
  off:=public.create_club_post_with_images(club,'Officer announcement','Secret image body','officers',array[image]);
  comment:=public.comment_on_club_post(off,'Private officer comment');
  perform public.like_club_post(off);

  -- Non-admin and unverified-admin denial for every new public API.
  foreach uid in array array[leader,officer,member,stranger,unverified] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    foreach command in array array[
      format('select public.moderate_club_post(%L,1,true,''Reason'')',off),
      'select * from public.get_admin_club_posts()',format('select public.get_admin_club_post(%L)',off),
      format('select * from public.get_admin_club_post_comments(%L)',off),format('select * from public.get_club_post_moderation_history(%L)',off),
      'select * from public.get_admin_club_events()',format('select public.get_admin_club_event_plan(%L)',gen_random_uuid()),
      format('select * from public.get_admin_club_event_revisions(%L)',gen_random_uuid()),format('select * from public.get_admin_club_event_audit(%L)',gen_random_uuid())
    ] loop perform moderation_test.denied(command); end loop;
  end loop;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=4 from public.get_admin_club_posts(club));
  assert public.get_admin_club_post(off)->>'body'='Secret image body';
  assert (select count(*)=1 from public.get_admin_club_post_comments(off));
  assert not exists(select 1 from public.get_club_post(off)); -- no audience role grant
  assert not exists(select 1 from public.get_club_posts_feed(club) p where p.post_id=off);
  perform moderation_test.denied(format('select public.create_club_post(%L,''Denied'',''Body'',''public'')',club));
  reset role;
  assert not campuslink_private.has_club_management_permission(club,admin,'manage_members',clock_timestamp());
  assert not campuslink_private.has_club_management_permission(club,admin,'manage_invitations',clock_timestamp());
  assert not campuslink_private.has_club_management_permission(club,admin,'post_public',clock_timestamp());
  set local role authenticated;
  perform set_config('storage.operation','object.get_authenticated_info',true);
  assert public.club_post_image_access(path,'read');
  assert exists(select 1 from storage.objects s where s.name=path);
  perform set_config('storage.operation','object.get_authenticated',true);
  assert exists(select 1 from storage.objects s where s.name=path);
  foreach command in array array['object.list','object.sign','object.get_signed','object.sign_many'] loop
    perform set_config('storage.operation',command,true); assert not exists(select 1 from storage.objects s where s.name=path);
  end loop;

  -- Archive hides content and metadata from every ordinary role, even author.
  result:=public.moderate_club_post(off,1,true,'Confidentiality review'); assert (result->>'version')::bigint=2;
  perform moderation_test.denied(format('select public.moderate_club_post(%L,1,false,''Stale'')',off),'PT409');
  foreach uid in array array[leader,officer,member,stranger] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    assert not exists(select 1 from public.get_club_post(off));
    assert not exists(select 1 from public.get_club_posts_feed(club) p where p.post_id=off);
    assert not exists(select 1 from public.search_club_posts_feed(club,'Officer announcement') p where p.post_id=off);
    assert not exists(select 1 from public.get_public_club_posts() p where p.post_id=off);
    assert not exists(select 1 from public.get_club_post_images(array[off]));
    assert not exists(select 1 from public.get_club_post_actions(array[off]));
    assert not exists(select 1 from public.get_club_comment_actions(array[comment]));
    assert not exists(select 1 from public.get_club_post_engagement(off));
    assert not exists(select 1 from public.get_club_post_comments(off));
    assert not exists(select 1 from public.get_my_club_authored_posts(club) p where p.post_id=off);
    assert not public.club_post_image_access(path,'read');
    perform set_config('storage.operation','object.get_authenticated_info',true);
    assert not exists(select 1 from storage.objects s where s.name=path);
    perform moderation_test.denied(format('select public.like_club_post(%L)',off));
    perform moderation_test.denied(format('select public.unlike_club_post(%L)',off));
    perform moderation_test.denied(format('select public.comment_on_club_post(%L,''Denied'')',off));
    perform moderation_test.denied(format('select public.delete_club_post_comment(%L)',comment));
    perform moderation_test.denied(format('select public.delete_club_post(%L)',off));
    perform moderation_test.denied(format('select public.edit_club_post(%L,2,''Denied'',''Body'',''public'')',off));
  end loop;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.get_admin_club_post(off)->>'body'='Secret image body';
  assert (select count(*)=1 from public.get_admin_club_posts(club,'archived'));
  assert (select count(*)=1 from public.get_club_post_moderation_history(off));
  assert public.club_post_image_access(path,'read');
  -- Late audit failure rolls back state and version, not just audit insertion.
  perform set_config('test.fail_moderation_audit','true',true);
  perform moderation_test.denied(format('select public.moderate_club_post(%L,2,false,''Restore'')',off),'P0001');
  perform set_config('test.fail_moderation_audit','false',true);
  assert (public.get_admin_club_post(off)->>'is_archived')::boolean;
  assert (public.get_admin_club_post(off)->>'version')::bigint=2;
  assert (select count(*)=1 from public.get_club_post_moderation_history(off));
  perform public.moderate_club_post(off,2,false,'Restore original audience');
  perform set_config('request.jwt.claim.sub',stranger::text,true); assert not exists(select 1 from public.get_club_post(off));
  perform set_config('request.jwt.claim.sub',member::text,true); assert not exists(select 1 from public.get_club_post(off));
  assert (select count(*)=1 from public.get_club_post(priv));
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert (select visibility='officers' from public.get_club_post(off));
  assert (select count(*)=1 from public.get_club_post_comments(off));
  assert public.club_post_image_access(path,'read');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.moderate_club_post(pub,1,true,'Public archive');
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  assert not exists(select 1 from public.get_public_club_posts() p where p.post_id=pub);
  assert not exists(select 1 from public.search_club_posts_feed(club,'Public announcement'));
  perform set_config('request.jwt.claim.sub',admin::text,true); perform public.moderate_club_post(pub,2,false,'Public restore');
  perform public.moderate_club_post(priv,1,true,'Member archive'); perform public.moderate_club_post(priv,2,false,'Member restore');
  perform set_config('request.jwt.claim.sub',stranger::text,true); assert not exists(select 1 from public.get_club_post(priv));
  perform set_config('request.jwt.claim.sub',member::text,true); assert (select count(*)=1 from public.get_club_post(priv));

  -- Private Event plans/drafts/revisions: administrators inspect without roles.
  perform set_config('request.jwt.claim.sub',officer::text,true);
  pending:=public.submit_club_event_proposal(club,'Private pending proposal','Secret concept','officers','off_campus','open',0);
  rejected:=public.submit_club_event_proposal(club,'Rejected proposal','Secret rejected concept','club','off_campus','open',0);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.review_club_event_proposal(rejected,1,'reject','Leader rejection reason');
  draft:=public.create_leader_event_plan(club,'Draft arrangements','Draft body','officers','off_campus','open',0);
  v:=public.save_club_event_arrangements(draft,1,'Draft arrangements','Draft confidential text','officers','off_campus',
    clock_timestamp()+interval '1 day',clock_timestamp()+interval '2 days',null,'Outside',1,10,'open',0);
  plan:=public.create_leader_event_plan(club,'Published private Event','Private published body','officers','off_campus','open',0);
  v:=public.save_club_event_arrangements(plan,1,'Published private Event','Private published body','officers','off_campus',
    clock_timestamp()+interval '1 day',clock_timestamp()+interval '2 days',null,'Outside',1,10,'open',0);
  event:=public.publish_off_campus_club_event(plan,v);
  cancelled_plan:=public.create_leader_event_plan(club,'Cancelled Event','Body','public','off_campus','open',0);
  v:=public.save_club_event_arrangements(cancelled_plan,1,'Cancelled Event','Body','public','off_campus',
    clock_timestamp()+interval '1 day',clock_timestamp()+interval '2 days',null,'Outside',1,10,'open',0);
  cancelled_event:=public.publish_off_campus_club_event(cancelled_plan,v);
  perform public.cancel_published_club_event(cancelled_event,1,'Leader cancellation');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=5 from public.get_admin_club_events(club));
  assert (select count(*)=1 from public.get_admin_club_events(club,'pending_concept'));
  assert (select count(*)=1 from public.get_admin_club_events(club,'rejected'));
  assert (select count(*)=1 from public.get_admin_club_events(club,'cancelled'));
  assert public.get_admin_club_event_plan(pending)->'plan'->>'description'='Secret concept';
  assert public.get_admin_club_event_plan(draft)->'draft'->>'description'='Draft confidential text';
  assert (select count(*)=1 from public.get_admin_club_event_revisions(plan));
  assert exists(select 1 from public.get_admin_club_event_audit(plan));
  perform moderation_test.denied(format('select * from public.get_club_event_proposal(%L)',pending));
  perform moderation_test.denied(format('select public.review_club_event_proposal(%L,1,''accept'',''Admin cannot act as Leader'')',pending));
  perform public.freeze_club_event(event,1,'Administrator freeze');
  assert (select count(*)=1 from public.get_admin_club_events(club,'frozen'));
  assert public.get_admin_club_event_plan(plan)->>'effective_status'='frozen';
  assert not (public.get_admin_club_event_plan(plan)::text like '%PRIVATE-STUDENT-ID%');
  assert (select count(*)=1 from public.get_admin_club_events(club,null,'PUBLISHED PRIVATE',1,0));
  perform moderation_test.denied('select * from public.get_admin_club_posts(null,''all'','''',51,0)','22023');
  perform moderation_test.denied('select * from public.get_admin_club_events(null,null,'''',20,-1)','22023');

  -- Submitted university arrangements and historical revisions are inspectable.
  venue:=public.save_club_event_venue(null,null,'Moderation Hall',50,true,null,'Local fixture');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  submitted:=public.create_leader_event_plan(club,'Submitted university Event','Private arrangements','officers','on_campus','open',0);
  v:=public.save_club_event_arrangements(submitted,1,'Submitted university Event','Private arrangements','officers','on_campus',
    clock_timestamp()+interval '3 days',clock_timestamp()+interval '4 days',venue,null,1,10,'open',0);
  r:=public.submit_club_event_arrangements(submitted,v); v:=v+1;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=1 from public.get_admin_club_event_revisions(submitted));
  perform public.review_club_event_arrangements(r,v,'changes_requested','Revise title');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  v:=public.save_club_event_arrangements(submitted,v+1,'Resubmitted Event','New private arrangements','officers','on_campus',
    clock_timestamp()+interval '3 days',clock_timestamp()+interval '4 days',venue,null,1,10,'open',0);
  r:=public.submit_club_event_arrangements(submitted,v);
  completed_plan:=public.create_leader_event_plan(club,'Completed Event','Historical private body','officers','off_campus','open',0);
  v:=public.save_club_event_arrangements(completed_plan,1,'Completed Event','Historical private body','officers','off_campus',
    clock_timestamp()+interval '1 day',clock_timestamp()+interval '2 days',null,'Outside',1,10,'open',0);
  completed_event:=public.publish_off_campus_club_event(completed_plan,v);
  reset role;
  select * into snapshot from public.club_events where id=completed_event;
  perform 1 from public.clubs where id=club for update; perform 1 from public.club_events where id=completed_event for update;
  perform campuslink_private.maintain_event_locked(completed_event,clock_timestamp()+interval '3 days');
  set local role authenticated; perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=1 from public.get_admin_club_events(club,'completed'));
  assert (select count(*)=2 from public.get_admin_club_event_revisions(submitted));
  assert (select count(*)=1 from public.get_admin_club_event_revisions(submitted,1,1));
  assert exists(select 1 from public.get_admin_club_event_revisions(submitted) h where h->'review'->>'decision'='changes_requested');
  select count(*) into old_count from public.get_admin_club_events(club);

  -- Inactive club hides all ordinary reads/actions, regardless of authorship.
  perform public.change_club_status(club,'active','suspended','Review','Club activity suspended');
  foreach uid in array array[leader,officer,member,stranger] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    assert not exists(select 1 from public.get_club_posts_feed(club));
    assert not exists(select 1 from public.search_club_posts_feed(club));
    assert not exists(select 1 from public.get_club_post(off));
    assert not exists(select 1 from public.get_my_club_authored_posts(club));
    assert not public.get_my_club_post_tools(club);
    assert not public.club_post_image_access(path,'read');
    assert not exists(select 1 from public.get_club_post_comments(off));
    assert not exists(select 1 from public.get_club_post_engagement(off));
    perform moderation_test.denied(format('select public.delete_club_post(%L)',mine));
  end loop;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=4 from public.get_admin_club_posts(club));
  assert (select count(*)=old_count from public.get_admin_club_events(club));
  assert public.club_post_image_access(path,'read');
  perform public.moderate_club_post(pub,3,true,'Moderate during suspension');
  perform public.moderate_club_post(pub,4,false,'Restore announcement, not club activity');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert not exists(select 1 from public.get_club_post(pub));
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.change_club_status(club,'suspended','active','Restore',null);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert (select count(*)=1 from public.get_club_post(pub));
  perform set_config('request.jwt.claim.sub',admin::text,true);

  -- Vacancy publishing is narrow: accepted Officers post, not manage members.
  reset role; select leadership_revision into revision from public.clubs where id=club; set local role authenticated;
  nomination:=public.nominate_club_leader(club,revision,nominee,'Nomination','External authorization');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  r:=public.create_club_post(club,'Vacancy announcement','Officer publication remains valid','public');
  perform public.edit_club_post(r,1,'Edited vacancy announcement','Body','public');
  reset role;
  assert campuslink_private.has_club_management_permission(club,officer,'post_public',clock_timestamp());
  assert not campuslink_private.has_club_management_permission(club,officer,'manage_members',clock_timestamp());
  assert not campuslink_private.has_club_management_permission(club,officer,'manage_invitations',clock_timestamp());
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',stranger::text,true); assert (select count(*)=1 from public.get_club_post(r));
  perform set_config('request.jwt.claim.sub',officer::text,true); assert public.delete_club_post(r);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.change_club_status(club,'active','archived','Archive club','Club archived');
  assert public.get_admin_club_post(mine)->>'body'='Officer-only confidential body';
  assert public.club_post_image_access(path,'read');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert not exists(select 1 from public.get_club_post(mine));
  assert not exists(select 1 from public.get_my_club_authored_posts(club));
  perform moderation_test.denied(format('select public.create_club_post(%L,''No'',''Body'',''public'')',club),'PT422');
  perform moderation_test.denied('select * from public.club_post_moderation_history');
  perform moderation_test.denied('select * from public.club_posts');
  perform moderation_test.denied('select * from public.club_event_plans');
  reset role;
  perform moderation_test.denied('update public.club_post_moderation_history set reason=''Rewrite''','23514');
  perform moderation_test.denied('delete from public.club_post_moderation_history','23514');
  -- Revocation takes effect without changing memberships or granting anything.
  delete from campuslink_private.platform_administrators where user_id=admin;
  perform set_config('request.jwt.claim.sub',admin::text,true); set local role authenticated;
  perform moderation_test.denied(format('select public.get_admin_club_post(%L)',off));
  assert not public.club_post_image_access(path,'read');
  reset role;
  for record in select p.oid,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('moderate_club_post','get_admin_club_posts','get_admin_club_post',
      'get_admin_club_post_comments','get_club_post_moderation_history','get_admin_club_events','get_admin_club_event_plan',
      'get_admin_club_event_revisions','get_admin_club_event_audit') loop
    assert record.prosecdef and 'search_path=""'=any(record.proconfig);
    assert has_function_privilege('authenticated',record.oid,'EXECUTE');
    assert not has_function_privilege('anon',record.oid,'EXECUTE');
    assert not has_function_privilege('service_role',record.oid,'EXECUTE');
  end loop;
end;
$$;
rollback;
