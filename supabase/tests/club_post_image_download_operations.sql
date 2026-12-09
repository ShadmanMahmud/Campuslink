-- Local isolated database only. No Storage HTTP service or live credentials.
begin;
-- Legacy permissive rules must not bypass the target bucket's restrictive guards.
create policy operation_test_legacy_auth on storage.objects for all to authenticated using(true) with check(true);
create policy operation_test_legacy_anon on storage.objects for all to anon using(true) with check(true);
do $$
declare
  leader uuid := gen_random_uuid(); officer uuid := gen_random_uuid(); member uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid(); unverified uuid := gen_random_uuid(); actor uuid;
  application uuid; club uuid; appointment uuid;
  posts uuid[] := '{}'; paths text[] := '{}'; image uuid; image_path text; post uuid;
  visibility text; operation text; fixed_read text; fixed_guard text; matched integer;
begin
  foreach actor in array array[leader,officer,member,outsider,unverified] loop
    insert into auth.users(id,email,email_confirmed_at)
    values(actor,actor::text || '@sd.taylors.edu.my',case when actor<>unverified then now() end);
  end loop;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
  values(leader,'Operation club','Authenticated download fixture','approved',leader,now()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
  values(application,leader,'Operation club','Authenticated download fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at)
  values(club,officer,now()-interval '2 days'),(club,member,now()-interval '2 days');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  appointment := public.appoint_club_officer(club,officer,'Photographer',false,false);
  foreach visibility in array array['public','club','officers'] loop
    select image_id,path into image,image_path from public.reserve_club_post_image(club,'image/jpeg');
    perform set_config('storage.operation','object.upload',true);
    insert into storage.objects(bucket_id,name,metadata) values('club-post-images',image_path,'{"mimetype":"image/jpeg","size":1024}');
    post := public.create_club_post_with_images(club,'Photo ' || visibility,'Read operation fixture',visibility,array[image]);
    posts := array_append(posts,post); paths := array_append(paths,image_path);
  end loop;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform public.respond_to_club_officer_appointment(appointment,'accept');

  -- Reproduce the live failure with the original two policy expressions.
  -- Preserve and restore the actual correction installed by migration replay.
  reset role;
  select pg_get_expr(polqual,polrelid) into fixed_read from pg_policy
  where polrelid='storage.objects'::regclass and polname='club_post_images_read';
  select pg_get_expr(polqual,polrelid) into fixed_guard from pg_policy
  where polrelid='storage.objects'::regclass and polname='club_post_images_read_guard';
  alter policy club_post_images_read on storage.objects using(bucket_id='club-post-images'
    and storage.allow_only_operation('object.get_authenticated') and public.club_post_image_access(name,'read'));
  alter policy club_post_images_read_guard on storage.objects using(bucket_id<>'club-post-images'
    or (storage.allow_only_operation('object.get_authenticated') and public.club_post_image_access(name,'read'))
    or (storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_post_image_access(name,'delete')));
  set local role authenticated;
  perform set_config('storage.operation','object.get_authenticated_info',true);
  assert public.club_post_image_access(paths[3],'read');
  assert not exists(select 1 from storage.objects where bucket_id='club-post-images' and name=any(paths));
  reset role;
  execute 'alter policy club_post_images_read on storage.objects using (' || fixed_read || ')';
  execute 'alter policy club_post_images_read_guard on storage.objects using (' || fixed_guard || ')';
  set local role authenticated;

  foreach operation in array array[
    'object.get_authenticated','object.get_authenticated_info','object.head_authenticated_info',
    'storage.object.get_authenticated','storage.object.get_authenticated_info','storage.object.head_authenticated_info'
  ] loop
    perform set_config('storage.operation',operation,true);
    perform set_config('request.jwt.claim.sub',leader::text,true);
    assert (select count(*)=3 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    perform set_config('request.jwt.claim.sub',officer::text,true);
    assert (select count(*)=3 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    perform set_config('request.jwt.claim.sub',member::text,true);
    assert (select count(*)=2 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    assert not exists(select 1 from storage.objects where name=paths[3]);
    perform set_config('request.jwt.claim.sub',outsider::text,true);
    assert (select count(*)=1 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    assert exists(select 1 from storage.objects where name=paths[1]);
    perform set_config('request.jwt.claim.sub',unverified::text,true);
    assert not exists(select 1 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    perform set_config('request.jwt.claim.sub','',true);
    assert not exists(select 1 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    reset role;
    set local role anon;
    assert not exists(select 1 from storage.objects where bucket_id='club-post-images' and name=any(paths));
    reset role;
    set local role authenticated;
  end loop;

  -- An eligible leader cannot turn this read allowlist into listing or signing.
  perform set_config('request.jwt.claim.sub',leader::text,true);
  foreach operation in array array['object.list','object.list_v2','object.get_public','object.info_public',
    'object.sign','object.sign_many','object.sign_upload_url','object.get_signed','object.upload_signed',
    'object.copy','object.move','object.get','unknown.operation',''] loop
    perform set_config('storage.operation',operation,true);
    assert not exists(select 1 from storage.objects where bucket_id='club-post-images' and name=any(paths));
  end loop;
  -- Revocation is checked on the next authenticated metadata request.
  perform public.dismiss_club_officer(club,appointment);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  perform set_config('storage.operation','object.get_authenticated_info',true);
  assert (select count(*)=2 from storage.objects where bucket_id='club-post-images' and name=any(paths));
  assert not exists(select 1 from storage.objects where name=paths[3]);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert public.delete_club_post(posts[3]);
  assert not exists(select 1 from storage.objects where name=paths[3]);
  perform set_config('storage.operation','object.delete_many',true);
  with removed as (delete from storage.objects where name=paths[3] returning name)
  select count(*) into matched from removed;
  assert matched=1;
  assert not exists(select 1 from public.get_my_club_image_cleanup(club));

  -- A previously existing marketplace policy remains the authority for its bucket.
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('marketplace-images','unrelated.jpg','{}');
  foreach operation in array array['object.get_authenticated_info','object.list','object.sign'] loop
    perform set_config('storage.operation',operation,true);
    assert exists(select 1 from storage.objects where bucket_id='marketplace-images' and name='unrelated.jpg');
  end loop;
  reset role;
  assert to_regprocedure('public.diagnose_club_post_image_read(text,text)') is null;
end;
$$;
rollback;
