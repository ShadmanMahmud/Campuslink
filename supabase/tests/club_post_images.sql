-- Local isolated database only. Storage API byte enforcement is not emulated.
begin;
-- Simulate legacy broad policies: target-bucket guards must still hold,
-- while unrelated buckets must retain their previous permissions.
create policy image_test_legacy_authenticated on storage.objects for all to authenticated using(true) with check(true);
create policy image_test_legacy_anon on storage.objects for all to anon using(true) with check(true);
do $$
declare
  leader uuid := gen_random_uuid(); officer uuid := gen_random_uuid(); outsider uuid := gen_random_uuid();
  club uuid; application uuid; appointment uuid; post uuid; private_post uuid;
  image uuid; image_path text; second_image uuid; second_path text; affected integer; version bigint;
  failed_id uuid := gen_random_uuid();
  denied_operation text;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (leader,leader::text || '@sd.taylors.edu.my',now()),
    (officer,officer::text || '@sd.taylors.edu.my',now()),
    (outsider,outsider::text || '@sd.taylors.edu.my',now());
  insert into public.profiles(id,full_name) values(leader,'Image Leader'),(officer,'Image Officer'),(outsider,'Image Viewer');
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
  values(leader,'Images club','Local image fixtures','approved',leader,now()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
  values(application,leader,'Images club','Local image fixtures') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,officer,now()-interval '1 day');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  appointment := public.appoint_club_officer(club,officer,'Photographer',false,false);
  select image_id,path into image,image_path from public.reserve_club_post_image(club,'image/png');
  assert not public.club_post_image_access(image_path,'delete');
  perform set_config('storage.operation','object.sign_upload_url',true);
  begin
    insert into storage.objects(bucket_id,name,metadata) values('club-post-images',image_path,'{"mimetype":"image/png","size":1024}');
    raise exception 'Signed upload bypass was permitted';
  exception when insufficient_privilege then null; end;
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('club-post-images',image_path,'{"mimetype":"image/png","size":1024}');
  begin
    insert into storage.objects(bucket_id,name,metadata) values('club-post-images','unreserved/path.png','{}');
    raise exception 'Unreserved upload was permitted';
  exception when insufficient_privilege then null; end;
  post := public.create_club_post_with_images(club,'Public photo','Image body','public',array[image]);
  assert (select count(*)=1 from public.get_club_post_images(array[post]));
  perform set_config('storage.operation','object.get_authenticated',true);
  assert (select count(*)=1 from storage.objects where name=image_path);
  perform set_config('storage.operation','object.sign',true);
  assert not exists(select 1 from storage.objects where name=image_path);
  foreach denied_operation in array array['object.sign_many','object.get_signed','object.list','object.copy','object.move'] loop
    perform set_config('storage.operation',denied_operation,true);
    assert not exists(select 1 from storage.objects where name=image_path);
  end loop;
  perform set_config('storage.operation','object.get_authenticated',true);
  update storage.objects set metadata='{"replacement":true}' where name=image_path;
  get diagnostics affected = row_count; assert affected=0;
  begin
    perform public.create_club_post_with_images(club,'Must rollback image post','Body','public',array[failed_id]);
    raise exception 'Foreign image attachment succeeded';
  exception when insufficient_privilege then null; end;
  assert not exists(select 1 from public.get_club_posts_feed(club) where title='Must rollback image post');
  begin
    perform public.edit_club_post_with_images(post,1,'Too many','Body','public',array[image,image,image,image,image,image]);
    raise exception 'Six images were permitted';
  exception when invalid_parameter_value then null; end;
  assert (select current_post.version=1 from public.get_club_post(post) as current_post);

  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform public.respond_to_club_officer_appointment(appointment,'accept');
  select image_id,path into second_image,second_path from public.reserve_club_post_image(club,'image/webp');
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('club-post-images',second_path,'{"mimetype":"image/webp","size":2048}');
  private_post := public.create_club_post_with_images(club,'Officer picture','Private body','officers',array[second_image]);
  perform set_config('storage.operation','object.get_authenticated',true);
  assert (select count(*)=1 from storage.objects where name=second_path);
  begin
    perform public.edit_club_post_with_images(post,1,'Not mine','Body','public',array[image]);
    raise exception 'Officer edited another author';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert (select count(*)=1 from public.get_club_post_images(array[post,private_post]));
  assert not exists(select 1 from storage.objects where name=second_path);
  assert (select count(*)=1 from storage.objects where name=image_path);
  begin
    perform public.reserve_club_post_image(club,'image/png');
    raise exception 'Nonpublisher reserved upload';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.dismiss_club_officer(club,appointment);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert not exists(select 1 from public.get_club_post_images(array[private_post]));
  assert not exists(select 1 from storage.objects where name=second_path);
  begin
    perform public.edit_club_post_with_images(private_post,1,'Former officer','Body','officers',array[second_image]);
    raise exception 'Former officer edited attachments';
  exception when insufficient_privilege then null; end;
  assert public.delete_club_post(private_post);
  assert not public.get_my_club_post_tools(club);
  assert public.has_club_post_image_cleanup(club);
  assert not exists(select 1 from storage.objects where name=second_path);
  -- Cleanup SELECT works only in deletion, not in download or signing operations.
  perform set_config('storage.operation','object.delete_many',true);
  assert (select count(*)=1 from storage.objects where name=second_path);
  with removed as (delete from storage.objects where name=second_path returning name)
  select count(*) into affected from removed;
  assert affected=1;
  assert not exists(select 1 from public.get_my_club_image_cleanup(club));
  assert not public.has_club_post_image_cleanup(club);

  perform set_config('request.jwt.claim.sub',leader::text,true);
  version := public.edit_club_post_with_images(post,1,'Detached image','Body','public','{}'::uuid[]);
  assert version=2;
  assert not exists(select 1 from public.get_club_post_images(array[post]));
  perform set_config('storage.operation','object.get_authenticated',true);
  assert not exists(select 1 from storage.objects where name=image_path);
  perform set_config('storage.operation','object.sign',true);
  assert not exists(select 1 from storage.objects where name=image_path);
  perform set_config('storage.operation','object.delete_many',true);
  assert (select count(*)=1 from public.get_my_club_image_cleanup(club));
  delete from storage.objects where name=image_path;
  assert not exists(select 1 from public.get_my_club_image_cleanup(club));
  select image_id,path into image,image_path from public.reserve_club_post_image(club,'image/png');
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('club-post-images',image_path,'{"mimetype":"image/png","size":5242881}');
  begin
    perform public.edit_club_post_with_images(post,2,'Oversized','Body','public',array[image]);
    raise exception 'Oversized object was attached';
  exception when invalid_parameter_value then null; end;
  perform public.abandon_club_post_images(club,array[image]);
  begin
    perform public.edit_club_post_with_images(post,2,'Abandoned','Body','public',array[image]);
    raise exception 'Abandoned object was attached';
  exception when insufficient_privilege then null; end;
  -- Platform administrators can recover orphan cleanup even without a leader.
  reset role;
  insert into campuslink_private.platform_administrators(user_id) values(outsider);
  update public.clubs set leader_id = null where id = club;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert public.has_club_post_image_cleanup(club);
  assert not public.club_post_image_access(image_path,'read');
  perform set_config('storage.operation','object.get_authenticated',true);
  assert not exists(select 1 from storage.objects where name=image_path);
  perform set_config('storage.operation','object.delete_many',true);
  delete from storage.objects where name=image_path;
  get diagnostics affected = row_count; assert affected=1;
  assert not public.has_club_post_image_cleanup(club);
  -- Existing unrelated-bucket policies continue to work under every new guard.
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('unrelated-bucket','unrelated.png','{}');
  perform set_config('storage.operation','object.list',true);
  assert exists(select 1 from storage.objects where bucket_id='unrelated-bucket');
  update storage.objects set metadata='{"unchanged_permissions":true}' where bucket_id='unrelated-bucket';
  get diagnostics affected = row_count; assert affected=1;
  reset role;
  set local role anon;
  assert exists(select 1 from storage.objects where bucket_id='unrelated-bucket');
  assert not exists(select 1 from storage.objects where bucket_id='club-post-images');
  reset role;
  set local role authenticated;
  perform set_config('storage.operation','object.delete_many',true);
  delete from storage.objects where bucket_id='unrelated-bucket';
  get diagnostics affected = row_count; assert affected=1;
  reset role;
  assert (select not public and file_size_limit=5242880 and allowed_mime_types=array['image/jpeg','image/png','image/webp'] from storage.buckets where id='club-post-images');
end;
$$;
rollback;
