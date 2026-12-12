begin;
do $$
declare
  leader uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); student uuid:=gen_random_uuid();
  another uuid:=gen_random_uuid(); nominee uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid();
  club uuid; application uuid; approval uuid; invitation uuid;
begin
  insert into auth.users(id,email,email_confirmed_at)
    select id,id::text||'@sd.taylors.edu.my',case when id<>unverified then now() end
    from unnest(array[leader,officer,student,another,nominee,admin,unverified]) x(id);
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
    values(leader,'Fixture Club','Fixture membership policy description','approved',admin,now()) returning id into application;
  insert into public.clubs(application_id,leader_id,name,description)
    values(application,leader,'Fixture Club','Fixture membership policy description') returning id into club;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,officer,now()-interval '1 day');
  insert into public.club_officer_appointments(club_id,student_id,membership_term_id,appointed_by,title,status,
    manage_invitations,appointed_at,accepted_at)
    select club,officer,id,leader,'Fixture Officer','accepted',true,now()-interval '1 hour',now()
    from public.club_membership_terms where club_id=club and student_id=officer;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  perform public.set_club_join_policy(club,'request_approval',6,0);
  begin perform public.issue_club_membership_invitation(club,student,'join',null); raise exception 'Leader bypassed request';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',unverified::text,true);
  begin perform public.request_club_join_approval(club); raise exception 'Unverified request allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',student::text,true);
  approval:=public.request_club_join_approval(club);
  assert approval=public.request_club_join_approval(club);
  assert public.get_club_join_state(club)->>'request_status'='pending';
  assert not exists(select from public.get_club_join_approvals(club));
  begin perform public.decide_club_join_approval(club,approval,true); raise exception 'Self approval allowed';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',another::text,true);
  assert public.get_club_join_state(club)->>'request_status' is null;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert (select count(*)=1 from public.get_club_join_approvals(club));
  assert public.decide_club_join_approval(club,approval,true)='approved';
  assert public.decide_club_join_approval(club,approval,true)='approved';
  reset role;
  select id into invitation from public.club_membership_invitations where club_id=club and recipient_id=student;
  assert not exists(select from public.club_membership_terms where club_id=club and student_id=student);
  perform set_config('request.jwt.claim.sub',student::text,true);
  set local role authenticated;
  assert (select invitation_status='accepted' from public.respond_to_club_membership_invitation(invitation,'accept'));
  perform set_config('request.jwt.claim.sub',leader::text,true);
  perform public.set_club_join_policy(club,'officer_approval',6,0);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  begin perform public.issue_club_membership_invitation(club,another,'join',null); raise exception 'Officer bypassed approval';
  exception when insufficient_privilege then null; end;
  approval:=public.request_club_join_approval(club,another);
  reset role;
  update public.club_officer_appointments set manage_invitations=false where club_id=club and student_id=officer;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  begin perform public.decide_club_join_approval(club,approval,true); raise exception 'Revoked Officer approval allowed';
  exception when insufficient_privilege then null; end;
  assert public.decide_club_join_approval(club,approval,false)='rejected';
  reset role;
  update public.club_officer_appointments set manage_invitations=true where club_id=club and student_id=officer;
  perform set_config('request.jwt.claim.sub',officer::text,true);
  set local role authenticated;
  approval:=public.request_club_join_approval(club,nominee);
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert public.decide_club_join_approval(club,approval,true)='approved';
  perform set_config('request.jwt.claim.sub',officer::text,true);
  approval:=public.request_club_join_approval(club,another);
  reset role;
  update public.clubs set leadership_revision=gen_random_uuid() where id=club;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  set local role authenticated;
  assert not exists(select from public.get_club_join_approvals(club));
  begin perform public.decide_club_join_approval(club,approval,true); raise exception 'Stale leadership approval allowed';
  exception when sqlstate 'PT422' then null; end;
  perform public.set_club_join_policy(club,'leader_only',6,0);
  perform set_config('request.jwt.claim.sub',officer::text,true);
  begin perform public.issue_club_membership_invitation(club,another,'join'); raise exception 'Legacy Officer issuance bypassed policy';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  assert public.issue_club_membership_invitation(club,another,'join',null) is not null;
  perform public.set_club_join_policy(club,'open',null,0);
  assert public.get_club_join_state(club)->>'policy' is null;
  reset role;
  set local role anon;
  begin perform public.get_club_join_state(club); raise exception 'Anonymous policy RPC allowed';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
