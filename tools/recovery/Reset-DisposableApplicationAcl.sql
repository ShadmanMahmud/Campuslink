-- Disposable restore only. Replay the selected archive ACLs in the same transaction.
do $$
declare object record;
begin
  for object in
    select c.oid, c.relkind, n.nspname, c.relname
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','campuslink_private') and c.relkind in ('r','p','v','m','f','S')
      and pg_get_userbyid(c.relowner)='postgres'
      and not exists(select from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
  loop
    execute format('revoke all on %s %I.%I from public,anon,authenticated,service_role',
      case when object.relkind='S' then 'sequence' else 'table' end,object.nspname,object.relname);
  end loop;
  for object in
    select p.oid, p.prokind, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) args
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','campuslink_private') and pg_get_userbyid(p.proowner)='postgres'
      and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  loop
    execute format('revoke all on routine %I.%I(%s) from anon,authenticated,service_role',
      object.nspname,object.proname,object.args);
    execute format('grant execute on routine %I.%I(%s) to public',
      object.nspname,object.proname,object.args);
  end loop;
end $$;
