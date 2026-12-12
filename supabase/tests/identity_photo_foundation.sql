-- Isolated fixture only. The Storage service is represented by metadata rows.
begin;
grant select,update on storage.buckets to authenticated;
create policy fixture_legacy_auth_objects on storage.objects for all to authenticated using(true) with check(true);
create policy fixture_legacy_anon_objects on storage.objects for all to anon using(true) with check(true);
create policy fixture_legacy_auth_buckets on storage.buckets for all to authenticated using(true) with check(true);

do $$
declare
  student uuid:=gen_random_uuid(); leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid();
  unrelated uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid();
  churn_actor uuid:=gen_random_uuid();
  club uuid; other_club uuid; app uuid; officer_appointment uuid;
  r jsonb; r2 jsonb; rejected jsonb; request_id uuid:=gen_random_uuid();
  asset uuid; next_asset uuid; key text; key2 text; cleanup record; report uuid; n integer;
begin
  insert into auth.users(id,email,email_confirmed_at)
  select id,id::text||'@sd.taylors.edu.my',case when id=unverified then null else now() end
  from unnest(array[student,leader,officer,unrelated,unverified,admin,churn_actor]) t(id);
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Fixture Club','Photo foundation fixture description','approved',admin,now()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,leader,'Fixture Club','Photo foundation fixture description') returning id into club;
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(unrelated,'Other Club','Another fixture Club description','approved',admin,now()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,unrelated,'Other Club','Another fixture Club description') returning id into other_club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,officer,now()-interval '1 day');
  insert into public.club_officer_appointments(club_id,student_id,membership_term_id,appointed_by,title,status,accepted_at)
    select club,officer,id,leader,'Fixture Officer','accepted',clock_timestamp()+interval '1 second'
    from public.club_membership_terms where club_id=club and student_id=officer returning id into officer_appointment;
  insert into storage.buckets(id,name,public) values('marketplace-images','marketplace-images',false),
    ('club-post-images','club-post-images',false),('club-event-images','club-event-images',false) on conflict(id) do nothing;
  assert (select count(*)=3 from storage.buckets where id in ('student-avatars','club-avatars','club-covers') and not public
    and allowed_mime_types=array['image/jpeg','image/png','image/webp']
    and file_size_limit=case when id='club-covers' then 2097152 else 524288 end);

  set local role anon;
  begin perform public.get_identity_photo('student_avatar',student); raise exception 'Anonymous RPC allowed';
  exception when insufficient_privilege then null; end;
  begin perform public.get_my_identity_photo_validation_state(gen_random_uuid()); raise exception 'Anonymous worker request allowed';
  exception when insufficient_privilege then null; end;
  begin insert into storage.objects(bucket_id,name) values('student-avatars','arbitrary.webp'); raise exception 'Anonymous upload allowed';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claim.sub',unverified::text,true);
  set local role authenticated;
  begin perform public.get_identity_photo('club_avatar',club); raise exception 'Unverified read allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',student::text,true);
  begin perform public.get_identity_photo('student_avatar',officer); raise exception 'Cross-account read allowed';
  exception when insufficient_privilege then null; end;
  begin perform public.reserve_identity_photo('student_avatar',student,0,request_id,'image/webp'); raise exception 'Rollout bypass';
  exception when sqlstate 'PT503' then null; end;
  begin perform public.claim_identity_photo_cleanup(1); raise exception 'Client cleanup allowed';
  exception when insufficient_privilege then null; end;
  begin insert into campuslink_private.identity_photo_slots(kind,subject_id) values('student_avatar',student); raise exception 'Direct slot insert allowed';
  exception when insufficient_privilege then null; end;
  update storage.buckets set public=true where id='student-avatars';
  get diagnostics n=row_count; assert n=0;
  perform set_config('storage.operation','object.upload',true);
  foreach key in array array['marketplace-images','club-post-images','club-event-images'] loop
    if exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and
      policyname=case key when 'club-post-images' then 'club_post_images_upload_guard'
        when 'club-event-images' then 'club_event_images_upload_guard' else '' end) then
      begin insert into storage.objects(bucket_id,name) values(key,'unreserved-existing-image');
        raise exception 'Existing reservation policy weakened'; exception when insufficient_privilege then null; end;
    else
      insert into storage.objects(bucket_id,name) values(key,'unrelated-policy-test');
      assert exists(select 1 from storage.objects where bucket_id=key);
    end if;
  end loop;
  reset role;

  -- The production migration never enables this flag.
  update campuslink_private.identity_photo_rollout set uploads_enabled=true;
  set local role authenticated;
  r:=public.reserve_identity_photo('student_avatar',student,0,request_id,'image/webp');
  assert r=public.reserve_identity_photo('student_avatar',student,0,request_id,'image/webp');
  r2:=public.reserve_identity_photo('student_avatar',student,0,gen_random_uuid(),'image/png');
  rejected:=public.reserve_identity_photo('student_avatar',student,0,gen_random_uuid(),'image/webp');
  asset:=(r->>'asset_id')::uuid; next_asset:=(r2->>'asset_id')::uuid;
  assert public.get_my_identity_photo_validation_state(asset)='reserved';
  perform set_config('request.jwt.claim.sub',unrelated::text,true);
  assert public.get_my_identity_photo_validation_state(asset) is null;
  perform set_config('request.jwt.claim.sub',student::text,true);
  begin perform public.finalize_identity_photo(asset,0); raise exception 'Unvalidated image published';
  exception when sqlstate 'PT422' then null; end;
  begin insert into storage.objects(bucket_id,name) values('student-avatars','forged.webp'); raise exception 'Forged path uploaded';
  exception when insufficient_privilege then null; end;
  perform set_config('storage.operation','object.sign_upload_url',true);
  begin insert into storage.objects(bucket_id,name) values('student-avatars',r->>'path'); raise exception 'Signed upload allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',r->>'path','{}'),('student-avatars',r2->>'path','{}');
  reset role;
  select canonical_path into key from campuslink_private.identity_photo_assets where id=asset;
  select canonical_path into key2 from campuslink_private.identity_photo_assets where id=next_asset;
  begin update campuslink_private.identity_photo_slots set active_asset_id=asset where kind='student_avatar' and subject_id=student;
    raise exception 'Unvalidated slot pointer allowed'; exception when check_violation then null; end;
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',key,'{"size":100,"mimetype":"image/webp"}'),
    ('student-avatars',key2,'{"size":128,"mimetype":"image/png"}');
  set local role service_role;
  begin perform public.record_identity_photo_validation(asset,true,100,1600,600); raise exception 'Wrong dimensions accepted';
  exception when check_violation then null; end;
  perform public.record_identity_photo_validation(asset,true,100,512,512);
  perform public.record_identity_photo_validation(next_asset,true,128,512,512);
  perform public.record_identity_photo_validation((rejected->>'asset_id')::uuid,false,null,null,null);
  reset role;
  set local role authenticated;
  assert public.finalize_identity_photo(asset,0)=1;
  assert public.finalize_identity_photo(asset,0)=1;
  reset role;
  update campuslink_private.identity_photo_cleanup set due_at=clock_timestamp()-interval '1 second' where asset_id=asset;
  set local role service_role;
  assert (select count(*)=1 and bool_and(variant='staged') from public.claim_identity_photo_cleanup(20) where asset_id=asset);
  reset role;
  update campuslink_private.identity_photo_cleanup set lease_token=null,lease_until=null where asset_id=asset;
  set local role authenticated;
  begin perform public.finalize_identity_photo(next_asset,0); raise exception 'Stale second writer published';
  exception when sqlstate 'PT409' then null; end;
  assert public.get_identity_photo('student_avatar',student)->>'path'=key;
  foreach key2 in array array['object.get_authenticated','object.get_authenticated_info'] loop
    perform set_config('storage.operation',key2,true);
    assert exists(select 1 from storage.objects where name=key);
    assert not exists(select 1 from storage.objects where name=r->>'path');
  end loop;
  foreach key2 in array array['object.list','object.sign','object.get_signed','object.copy','object.move'] loop
    perform set_config('storage.operation',key2,true);
    assert not exists(select 1 from storage.objects where name=key);
  end loop;
  perform public.set_my_avatar_feature_visibility(true);
  report:=public.report_identity_photo(asset,'Fixture self-report');
  perform set_config('request.jwt.claim.sub',unrelated::text,true);
  perform set_config('storage.operation','object.get_authenticated',true);
  assert not exists(select 1 from storage.objects where name=key);
  begin perform public.reserve_identity_photo('club_cover',club,0,gen_random_uuid(),'image/webp'); raise exception 'Cross-Club write allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert not (public.get_identity_photo('club_avatar',club)->>'can_manage')::boolean;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.set_club_branding_permission(club,officer_appointment,true);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert (public.get_identity_photo('club_avatar',club)->>'can_manage')::boolean;
  r:=public.reserve_identity_photo('club_avatar',club,0,gen_random_uuid(),'image/webp');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.set_club_branding_permission(club,officer_appointment,false);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  begin perform public.finalize_identity_photo((r->>'asset_id')::uuid,0); raise exception 'Revoked delegate allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.set_club_branding_permission(club,officer_appointment,true);
  reset role;
  update public.clubs set leader_id=null,leadership_revision=gen_random_uuid() where id=club;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert not (public.get_identity_photo('club_avatar',club)->>'can_manage')::boolean;
  reset role;
  update public.clubs set leader_id=unrelated,leadership_revision=gen_random_uuid() where id=club;
  set local role authenticated;
  assert not (public.get_identity_photo('club_avatar',club)->>'can_manage')::boolean;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert not exists(select 1 from storage.objects where name=key);
  begin perform public.reserve_identity_photo('club_cover',club,0,gen_random_uuid(),'image/webp');
    raise exception 'Moderation granted uploads'; exception when insufficient_privilege then null; end;
  assert (select count(*)=1 from public.get_pending_identity_photo_reports(20,0));
  begin perform public.remove_reported_identity_photo(report,''); raise exception 'Missing reason accepted';
  exception when invalid_parameter_value then null; end;
  perform public.remove_reported_identity_photo(report,'Fixture moderation reason');
  assert not exists(select 1 from public.get_pending_identity_photo_reports(20,0));
  reset role;

  update campuslink_private.identity_photo_cleanup set due_at=clock_timestamp()-interval '1 second';
  set local role service_role;
  for cleanup in select * from public.claim_identity_photo_cleanup(20) loop
    assert cleanup.asset_id<>next_asset;
    if cleanup.asset_id=asset and cleanup.variant='canonical' then
      begin perform public.finish_identity_photo_cleanup(cleanup.asset_id,cleanup.variant,cleanup.lease_token,true);
        raise exception 'Existing object accepted as deleted'; exception when sqlstate 'PT409' then null; end;
      perform public.finish_identity_photo_cleanup(cleanup.asset_id,cleanup.variant,cleanup.lease_token,false);
    elsif cleanup.asset_id=(rejected->>'asset_id')::uuid then
      perform public.finish_identity_photo_cleanup(cleanup.asset_id,cleanup.variant,cleanup.lease_token,true);
    end if;
  end loop;
  reset role;
  assert (select completed_at is not null from campuslink_private.identity_photo_cleanup
    where asset_id=(rejected->>'asset_id')::uuid and variant='canonical');
  assert (select due_at>clock_timestamp() and completed_at is null from campuslink_private.identity_photo_cleanup
    where asset_id=asset and variant='canonical');
  assert exists(select 1 from campuslink_private.identity_photo_audit
    where asset_id=asset and action='moderated' and reason='Fixture moderation reason');

  -- The first cleanup observed absence. Simulate a previously started write
  -- arriving after completion without touching live Storage or deleting rows.
  select canonical_path into key2 from campuslink_private.identity_photo_assets
    where id=(rejected->>'asset_id')::uuid;
  insert into storage.objects(bucket_id,name,metadata) values('student-avatars',key2,'{}');
  update campuslink_private.identity_photo_cleanup set recheck_at=clock_timestamp()-interval '1 second'
    where asset_id=(rejected->>'asset_id')::uuid and variant='canonical';
  set local role service_role;
  select * into cleanup from public.claim_identity_photo_cleanup(1);
  assert found and cleanup.asset_id=(rejected->>'asset_id')::uuid
    and cleanup.variant='canonical' and cleanup.object_path=key2;
  reset role;
  assert exists(select 1 from campuslink_private.identity_photo_cleanup
    where asset_id=(rejected->>'asset_id')::uuid and variant='canonical' and completed_at is null and recheck_at is null);

  -- A Club Leader cannot evade the per-actor quota by switching photo slots.
  perform set_config('request.jwt.claim.sub',unrelated::text,true);
  set local role authenticated;
  for n in 1..4 loop
    perform public.reserve_identity_photo('club_avatar',other_club,0,gen_random_uuid(),'image/webp');
    perform public.reserve_identity_photo('club_cover',other_club,0,gen_random_uuid(),'image/webp');
  end loop;
  begin perform public.reserve_identity_photo('student_avatar',unrelated,0,gen_random_uuid(),'image/webp');
    raise exception 'Cross-slot actor cap bypassed'; exception when sqlstate 'PT429' then null; end;
  perform set_config('request.jwt.claim.sub',churn_actor::text,true);
  for n in 1..20 loop
    r:=public.reserve_identity_photo('student_avatar',churn_actor,0,gen_random_uuid(),'image/webp');
    perform public.abandon_identity_photo((r->>'asset_id')::uuid);
  end loop;
  begin perform public.reserve_identity_photo('student_avatar',churn_actor,0,gen_random_uuid(),'image/webp');
    raise exception 'Reserve-and-abandon bypassed hourly limit'; exception when sqlstate 'PT429' then null; end;
  reset role;
end $$;
rollback;
