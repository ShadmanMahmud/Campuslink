begin;
set local lock_timeout='5s';
set local search_path=pg_catalog;

do $$
declare remaining text;
begin
  if current_setting('server_version_num')::int < 170000 or current_user <> 'postgres' then
    raise exception 'Run this migration on PostgreSQL 17 or newer as the postgres object creator.';
  end if;

  alter default privileges for role postgres in schema public
    revoke truncate, references, trigger, maintain on tables from anon, authenticated, service_role;

  -- Schema defaults add to the global default. Report every effective source
  -- which survived the narrow revoke, then roll back the whole transaction.
  with scopes(namespace_oid,scope) as (
    values (0::oid,'global'), ('public'::regnamespace::oid,'public')
  ), entries as (
    select s.scope,a.*
    from scopes s left join pg_default_acl d on d.defaclrole='postgres'::regrole
      and d.defaclnamespace=s.namespace_oid and d.defaclobjtype='r'
    cross join lateral aclexplode(nullif(coalesce(d.defaclacl,
      case when s.namespace_oid=0 then acldefault('r','postgres'::regrole) end),'{}'::aclitem[])) a
  ), sources as (
    select format('%I obtains %s via %s grantee %s, grantor %I',r.rolname,e.privilege_type,e.scope,
      case when e.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(e.grantee)) end,
      pg_get_userbyid(e.grantor)) as detail
    from pg_roles r cross join entries e
    where r.rolname in ('anon','authenticated','service_role')
      and e.privilege_type in ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
      and case when e.grantee=0 then true else pg_has_role(r.oid,e.grantee,'USAGE') end
    union all
    select format('%I has intrinsic superuser privileges',rolname)
    from pg_roles where rolname in ('anon','authenticated','service_role') and rolsuper
  )
  select string_agg(detail,E'\n' order by detail) into remaining from sources;
  if remaining is not null then
    raise exception 'Unsafe effective default table privileges survive the scoped correction.'
      using detail=remaining, hint='Review global defaults, PUBLIC and inherited roles separately. No wider changes were made.';
  end if;
end $$;

commit;
