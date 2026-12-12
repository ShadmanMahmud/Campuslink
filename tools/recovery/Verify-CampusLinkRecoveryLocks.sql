-- Run only in the approved maintenance window on the verified project.
-- This probe releases every lock before the connection returns. It is not an
-- export barrier. A capture must keep a dedicated verified lock session open.
begin;
set local role postgres;
set local statement_timeout='8s';
set local lock_timeout='2s';

do $$
declare expected integer;
declare acquired integer;
declare target regclass;
begin
  if exists(select from storage.buckets where type<>'STANDARD' or lifecycle_configuration is not null
    or versioning_status<>'DISABLED') or exists(select from storage.s3_multipart_uploads)
    or exists(select from pg_prepared_xacts where database=current_database()) then
    raise exception 'Excluded Storage paths or prepared work require reconciliation.';
  end if;
  select count(*) into expected
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ('public','campuslink_private','auth','storage','supabase_migrations')
    and (n.nspname,c.relname) not in (
      ('auth','schema_migrations'),('storage','migrations'),('storage','buckets_vectors'),('storage','vector_indexes')
    );
  if expected=0 then raise exception 'Expected application and platform relations were not found.'; end if;
  for target in
    select c.oid::regclass
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and n.nspname in ('public','campuslink_private','auth','storage','supabase_migrations')
      and (n.nspname,c.relname) not in (
        ('auth','schema_migrations'),('storage','migrations'),('storage','buckets_vectors'),('storage','vector_indexes')
      )
    order by n.nspname,c.relname
  loop
    execute format('lock table only %s in share mode nowait',target);
  end loop;
  select count(*) into acquired from pg_locks
  where pid=pg_backend_pid() and relation is not null and mode='ShareLock' and granted;
  if acquired<expected then raise exception 'An expected SHARE lock is missing.'; end if;
  raise notice 'PASS transient SHARE lock coverage for % relevant relations',expected;
end
$$;
rollback;
