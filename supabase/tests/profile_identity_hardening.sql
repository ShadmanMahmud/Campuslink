begin;
do $$
declare
  student uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid();
  unverified uuid:=gen_random_uuid();
  address text:=student||'@sd.taylors.edu.my';
begin
  insert into auth.users values(student,address,now()),(outsider,outsider||'@sd.taylors.edu.my',now()),
    (unverified,unverified||'@sd.taylors.edu.my',null);
  assert not has_table_privilege('anon','public.profiles','TRUNCATE');
  assert not has_table_privilege('authenticated','public.profiles','TRIGGER');
  assert not has_any_column_privilege('service_role','public.profiles','REFERENCES');
  perform set_config('request.jwt.claim.sub',student::text,true);
  set local role authenticated;
  insert into profiles(id,full_name,university,student_id,course,email)
    values(student,'Fixture Student','Taylor''s University',student::text,'Course',address);
  update profiles set full_name='Updated Student',course='Updated Course' where id=student;
  assert (select full_name='Updated Student' and course='Updated Course' from profiles where id=student);
  begin update profiles set student_id='forged' where id=student;
    raise exception 'Identity update allowed'; exception when insufficient_privilege then null; end;
  begin update profiles set university='forged' where id=student;
    raise exception 'University update allowed'; exception when insufficient_privilege then null; end;
  begin update profiles set email='forged@example.invalid' where id=student;
    raise exception 'Email update allowed'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert not exists(select 1 from profiles where id=student);
  begin insert into profiles(id,university,student_id,email)
    values(outsider,'Taylor''s University','forged',outsider||'@sd.taylors.edu.my');
    raise exception 'Forged student ID allowed'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',unverified::text,true);
  begin insert into profiles(id,university,student_id,email)
    values(unverified,'Taylor''s University',unverified::text,unverified||'@sd.taylors.edu.my');
    raise exception 'Unverified profile creation allowed'; exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
