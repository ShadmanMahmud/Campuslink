begin;
do $$
declare
  leader uuid := gen_random_uuid();
  member uuid := gen_random_uuid();
  officer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  second_club uuid := gen_random_uuid();
  club uuid := gen_random_uuid();
  term uuid := gen_random_uuid();
  appointment uuid := gen_random_uuid();
  request uuid := gen_random_uuid();
  app uuid;
  actor uuid;
  first_id text;
  hidden_id text;
  officer_term uuid;
begin
  foreach actor in array array[leader,member,officer,guest] loop
    insert into auth.users values(actor,actor::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name,course) values(actor,'Synthetic '||actor,'Computing');
  end loop;
  insert into public.club_applications(applicant_id,name,description) values(leader,'Synthetic Club','For database regression only') returning id into app;
  insert into public.clubs(id,application_id,leader_id,name,description) values(club,app,leader,'Synthetic Club','For database regression only');
  insert into public.club_applications(applicant_id,name,description) values(leader,'Second Synthetic Club','For database regression only') returning id into app;
  insert into public.clubs(id,application_id,leader_id,name,description) values(second_club,app,leader,'Second Synthetic Club','For database regression only');
  insert into public.club_membership_settings values (club,'restricted',6,15);
  insert into public.club_membership_terms(id,club_id,student_id,started_at)
  values(term,club,member,clock_timestamp()-interval '3 days');
  insert into public.club_membership_terms(club_id,student_id,started_at)
  values(club,officer,clock_timestamp()-interval '3 days') returning id into officer_term;
  insert into public.club_officer_appointments(id,club_id,student_id,membership_term_id,appointed_by,title,manage_invitations,status,accepted_at)
  values(appointment,club,officer,officer_term,leader,'Secretary',false,'accepted',clock_timestamp());
  perform set_config('request.jwt.claim.sub',guest::text,true);
  assert (select member_count=3 and not active_member from public.campuslink_club_summaries(array[club]));
  assert (select count(*)=1 from public.campuslink_club_contacts(club,true));
  assert (select count(*)=2 from public.campuslink_club_contacts(club,false));
  begin
    perform public.get_club_member_role_directory(club,'member',true);
    raise exception 'Guest member directory visible';
  exception when insufficient_privilege then null; end;
  begin
    perform public.campuslink_message_history('student',null,club);
    raise exception 'Guest group history visible';
  exception when insufficient_privilege then null; end;
  assert public.open_campuslink_message('membership',club,leader) is not null;
  begin
    perform public.open_campuslink_message('membership',club,officer);
    raise exception 'Secretary title granted invitation permission';
  exception when insufficient_privilege then null; end;
  update public.club_officer_appointments set manage_invitations=true where id=appointment;
  assert (select count(*)=2 from public.campuslink_club_contacts(club,true));
  assert public.open_campuslink_message('membership',club,officer) is not null;
  perform set_config('request.jwt.claim.sub',member::text,true);
  assert public.open_campuslink_message('group',club)=club;
  first_id := public.campuslink_message_mutation('student',null,club,'send',p_request=>request,p_body=>'Workshop message');
  perform set_config('request.jwt.claim.sub',officer::text,true);
  assert (select group_unread from public.campuslink_club_summaries(array[club]));
  perform public.campuslink_message_mutation('club',club,club,'send',p_request=>gen_random_uuid(),p_body=>'Quoted reply',p_parent=>first_id::bigint);
  begin
    perform public.campuslink_message_mutation('club',club,club,'moderate',p_id=>first_id::bigint,p_version=>1,p_body=>'No authority');
    raise exception 'Officer moderation accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',leader::text,true);
  begin
    perform public.campuslink_message_mutation('student',null,second_club,'send',p_request=>gen_random_uuid(),p_body=>'Wrong parent',p_parent=>first_id::bigint);
    raise exception 'Cross-group reply accepted';
  exception when insufficient_privilege then null; end;
  perform public.campuslink_message_mutation('club',club,club,'moderate',p_id=>first_id::bigint,p_version=>1,p_body=>'Synthetic moderation');
  assert public.campuslink_message_history('club',club,club)::text not like '%Workshop message%';
  hidden_id:=public.campuslink_message_mutation('club',club,club,'send',p_request=>gen_random_uuid(),p_body=>'Prior membership period');
  update campuslink_private.messages set created_at=statement_timestamp()-interval '2 days' where thread_id=club;
  update public.club_membership_terms set ended_at=statement_timestamp()-interval '1 day',end_reason='left' where id=term;
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin
    perform public.campuslink_message_history('student',null,club);
    raise exception 'Former member read group';
  exception when insufficient_privilege then null; end;
  insert into public.club_membership_terms(club_id,student_id,started_at) values(club,member,statement_timestamp()-interval '1 hour');
  assert public.campuslink_message_history('student',null,club)::text not like '%Prior membership period%';
  begin
    perform public.campuslink_message_mutation('student',null,club,'send',p_request=>gen_random_uuid(),p_body=>'Previous period',p_parent=>hidden_id::bigint);
    raise exception 'Previous term parent accessible';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
