import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// Invoked inside the disposable PostgreSQL 17 native Marketplace suite.
export async function verifyPublicRelationDefaults(db) {
  const migration = await readFile('supabase/migrations/20261212001200_public_relation_default_privileges.sql','utf8')
  const diagnostic = await readFile('supabase/diagnostics/verify_public_relation_defaults.sql','utf8')
  await db.query(`
    create role fixture_table_creator;
    create role fixture_parent;
    create schema fixture_other;
    grant usage,create on schema public to fixture_table_creator;
    alter default privileges for role fixture_table_creator in schema public grant truncate on tables to authenticated;
    alter default privileges in schema auth grant references on tables to authenticated;
    alter default privileges in schema storage grant trigger on tables to anon;
    alter default privileges in schema fixture_other grant maintain on tables to service_role;
    alter default privileges in schema public grant select on sequences to authenticated;
    alter default privileges in schema public grant select on tables to authenticated;
    alter default privileges in schema public grant truncate,references,trigger,maintain on tables to anon,authenticated,service_role;
    create table public.fixture_existing(id integer);
    grant update(id) on public.fixture_existing to authenticated;
  `)
  const effective = async relation => (await db.query(`
    select r.name,p.name as privilege,has_table_privilege(r.name,$1,p.name) granted
    from unnest(array['anon','authenticated','service_role','postgres']) r(name)
    cross join unnest(array['TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(name)
    order by r.name,p.name`,[relation])).rows
  const report = async () => (await db.query(diagnostic)).flatMap(result=>result.rows)
  assert.ok((await effective('public.fixture_existing')).every(row=>row.granted))
  assert.equal((await report()).filter(row=>row.status==='REVIEW REQUIRED').length,12)

  for (const [grant,revoke,source] of [
    ['alter default privileges grant maintain on tables to fixture_parent; grant fixture_parent to authenticated',
     'alter default privileges revoke maintain on tables from fixture_parent; revoke fixture_parent from authenticated',
     /authenticated obtains MAINTAIN via global grantee fixture_parent/],
    ['alter default privileges in schema public grant trigger on tables to public',
     'alter default privileges in schema public revoke trigger on tables from public',
     /anon obtains TRIGGER via public grantee PUBLIC/],
    ['alter default privileges in schema public grant references on tables to fixture_parent; grant fixture_parent to anon',
     'alter default privileges in schema public revoke references on tables from fixture_parent; revoke fixture_parent from anon',
     /anon obtains REFERENCES via public grantee fixture_parent/],
  ]) {
    await db.query(grant)
    assert.ok((await report()).some(row=>row.status==='BLOCKER'))
    await assert.rejects(db.query(migration),error=>source.test(error.detail))
    await db.query('rollback')
    assert.equal((await report()).filter(row=>row.status==='REVIEW REQUIRED').length,12)
    await db.query(revoke)
  }
  const old = await effective('public.fixture_existing')
  const unrelatedDefaults = async () => (await db.query(`select defaclrole,defaclnamespace,defaclobjtype,defaclacl::text
    from pg_default_acl where not (defaclrole='postgres'::regrole and defaclnamespace='public'::regnamespace
      and defaclobjtype='r') order by 1,2,3`)).rows
  const before = await unrelatedDefaults()
  await db.query(migration)
  assert.ok((await report()).every(row=>row.status==='PASS'))
  assert.deepEqual(await unrelatedDefaults(),before)
  assert.deepEqual(await effective('public.fixture_existing'),old)
  await db.query(`
    create table public.fixture_future(id integer);
    grant update(id),delete on public.fixture_future to authenticated;
    create sequence public.fixture_sequence;
    create function public.fixture_routine() returns integer language sql as 'select 1';
    create table auth.fixture_defaults(id integer);
    create table storage.fixture_defaults(id integer);
    create table fixture_other.fixture_defaults(id integer);
    set role fixture_table_creator;
    create table public.fixture_other_creator(id integer);
    reset role;
  `)
  assert.ok((await effective('public.fixture_future')).every(row=>row.granted=== (row.name==='postgres')))
  const {rows:[{preserved}]}=await db.query(`select
    has_table_privilege('authenticated','public.fixture_future','SELECT') and
    has_column_privilege('authenticated','public.fixture_future','id','UPDATE') and
    has_table_privilege('authenticated','public.fixture_future','DELETE') and
    has_column_privilege('authenticated','public.fixture_existing','id','UPDATE') and
    has_table_privilege('authenticated','public.fixture_other_creator','TRUNCATE') and
    has_table_privilege('authenticated','auth.fixture_defaults','REFERENCES') and
    has_table_privilege('anon','storage.fixture_defaults','TRIGGER') and
    has_table_privilege('service_role','fixture_other.fixture_defaults','MAINTAIN') and
    has_sequence_privilege('authenticated','public.fixture_sequence','SELECT') and
    has_function_privilege('anon','public.fixture_routine()','EXECUTE') as preserved`)
  assert.ok(preserved)
  await db.query(`
    drop table public.fixture_existing,public.fixture_future,public.fixture_other_creator,
      auth.fixture_defaults,storage.fixture_defaults,fixture_other.fixture_defaults;
    drop function public.fixture_routine();
    drop sequence public.fixture_sequence;
  `)
  console.log('PASS PostgreSQL 17 future privileges, owner and existing ACL preservation, global/PUBLIC/inherited failure and unrelated defaults')
}
