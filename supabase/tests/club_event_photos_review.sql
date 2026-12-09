-- Local disposable PostgreSQL/WASM fixtures. Never execute on hosted Supabase.
-- Enable with CAMPUSLINK_TEST_EVENT_PHOTOS=1 in run_club_home.cjs.
begin;
create schema event_photo_review_test;
grant usage on schema event_photo_review_test to authenticated;
create function event_photo_review_test.expect_error(command text, expected text) returns void language plpgsql as $$ begin
 begin execute command; exception when others then if sqlstate=expected then return; end if; raise; end;
 raise exception 'Expected %, succeeded: %',expected,command;
end $$;
create function event_photo_review_test.upload(p uuid,mime text default 'image/jpeg') returns uuid language plpgsql as $$
declare x record;
begin
 select * into x from public.reserve_club_event_image(p,mime);
 insert into storage.objects(bucket_id,name,metadata) values('club-event-images',x.path,jsonb_build_object('mimetype',mime,'size',100));
 return x.image_id;
end $$;
create function event_photo_review_test.save(p uuid,v bigint,ids uuid[],campus text default 'off_campus',audience text default 'public',venue uuid default null,request text default null) returns bigint language sql as $$
 select public.save_club_event_arrangements_media(p,v,'Photo fixture','Body',audience,campus,slot.starts_at,slot.starts_at+interval '2 hours',venue,
 case when campus='off_campus' then 'External Hall' else null end,5,10,'open',0,request,ids)
 from (select (date_trunc('day',now() at time zone 'Asia/Kuala_Lumpur')+interval '30 days 10 hours')
   at time zone 'Asia/Kuala_Lumpur' as starts_at) slot
$$;
create function event_photo_review_test.revise(eid uuid,v bigint,ids uuid[]) returns jsonb language plpgsql as $$
declare r public.club_event_revisions;
begin
 select x.* into strict r from public.club_event_revisions x join public.club_events e on e.effective_revision_id=x.id where e.id=eid;
 return public.revise_published_club_event_media(eid,v,r.title,r.description,r.audience,r.campus_kind,r.starts_at,r.ends_at,r.venue_id,r.external_location,r.expected_attendance,r.capacity,r.registration_mode,r.fee_myr,'Photo-only revision',ids);
end $$;
do $$
declare leader uuid:=gen_random_uuid(); student uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid();
 app uuid; club uuid; p uuid; p2 uuid; p3 uuid; e uuid; e2 uuid; e3 uuid; a uuid; b uuid; c uuid; x uuid; y uuid; bad uuid; retired uuid; staged uuid;
 r uuid; r2 uuid; pending uuid; venue uuid; v bigint; count_a bigint; count_r bigint; snapshot jsonb; result jsonb; ids uuid[]; before_deadline timestamptz; f record;
