begin;
do $$
declare
  leader uuid:=gen_random_uuid(); student uuid:=gen_random_uuid(); renewing uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); app uuid; club uuid;
  join_offer uuid; renew_offer uuid; proof record; receipt jsonb; key text;
begin
  insert into auth.users(id,email,email_confirmed_at)
    select id,id::text||'@sd.taylors.edu.my',now() from unnest(array[leader,student,renewing,outsider,admin]) x(id);
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Payment fixture','Disposable proof testing fixture','approved',admin,now()) returning id into app;
  insert into public.clubs(application_id,leader_id,name,description)
    values(app,leader,'Payment fixture','Disposable proof testing fixture') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at,expires_at)
    values(club,renewing,now()-interval '1 month',now()+interval '2 days');
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  perform public.set_club_membership_settings(club,'restricted',6,10);
  join_offer:=public.issue_club_membership_invitation(club,student,'join',null);
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert public.get_my_club_payment_proof(join_offer)->>'required'='false';
  reset role;
  update campuslink_private.club_payment_proof_rollout set required_from=clock_timestamp()-interval '1 day';
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  renew_offer:=public.issue_club_membership_invitation(club,renewing,'renew',null);
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  begin perform public.reserve_club_payment_proof(join_offer,'image/jpeg'); raise exception 'Foreign reservation allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert public.get_my_club_payment_proof(join_offer)->>'required'='true';
  begin perform public.respond_to_club_membership_invitation(join_offer,'accept'); raise exception 'Paid join bypass';
  exception when sqlstate 'PT422' then null; end;
  receipt:=public.reserve_club_payment_proof(join_offer,'image/jpeg');
  assert receipt=public.reserve_club_payment_proof(join_offer,'image/jpeg');
  begin perform public.submit_club_payment_proof(join_offer,(receipt->>'id')::uuid); raise exception 'Missing receipt accepted';
  exception when sqlstate 'PT422' then null; end;
  key:=receipt->>'path';
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,owner_id,metadata)
    values('club-membership-proofs',key,student::text,'{"size":100,"mimetype":"image/jpeg"}');
  perform public.submit_club_payment_proof(join_offer,(receipt->>'id')::uuid);
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  perform set_config('storage.operation','object.get_authenticated',true);
  assert not exists(select from storage.objects where name=key);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert not exists(select from public.get_club_payment_proof_queue(club));
  assert not exists(select from storage.objects where name=key);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  select * into proof from public.get_club_payment_proof_queue(club);
  assert proof.proof_id=(receipt->>'id')::uuid;
  assert exists(select from storage.objects where name=key);
  perform set_config('storage.operation','object.sign',true);
  assert not exists(select from storage.objects where name=key);
  perform public.review_club_payment_proof(join_offer,proof.proof_id,false,'Receipt amount did not match');
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert public.get_my_club_payment_proof(join_offer)->>'state'='rejected';
  receipt:=public.reserve_club_payment_proof(join_offer,'image/png');
  perform set_config('storage.operation','object.upload',true);
  insert into storage.objects(bucket_id,name,owner_id,metadata)
    values('club-membership-proofs',receipt->>'path',student::text,'{"size":100,"mimetype":"image/png"}');
  perform public.submit_club_payment_proof(join_offer,(receipt->>'id')::uuid);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.review_club_payment_proof(join_offer,(receipt->>'id')::uuid,true);
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert (select invitation_status='accepted' from public.respond_to_club_membership_invitation(join_offer,'accept'));
  perform set_config('request.jwt.claim.sub',renewing::text,true);
  begin perform public.respond_to_club_membership_invitation(renew_offer,'accept'); raise exception 'Paid renewal bypass';
  exception when sqlstate 'PT422' then null; end;
  reset role;
  set local role service_role;
  assert exists(select from public.get_expired_club_payment_proof_objects() x where x.path=receipt->>'path');
  assert not public.confirm_club_payment_proof_object_deleted((receipt->>'id')::uuid);
  reset role;
end $$;
rollback;
