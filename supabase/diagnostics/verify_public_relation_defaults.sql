-- The scope is postgres-created public relations. Check before and after.
begin read only;
with scopes(namespace_oid,scope) as (
 values (0::oid,'global'),('public'::regnamespace::oid,'public')
), entries as (
 select s.scope,a.* from scopes s
 left join pg_default_acl d on d.defaclrole='postgres'::regrole and d.defaclnamespace=s.namespace_oid and d.defaclobjtype='r'
 cross join lateral aclexplode(nullif(coalesce(d.defaclacl,
   case when s.namespace_oid=0 then acldefault('r','postgres'::regrole) end),'{}'::aclitem[])) a
), findings as (
 select case when e.scope='public' and e.grantor='postgres'::regrole
   and e.grantee in ('anon'::regrole,'authenticated'::regrole,'service_role'::regrole)
   then 'REVIEW REQUIRED' else 'BLOCKER' end as status,
   r.rolname as effective_role,e.scope,
   case when e.grantee=0 then 'PUBLIC' else pg_get_userbyid(e.grantee)::text end as grantee,
   pg_get_userbyid(e.grantor)::text as grantor,e.privilege_type as privilege
 from entries e cross join pg_roles r
 where r.rolname in ('anon','authenticated','service_role')
   and e.privilege_type in ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
   and case when e.grantee=0 then true else pg_has_role(r.oid,e.grantee,'USAGE') end
 union all
 select 'BLOCKER',rolname::text,'intrinsic',rolname::text,null,'SUPERUSER'
 from pg_roles where rolname in ('anon','authenticated','service_role') and rolsuper
)
select * from findings
union all select 'PASS',null,null,null,null,'No target effective defaults remain'
 where not exists(select from findings)
union all select case when current_user='postgres' and current_setting('server_version_num')::int>=170000
 then 'PASS' else 'BLOCKER' end,current_user::text,'creator',null,null,current_setting('server_version')
order by status,effective_role,privilege;
rollback;