begin
 insert into auth.users(id,email,email_confirmed_at) values(leader,'photo-leader@sd.taylors.edu.my',now()),(student,'photo-student@sd.taylors.edu.my',now()),(stranger,'photo-outsider@sd.taylors.edu.my',now()),(admin,'photo-admin@sd.taylors.edu.my',now()),(unverified,'photo-unverified@sd.taylors.edu.my',null);
 insert into public.profiles(id,full_name) values(leader,'Photo Leader'),(student,'Member'),(stranger,'Visitor'),(admin,'Administrator');
 insert into campuslink_private.platform_administrators(user_id) values(admin),(unverified);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) values(leader,'Photo review','Local disposable fixture','approved',admin,now()) returning id into app;
 insert into public.clubs(application_id,leader_id,name,description) values(app,leader,'Photo review','Local disposable fixture') returning id into club;
 assert exists(select 1 from storage.buckets where id='club-event-images' and not public and file_size_limit=5242880 and allowed_mime_types=array['image/jpeg','image/png','image/webp']);
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p:=public.create_leader_event_plan(club,'Photo fixture','Body','public','off_campus','open',0);
 a:=event_photo_review_test.upload(p);b:=event_photo_review_test.upload(p,'image/png');c:=event_photo_review_test.upload(p,'image/webp');
 select count(*) into count_a from public.club_event_audit where plan_id=p;
 v:=event_photo_review_test.save(p,1,array[a,b]);
 assert v=2;
 assert (select count(*) from public.club_event_audit where plan_id=p and action='arrangements_saved')=1;
 assert (select after_data->>'version'='2' and after_data->'photo_ids'=to_jsonb(array[a,b]) from public.club_event_audit where plan_id=p and action='arrangements_saved');
 select to_jsonb(d) into snapshot from public.club_event_arrangement_drafts d where plan_id=p;
 assert event_photo_review_test.save(p,v,array[a,b])=v;
 assert public.save_club_event_draft_photos(p,v,array[a,b])=v;
 assert (select to_jsonb(d) from public.club_event_arrangement_drafts d where plan_id=p)=snapshot;
 assert (select count(*) from public.club_event_audit where plan_id=p)=count_a+1;
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,1,%L::uuid[])',p,array[a,b]),'PT409');
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[a,a]),'22023');
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,null)',p),'22023');
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[a,null::uuid]),'22023');
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[a,b,c,gen_random_uuid(),gen_random_uuid(),gen_random_uuid()]),'22023');
 p2:=public.create_leader_event_plan(club,'Photo fixture','Body','public','on_campus','open',0);
 x:=event_photo_review_test.upload(p2);
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[x]),'PT422');
 select image_id into bad from public.reserve_club_event_image(p,'image/jpeg');
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[bad]),'PT422');
 insert into storage.objects(bucket_id,name,metadata) select 'club-event-images',path,'{"mimetype":"image/jpeg","size":5242881}'::jsonb from public.club_event_images where id=bad;
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[bad]),'PT422');
 update storage.objects set metadata='{"mimetype":"image/jpeg","size":"invalid"}' where name=(select path from public.club_event_images where id=bad);
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[bad]),'PT422');
 update storage.objects set metadata='{"mimetype":"image/svg+xml","size":100}' where name=(select path from public.club_event_images where id=bad);
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.save(%L,2,%L::uuid[])',p,array[bad]),'PT422');
 assert (select to_jsonb(d) from public.club_event_arrangement_drafts d where plan_id=p)=snapshot;
 e:=public.publish_off_campus_club_event(p,2);
 select effective_revision_id into r from public.club_events where id=e;
 assert (select array_agg(image_id order by "position") from public.club_event_revision_images where revision_id=r)=array[a,b];
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 assert (select array_agg(image_id order by "position") from public.get_club_event_images(e,null))=array[a,b];
 perform event_photo_review_test.expect_error(format('select * from public.get_admin_club_event_revision_images(%L)',r),'42501');
 perform event_photo_review_test.expect_error(format('select * from public.reserve_club_event_image(%L,''image/jpeg'')',p),'42501');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 result:=event_photo_review_test.revise(e,1,array[c,a]);
 assert result->>'status'='applied';
 select effective_revision_id into r2 from public.club_events where id=e;
 assert r2<>r;
 assert (select array_agg(image_id order by "position") from public.club_event_revision_images where revision_id=r2)=array[c,a];
 assert (select array_agg(image_id order by "position") from public.club_event_revision_images where revision_id=r)=array[a,b];
 perform event_photo_review_test.expect_error(format('update public.club_event_revision_images set "position"=4 where revision_id=%L',r),'23514');
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.revise(%L,1,%L::uuid[])',e,array[b]),'PT409');
 -- Legacy published text revisions still inherit the effective photos.
 select version into v from public.club_events where id=e;
 select z.* into f from public.club_event_revisions z where z.id=r2;
 result:=public.revise_published_club_event(e,v,'Legacy text revision',f.description,f.audience,f.campus_kind,f.starts_at,f.ends_at,f.venue_id,f.external_location,f.expected_attendance,f.capacity,f.registration_mode,f.fee_myr,'Legacy revision');
 assert (select array_agg(image_id order by "position") from public.get_club_event_images(e,null))=array[c,a];
 v:=event_photo_review_test.save(p2,1,array[x],'on_campus','public',null,'LT21');
 r:=public.submit_club_event_arrangements(p2,v);
 select version into v from public.club_event_plans where id=p2;
 select to_jsonb(d) into snapshot from public.club_event_arrangement_drafts d where plan_id=p2;
 select count(*) into count_a from public.club_event_audit where plan_id=p2;
 assert event_photo_review_test.save(p2,v,array[x],'on_campus','public',null,'LT21')=v;
 assert public.save_club_event_draft_photos(p2,v,array[x])=v;
 assert (select to_jsonb(d) from public.club_event_arrangement_drafts d where plan_id=p2)=snapshot;
 assert (select count(*) from public.club_event_audit where plan_id=p2)=count_a;
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 assert not public.club_event_image_access((select path from public.club_event_images where id=x),'read');
 perform set_config('request.jwt.claim.sub',unverified::text,true);
 perform event_photo_review_test.expect_error(format('select * from public.get_admin_club_event_revision_images(%L)',r),'42501');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert (select array_agg(image_id order by "position") from public.get_admin_club_event_revision_images(r))=array[x];
 venue:=public.save_club_event_venue(null,null,'Photo LT21',20,true,'Facilities','Local fixture');
 e2:=public.review_club_event_venue_request(r,v,venue,'approved','Approved','Facilities verified',true);
 assert (select array_agg(image_id order by "position") from public.get_admin_club_event_revision_images(r))=array[x];
 select effective_revision_id into r2 from public.club_events where id=e2;
 assert (select array_agg(image_id order by "position") from public.get_admin_club_event_revision_images(r2))=array[x];
 perform set_config('request.jwt.claim.sub',leader::text,true);
 y:=event_photo_review_test.upload(p2,'image/png');
 select version into v from public.club_events where id=e2;
 result:=event_photo_review_test.revise(e2,v,array[y]);
 assert result->>'status'='awaiting_administrator';
 select revision_id into pending from public.club_event_change_requests where id=(result->>'request_id')::uuid;
 assert (select effective_revision_id=r2 from public.club_events where id=e2);
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 assert (select array_agg(image_id order by "position") from public.get_club_event_images(e2,null))=array[x];
 assert not public.club_event_image_access((select path from public.club_event_images where id=y),'read');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert (select array_agg(image_id order by "position") from public.get_admin_club_event_revision_images(pending))=array[y];
 perform public.review_club_event_revision((result->>'request_id')::uuid,(result->>'version')::bigint,'rejected','Not suitable');
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 assert (select array_agg(image_id order by "position") from public.get_club_event_images(e2,null))=array[x];
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e2;
 result:=event_photo_review_test.revise(e2,v,array[y]);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.review_club_event_revision((result->>'request_id')::uuid,(result->>'version')::bigint,'approved','Approved photo','External checked',true,false);
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 assert (select array_agg(image_id order by "position") from public.get_club_event_images(e2,null))=array[y];
 assert not public.club_event_image_access((select path from public.club_event_images where id=x),'read');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 select version into v from public.club_events where id=e2;
 perform public.freeze_club_event(e2,v,'Freeze test','Temporarily paused');
 select freeze_cancellation_at,version into before_deadline,v from public.club_events where id=e2;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 result:=event_photo_review_test.revise(e2,v,array[x]);
 assert result->>'status'='awaiting_administrator';
 assert (select freeze_cancellation_at=before_deadline from public.club_events where id=e2);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.review_club_event_revision((result->>'request_id')::uuid,(result->>'version')::bigint,'approved','Frozen photo approval','External checked',true,false);
 assert (select frozen_at is not null and freeze_cancellation_at=before_deadline from public.club_events where id=e2);
 -- The established off-campus, frozen, schedule-unchanged path remains direct.
 select version into v from public.club_events where id=e;
 perform public.freeze_club_event(e,v,'Freeze off-campus','Paused');
 select freeze_cancellation_at,version into before_deadline,v from public.club_events where id=e;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 result:=event_photo_review_test.revise(e,v,array[a,c]);
 assert result->>'status'='applied';
 assert (select frozen_at is not null and freeze_cancellation_at=before_deadline from public.club_events where id=e);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 select version into v from public.club_events where id=e;
 perform public.unfreeze_club_event(e,v,'Unfreeze fixture','Resumed');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 select version into v from public.club_events where id=e2;
 perform public.cancel_published_club_event(e2,v,'Cancelled fixture','Cancelled');
 assert not public.club_event_image_access((select path from public.club_event_images where id=x),'read');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert (select count(*) from public.get_admin_club_event_revision_images(r2))=1;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 p3:=public.create_leader_event_plan(club,'Private photo','Body','club','off_campus','open',0);
 bad:=event_photo_review_test.upload(p3);
 v:=event_photo_review_test.save(p3,1,array[bad],'off_campus','club'); e3:=public.publish_off_campus_club_event(p3,v);
 insert into public.club_membership_terms(club_id,student_id,started_at,expires_at) values(club,student,now()-interval '30 days',now()+interval '1 day');
 perform set_config('request.jwt.claim.sub',student::text,true);
 assert public.club_event_image_access((select path from public.club_event_images where id=bad),'read');
 update public.club_membership_terms set expires_at=now()-interval '1 day' where club_id=club and student_id=student;
 assert not public.club_event_image_access((select path from public.club_event_images where id=bad),'read');
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 assert not public.club_event_image_access((select path from public.club_event_images where id=bad),'read');
 assert (select count(*) from public.get_club_event_images(e3,null))=0;
 assert not public.club_event_image_access((select path from public.club_event_images where id=c),null);
 update public.clubs set status='archived' where id=club;
 assert not public.club_event_image_access((select path from public.club_event_images where id=c),'read');
 update public.clubs set status='active' where id=club;
 perform set_config('request.jwt.claim.sub',leader::text,true);
 -- Cleanup cannot retire an effective or historical attachment. It can retire
 -- an abandoned upload, after which attachment/upload/read must fail closed.
 retired:=event_photo_review_test.upload(p3);
 perform public.get_club_event_image_cleanup(p3);
 assert (select retired_at is not null from public.club_event_images where id=retired);
 assert public.club_event_image_access((select path from public.club_event_images where id=retired),'delete');
 assert not public.club_event_image_access((select path from public.club_event_images where id=retired),'upload');
 assert (select retired_at is null from public.club_event_images where id=bad);
 select version into v from public.club_events where id=e3;
 perform event_photo_review_test.expect_error(format('select event_photo_review_test.revise(%L,%s,%L::uuid[])',e3,v,array[retired]),'PT422');
 assert not exists(select 1 from campuslink_private.club_event_photo_revision_intents);
 -- Stash synthetic paths for RLS operations below; no real account data.
 perform set_config('test.photo_read_path',(select path from public.club_event_images where id=c),true);
 perform set_config('test.photo_retired_path',(select path from public.club_event_images where id=retired),true);
 select image_id into staged from public.reserve_club_event_image(p3,'image/jpeg');
 perform set_config('test.photo_upload_path',(select path from public.club_event_images where id=staged),true);
 perform set_config('test.photo_leader',leader::text,true);
 perform set_config('test.photo_guest',stranger::text,true);
 for f in select oid,proowner,prosecdef,proconfig from pg_proc where pronamespace='public'::regnamespace and proname=any(array['get_admin_club_event_revision_images','save_club_event_arrangements_media','revise_published_club_event_media','club_event_image_access']) loop
  assert f.prosecdef and pg_get_userbyid(f.proowner)=current_user;
  assert array_to_string(f.proconfig,',')='search_path=""';
  assert has_function_privilege('authenticated',f.oid,'EXECUTE');
  assert not has_function_privilege('anon',f.oid,'EXECUTE');
 end loop;
 assert (select relrowsecurity and not relforcerowsecurity from pg_class where oid='campuslink_private.club_event_photo_revision_intents'::regclass);
 assert not exists(select 1 from pg_policy where polrelid='campuslink_private.club_event_photo_revision_intents'::regclass);
 assert (select c.relowner=p.proowner from pg_class c cross join pg_proc p where c.oid='campuslink_private.club_event_photo_revision_intents'::regclass and p.oid='public.revise_published_club_event_media(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text,uuid[])'::regprocedure);
 assert (select c.relowner=p.proowner from pg_class c cross join pg_proc p where c.oid='campuslink_private.club_event_photo_revision_intents'::regclass and p.oid='public.revise_published_club_event(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text)'::regprocedure);
 assert (select not prosecdef from pg_proc where oid='campuslink_private.snapshot_club_event_photos()'::regprocedure);
 assert not has_table_privilege('authenticated','campuslink_private.club_event_photo_revision_intents','SELECT');
 assert not has_table_privilege('authenticated','campuslink_private.club_event_photo_revision_intents','INSERT');
 assert not has_table_privilege('anon','campuslink_private.club_event_photo_revision_intents','SELECT');
 -- A real row lets the nonowner probe below distinguish RLS filtering from an
 -- empty table. This fixture is rolled back and no workflow uses this plan next.
 insert into campuslink_private.club_event_photo_revision_intents(plan_id,actor_id,photo_ids) values(p3,leader,array[bad]);
 assert (select count(*) from campuslink_private.club_event_photo_revision_intents)=1;
 assert not has_table_privilege('authenticated','public.club_event_images','INSERT');
 assert not has_function_privilege('authenticated','campuslink_private.validate_club_event_photos(uuid,uuid[])','EXECUTE');
