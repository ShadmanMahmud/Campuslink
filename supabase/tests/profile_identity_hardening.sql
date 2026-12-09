begin;
do $$
declare
  student uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid();
  unverified uuid:=gen_random_uuid();
  former uuid:=gen_random_uuid();
  address text:='MixedCase-'||student||'@sd.taylors.edu.my';
  stored_address text:=upper(address);
  role_name text;
begin
  insert into auth.users values(student,address,now()),(outsider,outsider||'@sd.taylors.edu.my',now()),
    (unverified,unverified||'@sd.taylors.edu.my',null),(former,former||'@example.invalid',now());
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(role_name,'public.profiles','TRUNCATE,TRIGGER,REFERENCES');
    assert not has_any_column_privilege(role_name,'public.profiles','REFERENCES');
    if current_setting('server_version_num')::integer >= 170000 then
      assert not has_table_privilege(role_name,'public.profiles','MAINTAIN');
    end if;
  end loop;
  assert has_table_privilege('authenticated','public.profiles','SELECT');
  assert not has_table_privilege('authenticated','public.profiles','UPDATE');
  assert has_column_privilege('authenticated','public.profiles','full_name','UPDATE');
  assert has_column_privilege('authenticated','public.profiles','course','UPDATE');
  assert not has_column_privilege('authenticated','public.profiles','created_at','INSERT');
  -- Pre-existing values stay intact when unrelated fields are edited.
  insert into profiles(id,full_name,university,student_id,course,email)
    values(outsider,'Legacy','Taylor''s University','legacy-student-id','Course',outsider||'@sd.taylors.edu.my');
  insert into public.fixture_marketplace_sellers(seller_id) values(outsider);
  perform set_config('request.jwt.claim.sub',student::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('email',lower(address))::text,true);
  set local role authenticated;
  insert into profiles(id,full_name,university,student_id,course,email)
    values(student,'Fixture Student','Taylor''s University',split_part(address,'@',1),'Course',stored_address);
  update profiles set full_name='Updated Student',course='Updated Course' where id=student;
  assert (select full_name='Updated Student' and course='Updated Course' and email=stored_address from profiles where id=student);
  assert not exists(select 1 from profiles where id=outsider);
  assert (select count(*)=1 and bool_and(id=outsider and full_name='Legacy' and university='Taylor''s University')
    from public.get_marketplace_sellers());
  begin update profiles set student_id='forged' where id=student;
    raise exception 'Identity update allowed'; exception when insufficient_privilege then null; end;
  begin update profiles set university='forged' where id=student;
    raise exception 'University update allowed'; exception when insufficient_privilege then null; end;
  begin update profiles set email='forged@example.invalid' where id=student;
    raise exception 'Email update allowed'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('email',outsider||'@sd.taylors.edu.my')::text,true);
  assert not exists(select 1 from profiles where id=student);
  update profiles set course='Changed' where id=outsider;
  assert (select course='Changed' and student_id='legacy-student-id' from profiles where id=outsider);
  reset role;
  delete from public.fixture_marketplace_sellers where seller_id=outsider;
  delete from profiles where id=outsider;
  set local role authenticated;
  begin insert into profiles(id,university,student_id,email)
    values(outsider,'Taylor''s University','forged',outsider||'@sd.taylors.edu.my');
    raise exception 'Forged student ID allowed'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('email','forged@sd.taylors.edu.my')::text,true);
  begin insert into profiles(id,university,student_id,email)
    values(outsider,'Taylor''s University',outsider::text,'forged@sd.taylors.edu.my');
    raise exception 'Stale JWT substituted for current Auth identity'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',former::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('email',former||'@sd.taylors.edu.my')::text,true);
  begin insert into profiles(id,university,student_id,email)
    values(former,'Taylor''s University',former::text,former||'@sd.taylors.edu.my');
    raise exception 'Ineligible current domain allowed'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',unverified::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('email',unverified||'@sd.taylors.edu.my')::text,true);
  begin insert into profiles(id,university,student_id,email)
    values(unverified,'Taylor''s University',unverified::text,unverified||'@sd.taylors.edu.my');
    raise exception 'Unverified profile creation allowed'; exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
