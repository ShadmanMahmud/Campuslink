begin;
do $$
declare
  author uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); club uuid; application uuid; post_id uuid; message_id bigint; object_key text; upload jsonb; asset uuid;
begin
  insert into auth.users(id,email,email_confirmed_at)
    select id,id::text||'@sd.taylors.edu.my',now() from unnest(array[author,viewer,outsider,admin]) x(id);
  insert into public.profiles(id,email,full_name,course,university)
    select id,email,'Photo fixture','Computing','Taylor''s University' from auth.users where id in (author,viewer,outsider,admin);
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(author,'Avatar fixture','Disposable Club messaging fixture','approved',admin,now()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,author,'Avatar fixture','Disposable Club messaging fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,viewer,now()-interval '1 day');
  insert into public.club_posts(club_id,author_id,title,body,visibility)
    values(club,author,'Synthetic post','Synthetic Club post','club') returning id into post_id;
  insert into campuslink_private.messages(thread_id,author,request_id,body,created_at)
    values(club,author,gen_random_uuid(),'Synthetic visible message',clock_timestamp()+interval '1 second') returning id into message_id;
  update campuslink_private.identity_photo_rollout set uploads_enabled=true;
  perform set_config('request.jwt.claim.sub',author::text,true);
  set local role authenticated;
  upload:=public.reserve_identity_photo('student_avatar',author,0,gen_random_uuid(),'image/webp');
  asset:=(upload->>'asset_id')::uuid;
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',upload->>'path','{}');
  reset role;
  select canonical_path into object_key from campuslink_private.identity_photo_assets where id=asset;
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',object_key,'{"size":100,"mimetype":"image/webp"}');
  set local role service_role;
  perform public.record_identity_photo_validation(asset,true,100,512,512);
  reset role;
  set local role authenticated;
  assert public.finalize_identity_photo(asset,0)=1;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  assert public.get_club_member_avatar(club,author) is null;
  assert not exists(select from public.get_conversation_message_avatars('student',null,club,array[message_id]));
  perform set_config('request.jwt.claim.sub',author::text,true);
  perform public.set_my_peer_avatar_consent('clubs',true);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  assert public.get_club_member_avatar(club,author)=object_key;
  assert public.get_club_post_author_avatar(post_id)=object_key;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert public.get_club_post_author_avatar(post_id) is null;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  assert not exists(select from public.get_conversation_message_avatars('student',null,club,array[message_id]));
  perform set_config('request.jwt.claim.sub',author::text,true);
  perform public.set_my_peer_avatar_consent('clubs',false);
  perform public.set_my_peer_avatar_consent('messaging',true);
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert public.get_club_member_avatar(club,author) is null;
  assert not exists(select from public.get_conversation_message_avatars('student',null,club,array[message_id]));
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  assert public.get_club_member_avatar(club,author) is null;
  assert exists(select from public.get_conversation_message_avatars('student',null,club,array[message_id]) r where r.path=object_key);
  assert not exists(select from public.get_conversation_message_avatars('administrator',null,club,array[message_id]));
  assert not exists(select from public.get_conversation_message_avatars('student',null,gen_random_uuid(),array[message_id]));
  perform set_config('storage.operation','object.get_authenticated',true);
  assert exists(select from storage.objects where name=object_key);
  perform set_config('storage.operation','object.sign',true);
  assert not exists(select from storage.objects where name=object_key);
  reset role;
  update campuslink_private.messages set removed='deleted',body=null where id=message_id;
  set local role authenticated;
  perform set_config('storage.operation','object.get_authenticated',true);
  assert not exists(select from storage.objects where name=object_key);
  reset role;
  update campuslink_private.messages set removed=null,body='Synthetic visible message' where id=message_id;
  update public.club_membership_terms set ended_at=statement_timestamp(),end_reason='left' where club_id=club and student_id=viewer;
  set local role authenticated;
  assert not exists(select from public.get_conversation_message_avatars('student',null,club,array[message_id]));
  assert not exists(select from storage.objects where name=object_key);
  reset role;
end $$;
rollback;
