with api_roles as (select unnest(array['anon','authenticated','service_role']) as role_name),
relations as (
  select n.nspname || '.' || c.relname as key, c.relrowsecurity as rls, c.relforcerowsecurity as force_rls,
    case when c.relkind='S' then
      array(select role_name || ':' || privilege from api_roles cross join
        unnest(array['USAGE','SELECT','UPDATE']) privilege where has_sequence_privilege(role_name,c.oid,privilege) order by 1)
    else
      array(select role_name || ':' || privilege from api_roles cross join
        unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) privilege
        where has_table_privilege(role_name,c.oid,privilege) order by 1)
    end as grants
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','campuslink_private') and c.relkind in ('r','p','v','m','f','S')
    and pg_get_userbyid(c.relowner)='postgres'
    and not exists(select from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
), routines as (
  select n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as key,
    p.prosecdef as security_definer, p.provolatile as volatility, p.proconfig as settings,
    array(select role_name from api_roles where has_function_privilege(role_name,p.oid,'EXECUTE') order by 1) as grants
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','campuslink_private') and pg_get_userbyid(p.proowner)='postgres'
    and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
), policies as (
  select schemaname || '.' || tablename || '/' || policyname as key, permissive, roles, cmd, qual, with_check
  from pg_policies where schemaname in ('public','campuslink_private') or (schemaname='storage' and tablename='objects')
)
select
  (select coalesce(jsonb_agg(to_jsonb(r) order by key),'[]'::jsonb) from relations r) as relations,
  (select coalesce(jsonb_agg(to_jsonb(f) order by key),'[]'::jsonb) from routines f) as routines,
  (select coalesce(jsonb_agg(to_jsonb(p) order by key),'[]'::jsonb) from policies p) as policies;
