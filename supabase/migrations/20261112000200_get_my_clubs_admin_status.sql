-- Run as postgres after the Phase 1 club directory migration.
begin;

-- The caller already has permission to execute the private authorization
-- helper. This API wrapper needs no additional privileges.
create function public.get_my_clubs_admin_status()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select campuslink_private.is_platform_administrator();
$$;

revoke execute on function public.get_my_clubs_admin_status()
  from public, anon, authenticated, service_role;
grant execute on function public.get_my_clubs_admin_status() to authenticated;

notify pgrst, 'reload schema';

commit;
