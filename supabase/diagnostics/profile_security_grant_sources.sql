-- Hosted metadata only. Run in the Supabase SQL Editor and review locally.
-- Full policy expressions are included for review. Check for literals before sharing.
select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_catalog.pg_policies where schemaname='public' and tablename in ('profiles','clubs')
order by tablename, policyname;

with target_roles as (
  select oid, rolname from pg_catalog.pg_roles where rolname in ('anon','authenticated','service_role')
), relation as (
  select oid, relacl, relowner from pg_catalog.pg_class where oid='public.profiles'::regclass
), grants as (
  select null::name as column_name, acl.*
  from relation r cross join lateral aclexplode(coalesce(r.relacl, acldefault('r',r.relowner))) acl
  union all
  select a.attname, acl.*
  from relation r join pg_catalog.pg_attribute a on a.attrelid=r.oid
  cross join lateral aclexplode(a.attacl) acl
  where a.attnum > 0 and not a.attisdropped
)
select t.rolname as effective_role, g.column_name, g.privilege_type,
  pg_get_userbyid(g.grantor) as grantor,
  case when g.grantee=0 then 'PUBLIC' else pg_get_userbyid(g.grantee)::text end as grantee,
  case when g.grantee=0 then 'public' when t.oid=g.grantee then 'direct' else 'inherited' end as source,
  g.is_grantable
from target_roles t cross join grants g
where case when g.grantee=0 or g.grantee=t.oid then true else pg_has_role(t.oid,g.grantee,'USAGE') end
order by t.rolname, g.column_name, g.privilege_type, g.grantee;
