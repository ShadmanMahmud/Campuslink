-- Disposable local fixtures only. Never hosted.
begin;
do $$
declare leader uuid:=gen_random_uuid();student uuid:=gen_random_uuid();admin uuid:=gen_random_uuid();
 app uuid;club uuid;venue uuid;plan uuid;other_plan uuid;revision uuid;private_revision uuid:=gen_random_uuid();
 null_name_revision uuid;foreign_club uuid;foreign_plan uuid;foreign_revision uuid:=gen_random_uuid();
 approved_plan uuid;approved_revision uuid;actor uuid;wire jsonb;v bigint;
 t timestamptz:=now()+interval '60 days';
begin
 insert into auth.users(id,email,email_confirmed_at) values
 (leader,'review-name-leader@sd.taylors.edu.my',now()),(student,'review-name-student@sd.taylors.edu.my',now()),(admin,'review-name-admin@sd.taylors.edu.my',now());
 insert into public.profiles(id,full_name) values(leader,'Leader'),(student,'Student'),(admin,'Admin');
 insert into campuslink_private.platform_administrators(user_id) values(admin);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
 values(leader,'Review names fixture','Private fixture','approved',admin,now()) returning id into app;
 insert into public.clubs(application_id,leader_id,name,description) values(app,leader,'Review names fixture','Private fixture') returning id into club;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 venue:=public.save_club_event_venue(null,null,'Historical Disabled Room',100,true,null,'Register fixture');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 plan:=public.create_leader_event_plan(club,'Private plan','Private text','officers','on_campus','open',0);
 other_plan:=public.create_leader_event_plan(club,'Unrelated plan','Private text','officers','on_campus','open',0);
 v:=public.save_club_event_arrangements(plan,1,'Private plan','Private text','officers','on_campus',t,t+interval '1 hour',venue,null,20,50,'open',0);
 revision:=public.submit_club_event_arrangements(plan,v);
 select version into v from public.club_event_plans where id=plan;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.review_club_event_arrangements(revision,v,'changes_requested','Please revise',null,false,venue,t+interval '1 day',t+interval '1 day 1 hour');
 perform public.save_club_event_venue(venue,1,'Historical Disabled Room',100,false,null,'Disable fixture');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 set local role authenticated;
 assert exists(select 1 from public.get_club_event_review_venue_names(plan,array[revision]) x where x.venue_name='Historical Disabled Room');
 assert not exists(select 1 from public.get_club_event_venues(false) x where x.venue_id=venue);
 assert not exists(select 1 from public.get_club_event_review_venue_names(other_plan,array[revision]));
 begin perform public.get_club_event_review_venue_names(plan,array_fill(revision,array[51]));raise exception 'Oversized request';exception when invalid_parameter_value then null;end;
 reset role;
 if to_regprocedure('public.get_club_event_review_display(uuid[])') is not null then
   create temporary table review_display_contracts(payload jsonb);
   -- Future private schema additions must not change the response allowlist.
   alter table public.club_event_revisions add column future_private_probe text default 'DO NOT EXPOSE';
   alter table public.club_event_reviews add column future_private_probe text default 'DO NOT EXPOSE';
   perform set_config('request.jwt.claim.sub',leader::text,true);
   set local role authenticated;
   assert exists(select 1 from public.get_club_event_review_display(array[revision]) x
     where x->>'reviewer_name'='Admin' and x->>'alternative_venue_name'='Historical Disabled Room'
       and x->'review'->>'reason'='Please revise' and x->'review'->>'reviewer_id' is null);
   reset role;
   select x into strict wire from public.get_club_event_review_display(array[revision]) x;
   insert into review_display_contracts values(wire);
   assert (select array_agg(k order by k) from jsonb_object_keys(wire) k)=
     array['alternative_venue_name','club_name','original_venue_name','review','reviewer_name','revision'];
   assert (select array_agg(k order by k) from jsonb_object_keys(wire->'revision') k)=
     array['audience','base_revision_id','campus_kind','capacity','description','ends_at','expected_attendance','external_location','fee_myr','id','plan_id','registration_mode','requested_venue','revision_number','starts_at','submitted_at','title','venue_id'];
   assert (select array_agg(k order by k) from jsonb_object_keys(wire->'review') k)=
     array['alternative_ends_at','alternative_starts_at','alternative_venue_id','decision','reason','reviewed_at','reviewer_name_snapshot','revision_id'];
   assert not exists(select 1 from public.get_club_event_review_display('{}'::uuid[]));
   begin perform public.get_club_event_review_display(null);raise exception 'Null array';exception when invalid_parameter_value then null;end;
   begin perform public.get_club_event_review_display(array[null::uuid]);raise exception 'Null ID';exception when invalid_parameter_value then null;end;
   begin perform public.get_club_event_review_display(array_fill(revision,array[51]));raise exception 'Oversized display batch';exception when invalid_parameter_value then null;end;
   begin perform public.get_club_event_review_display(array[[revision]]);raise exception 'Multidimensional array';exception when invalid_parameter_value then null;end;
   assert (select count(*)=1 from public.get_club_event_review_display(array[revision,revision]));
   assert (select reviewer_id=admin and reviewer_name_snapshot='Admin' from public.club_event_reviews where revision_id=revision),
     'Review identity must come from deciding administrator, not Leader/proposer';
   perform set_config('request.jwt.claim.sub',admin::text,true);
   set local role authenticated;
   assert exists(select 1 from public.get_club_event_review_display(array[revision]));
   reset role;
   -- A private revision is not an official submission merely because an
   -- administrator knows its UUID. Mixed batches fail closed as well.
   insert into public.club_event_revisions select (jsonb_populate_record(null::public.club_event_revisions,
     to_jsonb(r)||jsonb_build_object('id',private_revision,'plan_id',other_plan))).*
     from public.club_event_revisions r where r.id=revision;
   set local role authenticated;
   begin perform public.get_club_event_review_display(array[revision,private_revision]);raise exception 'Private administrator inspection';exception when insufficient_privilege then null;end;
   reset role;
   -- Even a platform administrator who also leads the club cannot use this
   -- particular display RPC to inspect an unsubmitted private revision.
   insert into campuslink_private.platform_administrators(user_id) values(leader);
   perform set_config('request.jwt.claim.sub',leader::text,true);
   set local role authenticated;
   begin perform public.get_club_event_review_display(array[private_revision]);raise exception 'Dual-role private inspection';exception when insufficient_privilege then null;end;
   reset role;
   delete from campuslink_private.platform_administrators where user_id=leader;
   perform set_config('request.jwt.claim.sub',leader::text,true);
   set local role authenticated;
   assert (select x->'review'='null'::jsonb from public.get_club_event_review_display(array[private_revision]) x);
   reset role;
   insert into review_display_contracts select x from public.get_club_event_review_display(array[private_revision]) x;
   -- Another verified Leader must not retrieve this club's records, including
   -- a mixed batch containing their own authorized revision.
   perform set_config('request.jwt.claim.sub',leader::text,true);
   perform public.set_club_membership_settings(club,'open',null,0);
   perform set_config('request.jwt.claim.sub',student::text,true);
   perform public.join_open_club(club);
   set local role authenticated;
   begin perform public.get_club_event_review_display(array[revision]);raise exception 'Ordinary member display access';exception when insufficient_privilege then null;end;
   reset role;
   insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
     values(student,'Other names fixture','Private other fixture','approved',admin,now()) returning id into app;
   insert into public.clubs(application_id,leader_id,name,description) values(app,student,'Other names fixture','Private other fixture') returning id into foreign_club;
   perform set_config('request.jwt.claim.sub',student::text,true);
   foreign_plan:=public.create_leader_event_plan(foreign_club,'Other private plan','Other private body','public','on_campus','open',0);
   insert into public.club_event_revisions select (jsonb_populate_record(null::public.club_event_revisions,
     to_jsonb(r)||jsonb_build_object('id',foreign_revision,'plan_id',foreign_plan,'submitted_by',student,'leader_id_snapshot',student))).*
     from public.club_event_revisions r where r.id=revision;
   set local role authenticated;
   assert exists(select 1 from public.get_club_event_review_display(array[foreign_revision]));
   begin perform public.get_club_event_review_display(array[foreign_revision,revision]);raise exception 'Mixed other-Leader display access';exception when insufficient_privilege then null;end;
   begin perform public.get_club_event_review_display(array[revision]);raise exception 'Student display access';exception when insufficient_privilege then null;end;
   reset role;
   perform set_config('request.jwt.claim.sub',leader::text,true);
   update auth.users set email_confirmed_at=null where id=leader;
   set local role authenticated;
   begin perform public.get_club_event_review_display(array[revision]);raise exception 'Unverified display access';exception when insufficient_privilege then null;end;
   reset role;
   update auth.users set email_confirmed_at=now() where id=leader;
   update auth.users set email='leader@example.com' where id=leader;
   set local role authenticated;
   begin perform public.get_club_event_review_display(array[revision]);raise exception 'Non-Taylors display access';exception when insufficient_privilege then null;end;
   reset role;
   update auth.users set email='review-name-leader@sd.taylors.edu.my' where id=leader;
   perform set_config('request.jwt.claim.sub','',true);
   set local role authenticated;
   begin perform public.get_club_event_review_display('{}'::uuid[]);raise exception 'Unauthenticated empty display access';exception when insufficient_privilege then null;end;
   reset role;
   assert not has_function_privilege('anon','public.get_club_event_review_display(uuid[])','EXECUTE');
   -- Produce a new genuine official review with no available name snapshot.
   -- Neither the earlier snapshot nor either historical reviewer ID is edited.
   -- The venue is disabled; enable only the disposable fixture for submission.
   perform set_config('request.jwt.claim.sub',admin::text,true);
   perform public.save_club_event_venue(venue,2,'Historical Disabled Room',100,true,null,'Reenable fixture');
   perform set_config('request.jwt.claim.sub',leader::text,true);
   v:=public.save_club_event_arrangements(other_plan,1,'Another review','Body','public','on_campus',t,t+interval '1 hour',venue,null,20,50,'open',0);
   null_name_revision:=public.submit_club_event_arrangements(other_plan,v);
   select version into v from public.club_event_plans where id=other_plan;
   perform set_config('request.jwt.claim.sub',admin::text,true);
   update public.profiles set full_name=null where id=admin;
   perform public.review_club_event_arrangements(null_name_revision,v,'changes_requested','Another reason');
   assert (select reviewer_id=admin and reviewer_name_snapshot is null from public.club_event_reviews where revision_id=null_name_revision);
   assert (select x->>'reviewer_name'='University Administrator' from public.get_club_event_review_display(array[null_name_revision]) x);
   insert into review_display_contracts select x from public.get_club_event_review_display(array[null_name_revision]) x;
   update public.profiles set full_name='Admin' where id=admin;
   -- A real approved review has non-null verification metadata in storage.
   -- Neither the Leader nor the administrator receives it from this display RPC.
   perform set_config('request.jwt.claim.sub',leader::text,true);
   approved_plan:=public.create_leader_event_plan(club,'Approved privacy fixture','Body','public','on_campus','open',0);
   v:=public.save_club_event_arrangements(approved_plan,1,'Approved privacy fixture','Body','public','on_campus',
     t+interval '7 days',t+interval '7 days 1 hour',venue,null,20,50,'open',0);
   approved_revision:=public.submit_club_event_arrangements(approved_plan,v);
   select version into v from public.club_event_plans where id=approved_plan;
   perform set_config('request.jwt.claim.sub',admin::text,true);
   perform public.review_club_event_arrangements(approved_revision,v,'approved','Approved fixture','INTERNAL UNIVERSITY REFERENCE',true);
   assert (select availability_checked_at is not null and availability_reference='INTERNAL UNIVERSITY REFERENCE'
     from public.club_event_reviews where revision_id=approved_revision);
   foreach actor in array array[leader,admin] loop
     perform set_config('request.jwt.claim.sub',actor::text,true);
     set local role authenticated;
     select x into strict wire from public.get_club_event_review_display(array[approved_revision]) x;
     assert wire->'review'->>'decision'='approved';
     assert not (wire->'review' ? 'availability_checked_at');
     assert not (wire->'review' ? 'availability_reference');
     assert strpos(wire::text,'INTERNAL UNIVERSITY REFERENCE')=0;
     reset role;
   end loop;
   insert into review_display_contracts values(wire);
 end if;
 perform set_config('request.jwt.claim.sub',student::text,true);
 set local role authenticated;
 begin perform public.get_club_event_review_venue_names(plan,array[revision]);raise exception 'Student access';exception when insufficient_privilege then null;end;
 reset role;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 set local role authenticated;
 begin perform public.get_club_event_review_venue_names(plan,array[revision]);raise exception 'Admin not Leader access';exception when insufficient_privilege then null;end;
 reset role;
 update public.clubs set status='suspended' where id=club;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 set local role authenticated;
 begin perform public.get_club_event_review_venue_names(plan,array[revision]);raise exception 'Inactive club access';exception when insufficient_privilege then null;end;
 if to_regprocedure('public.get_club_event_review_display(uuid[])') is not null then
   begin perform public.get_club_event_review_display(array[revision]);raise exception 'Inactive display access';exception when insufficient_privilege then null;end;
 end if;
 reset role;
end $$;
rollback;
