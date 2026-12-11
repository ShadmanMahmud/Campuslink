BEGIN;
DO $$
DECLARE student uuid:=gen_random_uuid();
BEGIN
  ASSERT has_function_privilege('supabase_auth_admin','public.require_campuslink_signup_domain(jsonb)','EXECUTE');
  ASSERT NOT has_function_privilege('authenticated','public.require_campuslink_signup_domain(jsonb)','EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.require_campuslink_signup_domain(jsonb)','EXECUTE');
  ASSERT NOT has_function_privilege('authenticated','campuslink_private.student_profile_complete(uuid)','EXECUTE');
  SET LOCAL ROLE supabase_auth_admin;
  ASSERT public.require_campuslink_signup_domain('{"user":{"email":"student@SD.TAYLORS.EDU.MY"}}')='{}'::jsonb;
  ASSERT public.require_campuslink_signup_domain('{"user":{"email":"student@sd.taylors.edu.my.example.invalid"}}') ? 'error';
  ASSERT public.require_campuslink_signup_domain('{"user":{"email":"a@b@sd.taylors.edu.my"}}') ? 'error';
  ASSERT public.require_campuslink_signup_domain('{}') ? 'error';
  RESET ROLE;
  INSERT INTO auth.users VALUES(student, 'fixture@sd.taylors.edu.my', NULL);
  INSERT INTO public.profiles VALUES(student,'Fixture Student','Synthetic programme');
  ASSERT NOT campuslink_private.student_profile_complete(student);
  UPDATE auth.users SET email_confirmed_at=now() WHERE id=student;
  ASSERT campuslink_private.student_profile_complete(student);
  UPDATE public.profiles SET course=chr(9)||chr(10)||' ' WHERE id=student;
  ASSERT NOT campuslink_private.student_profile_complete(student);
END $$;
ROLLBACK;
