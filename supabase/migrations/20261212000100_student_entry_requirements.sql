BEGIN;

-- Opt-in hosted Auth Hook. Installation alone does not change signup behavior.
CREATE FUNCTION public.require_campuslink_signup_domain(event jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT CASE
    WHEN coalesce(event #>> '{user,email}', '') ~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$'
      THEN '{}'::jsonb
    ELSE '{"error":{"http_code":400,"message":"Use your Taylor’s student email to create a CampusLink account."}}'::jsonb
  END
$$;
REVOKE ALL ON FUNCTION public.require_campuslink_signup_domain(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.require_campuslink_signup_domain(jsonb) TO supabase_auth_admin;

CREATE FUNCTION campuslink_private.student_profile_complete(student uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT campuslink_private.is_verified_student(student) AND EXISTS (
    SELECT FROM public.profiles p
    WHERE p.id=student AND p.full_name ~ '[^[:space:]]' AND p.course ~ '[^[:space:]]'
  )
$$;
REVOKE ALL ON FUNCTION campuslink_private.student_profile_complete(uuid) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