end $$;
-- Simulate an unrelated permissive policy: restrictive bucket guards still
-- deny signing/listing/overwrite while remaining neutral for other buckets.
-- Fixture-only accidental grants prove that RLS itself remains default-deny.
-- Production migration grants neither schema access nor table privileges here.
grant usage on schema campuslink_private to authenticated;
grant select,insert,update,delete on campuslink_private.club_event_photo_revision_intents to authenticated;
create policy photo_review_permissive on storage.objects for all to authenticated using(true) with check(true);
set local role authenticated;
do $$ declare n bigint; begin
 assert (select count(*) from campuslink_private.club_event_photo_revision_intents)=0;
 begin
   insert into campuslink_private.club_event_photo_revision_intents(plan_id,actor_id,photo_ids) values(gen_random_uuid(),auth.uid(),'{}');
   raise exception 'RLS allowed a direct intent insertion';
 exception when insufficient_privilege then null;
 end;
 update campuslink_private.club_event_photo_revision_intents set photo_ids='{}'; get diagnostics n=row_count; assert n=0;
 delete from campuslink_private.club_event_photo_revision_intents; get diagnostics n=row_count; assert n=0;
 perform set_config('request.jwt.claim.sub',current_setting('test.photo_guest'),true);
 perform set_config('storage.operation','object.get_authenticated_info',true);
 assert (select count(*) from storage.objects where bucket_id='club-event-images' and name=current_setting('test.photo_read_path'))=1;
 perform set_config('storage.operation','object.get_authenticated',true);
 assert (select count(*) from storage.objects where bucket_id='club-event-images' and name=current_setting('test.photo_read_path'))=1;
 perform set_config('storage.operation','object.sign',true);
 assert (select count(*) from storage.objects where bucket_id='club-event-images')=0;
 perform set_config('storage.operation','object.list',true);
 assert (select count(*) from storage.objects where bucket_id='club-event-images')=0;
 perform set_config('storage.operation','object.get_public',true);
 assert (select count(*) from storage.objects where bucket_id='club-event-images')=0;
 perform set_config('storage.operation','object.upload',true);
 perform event_photo_review_test.expect_error(format('insert into storage.objects(bucket_id,name,metadata) values(''club-event-images'',%L,''{}'')',current_setting('test.photo_upload_path')),'42501');
 perform set_config('request.jwt.claim.sub',current_setting('test.photo_leader'),true);
 insert into storage.objects(bucket_id,name,metadata) values('club-event-images',current_setting('test.photo_upload_path'),'{"mimetype":"image/jpeg","size":100}');
 perform set_config('storage.operation','object.delete',true);
 delete from storage.objects where bucket_id='club-event-images' and name=current_setting('test.photo_read_path'); get diagnostics n=row_count; assert n=0;
 delete from storage.objects where bucket_id='club-event-images' and name=current_setting('test.photo_retired_path'); get diagnostics n=row_count; assert n=1;
 perform set_config('storage.operation','object.get_authenticated',true);
 update storage.objects set metadata='{}' where bucket_id='club-event-images' and name=current_setting('test.photo_read_path'); get diagnostics n=row_count; assert n=0;
 perform set_config('storage.operation','object.upload',true);
 insert into storage.objects(bucket_id,name,metadata) values('photo-review-unrelated','neutral','{}');
 perform set_config('storage.operation','object.list',true);
 assert (select count(*) from storage.objects where bucket_id='photo-review-unrelated')=1;
end $$;
reset role;
rollback;
