begin;
do $$
declare
  seller uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); incomplete uuid:=gen_random_uuid();
  listing uuid; reservation jsonb; asset uuid; object_key text; operation text;
begin
  insert into auth.users(id,email,email_confirmed_at)
    select id,id::text||'@sd.taylors.edu.my',now() from unnest(array[seller,buyer,incomplete]) x(id);
  insert into public.profiles(id,email,full_name,course)
    select id,email,'Fixture student','Fixture programme' from auth.users where id in (seller,buyer);
  insert into public.marketplace_listings(seller_id) values(seller) returning id into listing;
  update campuslink_private.identity_photo_rollout set uploads_enabled=true;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  set local role authenticated;
  reservation:=public.reserve_identity_photo('student_avatar',seller,0,gen_random_uuid(),'image/webp');
  asset:=(reservation->>'asset_id')::uuid;
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',reservation->>'path','{}');
  reset role;
  select canonical_path into object_key from campuslink_private.identity_photo_assets where id=asset;
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',object_key,'{"size":100,"mimetype":"image/webp"}');
  set local role service_role;
  perform public.record_identity_photo_validation(asset,true,100,512,512);
  reset role;
  set local role authenticated;
  assert public.finalize_identity_photo(asset,0)=1;
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  perform set_config('storage.operation','object.get_authenticated',true);
  assert public.get_marketplace_listing_avatar(listing) is null;
  assert not exists(select from storage.objects where name=object_key);
  perform set_config('request.jwt.claim.sub',seller::text,true);
  perform public.set_my_avatar_feature_visibility(true);
  perform set_config('request.jwt.claim.sub',incomplete::text,true);
  assert public.get_marketplace_listing_avatar(listing) is null;
  assert not exists(select from storage.objects where name=object_key);
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  assert public.get_marketplace_listing_avatar(listing)=object_key;
  assert public.get_marketplace_listing_avatar(gen_random_uuid()) is null;
  begin perform public.get_identity_photo('student_avatar',seller); raise exception 'Generic peer read allowed';
  exception when insufficient_privilege then null; end;
  foreach operation in array array['object.get_authenticated','object.get_authenticated_info'] loop
    perform set_config('storage.operation',operation,true);
    assert exists(select from storage.objects where name=object_key);
    assert not exists(select from storage.objects where name=reservation->>'path');
  end loop;
  foreach operation in array array['object.list','object.sign','object.get_signed'] loop
    perform set_config('storage.operation',operation,true);
    assert not exists(select from storage.objects where name=object_key);
  end loop;
  perform set_config('storage.operation','object.get_authenticated',true);
  perform set_config('request.jwt.claim.sub',seller::text,true);
  perform public.set_my_avatar_feature_visibility(false);
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  assert public.get_marketplace_listing_avatar(listing) is null;
  assert not exists(select from storage.objects where name=object_key);
  perform set_config('request.jwt.claim.sub',seller::text,true);
  perform public.set_my_avatar_feature_visibility(true);
  reset role;
  delete from public.marketplace_listings where id=listing;
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  set local role authenticated;
  assert public.get_marketplace_listing_avatar(listing) is null;
  assert not exists(select from storage.objects where name=object_key);
  reset role;
  set local role anon;
  begin perform public.get_marketplace_listing_avatar(listing); raise exception 'Anonymous listing avatar RPC allowed';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
