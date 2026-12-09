-- Hosted metadata only. No invocation of the seller RPC or reads of profile rows.
-- Source markers identify review targets and do not prove a safe projection.
with routines as (
  select p.*, n.nspname, pg_get_function_identity_arguments(p.oid) as arguments
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='get_marketplace_sellers' and p.prokind='f'
)
select
  r.nspname as schema_name, r.proname as routine_name, r.arguments,
  pg_get_function_result(r.oid) as result_type,
  pg_get_userbyid(r.proowner) as owner, l.lanname as language,
  r.prosecdef as security_definer, r.provolatile as volatility,
  has_function_privilege('authenticated',r.oid,'EXECUTE') as authenticated_execute,
  has_function_privilege('anon',r.oid,'EXECUTE') as anon_execute,
  array(select x from unnest(coalesce(r.proconfig,array[]::text[])) x
    where x like 'search_path=%') as routine_search_path,
  row_security_active('public.profiles'::regclass) as rls_active_for_diagnostic_role,
  (owner.rolbypassrls or owner.rolsuper) as routine_owner_bypasses_rls,
  profile.relowner=r.proowner as routine_owner_owns_profiles,
  profile.relforcerowsecurity as profiles_forces_rls,
  array(select c from unnest(array['id','full_name','university']) c
    where has_column_privilege(r.proowner,profile.oid,c,'SELECT')) as routine_owner_projection_grants,
  md5(r.prosrc) as source_fingerprint,
  array(select marker from unnest(array['profiles','marketplace_listings','is_verified_student',
    'auth.uid','full_name','university','student_id','email','insert','update','delete','truncate']) marker
    where r.prosrc ~* ('\m'||replace(marker,'.','[.]')||'\M')) as source_markers
from routines r
join pg_catalog.pg_language l on l.oid=r.prolang
join pg_catalog.pg_roles owner on owner.oid=r.proowner
join pg_catalog.pg_class profile on profile.oid='public.profiles'::regclass
order by r.arguments;

-- For a complete compatibility review, inspect the definition locally.
-- Uncomment only if needed and review for sensitive literals before sharing.
-- select pg_get_functiondef('public.get_marketplace_sellers()'::regprocedure);
