begin;
do $$
declare
  admin uuid:=gen_random_uuid();
  leader uuid:=gen_random_uuid();
  member uuid:=gen_random_uuid();
  second_member uuid:=gen_random_uuid();
  guest uuid:=gen_random_uuid();
  outside uuid:=gen_random_uuid();
  club uuid:=gen_random_uuid();
  listing uuid:=gen_random_uuid();
  request uuid:=gen_random_uuid();
  announcement uuid:=gen_random_uuid();
  applicant uuid;
  person uuid;
  sent text;
begin
  foreach person in array array[admin,leader,member,second_member,guest,outside] loop
    insert into auth.users values(person,person::text||case when person=outside then '@example.test' else '@sd.taylors.edu.my' end,
      case when person=guest then null else statement_timestamp() end);
    insert into public.profiles(id,full_name,course,student_id,university)
    values(person,case when person=member then 'Fixture Jane' else 'Synthetic '||person::text end,
      case when person=second_member then null else 'Computing' end,person::text,'Synthetic University');
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  insert into public.club_applications(applicant_id,name,description)
    values(leader,'Synthetic Communication','Disposable test only') returning id into applicant;
  insert into public.clubs(id,application_id,leader_id,name,description)
    values(club,applicant,leader,'Synthetic Communication','Disposable test only');
  insert into public.club_membership_settings values (club,'restricted',6,0);
  insert into public.club_membership_terms(club_id,student_id,started_at)
    values(club,member,statement_timestamp()-interval '1 day'),(club,second_member,statement_timestamp()-interval '1 day');
  insert into public.marketplace_listings(id,seller_id,title,price,status,category,description,item_condition)
    values(listing,leader,'Synthetic Calculator',30,'Reserved','Electronics','Synthetic inspection description','Good');
  perform set_config('request.jwt.claim.sub',member::text,true);
  assert (select count(*)=1 from public.campuslink_club_message_targets(club,array[leader,member,second_member,null],false));
  assert not exists(select from public.campuslink_club_message_targets(club,array[leader],true));
  assert not exists(select from public.campuslink_club_message_targets(club,array[leader],null));
  assert not exists(select from public.campuslink_club_contacts(club,null));
  sent:=public.campuslink_message_mutation('student',null,club,'send',p_body=>'Synthetic send',p_request=>request);
  assert sent=public.campuslink_message_mutation('student',null,club,'send',p_body=>'Synthetic send',p_request=>request);
  begin
    perform public.campuslink_message_mutation('student',null,club,'send',p_body=>'Different content',p_request=>request);
    raise exception 'Retry accepted changed payload';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.campuslink_message_history('student',null,club,1,0);
    raise exception 'History accepted overlapping pagination cursors';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.campuslink_admin_students();
    raise exception 'Student opened administrator directory';
  exception when insufficient_privilege then null; end;
  begin
    perform public.campuslink_admin_marketplace();
    raise exception 'Student opened administrator Marketplace inspection';
  exception when insufficient_privilege then null; end;
  begin
    perform public.campuslink_admin_audit();
    raise exception 'Student opened audit log';
  exception when insufficient_privilege then null; end;
  update public.club_membership_terms set ended_at=statement_timestamp()-interval '5 seconds',end_reason='left'
    where club_id=club and student_id=member;
  insert into public.club_rejoin_restrictions(club_id,student_id) values(club,member);
  assert not exists(select from public.campuslink_club_message_targets(club,array[leader],false));
  assert not exists(select from public.campuslink_club_contacts(club,true) where can_message);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert (select count(*)=1 and bool_and(email is null and account_state='verified') from public.campuslink_admin_students(member::text));
  assert exists(select from public.campuslink_admin_students(p_id=>member) where email is not null and can_message);
  assert exists(select from public.campuslink_admin_students(p_id=>second_member) where account_state='incomplete' and not can_message);
  assert exists(select from public.campuslink_admin_students(p_id=>guest) where account_state='unverified' and not can_message);
  assert not exists(select from public.campuslink_admin_students(p_id=>outside));
  assert exists(select from public.campuslink_admin_marketplace(p_status=>'Reserved') where id=listing and description is null);
  assert exists(select from public.campuslink_admin_marketplace(p_id=>listing) where description='Synthetic inspection description');
  perform public.save_university_announcement(announcement,0,'draft','Synthetic announcement','Synthetic content');
  assert exists(select from public.campuslink_admin_audit(p_announcement=>announcement)
    where outcome='Draft saved' and destination='/clubs/admin/university-announcements/'||announcement);
  assert not exists(select from public.campuslink_admin_audit(p_category=>'Messaging'));
end;
$$;
rollback;
