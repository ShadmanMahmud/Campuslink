-- Disposable local fixtures only; never execute this test on hosted Supabase.
begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
  approved uuid; rejected uuid; linked uuid; row_data jsonb; before_data jsonb; actor uuid;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (a,'history-admin@sd.taylors.edu.my',now()),(s,'history-student@sd.taylors.edu.my',now()),
    (u,'history-unverified@sd.taylors.edu.my',null);
  insert into public.profiles(id,full_name,student_id) values
    (a,'History Administrator','PRIVATE ADMIN ID'),(s,'History Applicant','PRIVATE STUDENT ID');
  insert into campuslink_private.platform_administrators(user_id) values(a),(u);
  insert into public.club_applications(applicant_id,name,description,status,submitted_at,reviewed_by,reviewed_at,applicant_dismissed_at)
    values(s,'Approved original','Original application description','approved',now()-interval '3 days',a,now()-interval '2 days',now()) returning id into approved;
  insert into public.clubs(application_id,leader_id,name,description)
    values(approved,s,'Renamed directory club','Current directory description') returning id into linked;
  insert into public.club_applications(applicant_id,name,description,status,submitted_at,reviewed_by,reviewed_at,rejection_reason)
    values(s,'Rejected original','Separate original application description','rejected',now()-interval '2 days',a,now()-interval '1 day','Clarify the club purpose') returning id into rejected;
  insert into public.club_applications(applicant_id,name,description) values(s,'Pending original','Not a reviewed application');
  insert into public.club_applications(applicant_id,name,description,status,withdrawn_at)
    values(s,'Withdrawn original','Not a reviewed application','withdrawn',now());
  select jsonb_agg(to_jsonb(x) order by x.id) into before_data from public.club_applications x where x.applicant_id=s;
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  assert (select count(*) from public.get_admin_club_application_history())=2;
  select to_jsonb(x) into row_data from public.get_admin_club_application_history(null,'',1,0) x;
  assert row_data->>'application_id'=rejected::text and row_data->>'decision'='rejected';
  assert row_data->>'applicant_name'='History Applicant' and row_data->>'administrator_name'='History Administrator';
  assert row_data->>'rejection_reason'='Clarify the club purpose' and row_data->>'club_id' is null;
  assert not row_data ?| array['email','student_id','applicant_id','reviewed_by','course'];
  select to_jsonb(x) into row_data from public.get_admin_club_application_history(null,'',1,1) x;
  assert row_data->>'name'='Approved original' and row_data->>'description'='Original application description';
  assert row_data->>'club_id'=linked::text and row_data->>'club_name'='Renamed directory club';
  assert (select count(*) from public.get_admin_club_application_history('approved'))=1;
  assert (select count(*) from public.get_admin_club_application_history('rejected',' REJECTED ORIG '))=1;
  assert (select count(*) from public.get_admin_club_application_history(null,'history applicant'))=2;
  assert not exists(select 1 from public.get_admin_club_application_history(null,'no matching name'));
  begin
    perform public.get_admin_club_application_history('pending'); raise exception 'Invalid decision accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.get_admin_club_application_history(null,'',51,0); raise exception 'Unbounded page accepted';
  exception when sqlstate '22023' then null; end;
  reset role;
  assert (select jsonb_agg(to_jsonb(x) order by x.id) from public.club_applications x where x.applicant_id=s)=before_data;
  -- An absent profile does not remove the application or expose Auth details.
  delete from public.profiles where id=s;
  set local role authenticated;
  assert (select bool_and(applicant_name='Name unavailable') from public.get_admin_club_application_history());
  reset role;
  foreach actor in array array[s,u] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    set local role authenticated;
    begin
      perform public.get_admin_club_application_history(); raise exception 'Unauthorized history read succeeded';
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
  delete from campuslink_private.platform_administrators where user_id=a;
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  begin
    perform public.get_admin_club_application_history(); raise exception 'Revoked administrator retained access';
  exception when insufficient_privilege then null; end;
  reset role;
  assert not has_function_privilege('anon','public.get_admin_club_application_history(text,text,integer,integer)','execute');
  assert not has_function_privilege('service_role','public.get_admin_club_application_history(text,text,integer,integer)','execute');
end $$;
rollback;
