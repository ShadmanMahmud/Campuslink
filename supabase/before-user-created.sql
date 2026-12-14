-- Run in the Supabase SQL Editor, then enable this function as the
-- Before User Created hook under Authentication > Auth Hooks.
begin;

-- Phase 3 installs this hook with its protected institutional-domain policy.
-- Keep this legacy setup script from replacing that implementation.
do $$
begin
  if to_regprocedure('campuslink_private.matches_student_domain(text)') is not null then
    raise exception 'The account authority migration manages this Auth hook.';
  end if;
end;
$$;

create or replace function public.campuslink_before_user_created(event jsonb)
returns jsonb
language sql
set search_path = ''
as $$
  select case
    when (event -> 'user' ->> 'email') ~* '^[^[:space:]@]+@sd[.]taylors[.]edu[.]my$'
      then '{}'::jsonb
    else jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 403,
        'message', 'Use your @sd.taylors.edu.my student email address.'
      )
    )
  end;
$$;

grant usage on schema public to supabase_auth_admin;
revoke execute on function public.campuslink_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.campuslink_before_user_created(jsonb) to supabase_auth_admin;

commit;
