// Local-only in-memory PostgreSQL runner. No Supabase URL or credentials are used.
// Install PGlite separately, or pass its index.cjs path as the first argument.
const { PGlite } = require(process.argv[2] || '@electric-sql/pglite')
const fs = require('node:fs')
const path = require('node:path')
process.chdir(path.resolve(__dirname, '../..'))
const assert = require('node:assert/strict')
;(async () => {
  const db = await PGlite.create()
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    -- Minimal Storage schema/policy harness, not a replacement for Storage API testing.
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, unique(bucket_id, name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, update, delete on storage.objects to authenticated, anon;
    create function storage.allow_only_operation(text) returns boolean language sql stable as $$select coalesce(regexp_replace(current_setting('storage.operation', true), '^storage[.]', '') = regexp_replace($1, '^storage[.]', ''), false)$$;
    create function storage.allow_any_operation(text[]) returns boolean language sql stable as $$select exists(select 1 from unnest($1) as operation where storage.allow_only_operation(operation))$$;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
    create function storage.operation() returns text language sql stable as $$select current_setting('storage.operation',true)$$;
    grant usage on schema auth to authenticated;
    create table public.profiles(id uuid primary key, full_name text, student_id text);
    alter table public.profiles enable row level security;
    grant select on public.profiles to authenticated;
    create policy own_profile on public.profiles for select to authenticated using (id=auth.uid());
  `)
  for (const name of fs.readdirSync('supabase/migrations').sort()) {
    let sql = fs.readFileSync('supabase/migrations/' + name, 'utf8')
    // This historical file contains transcript prose around its SQL block.
    // Extract only that block in the isolated replay; leave the file unchanged.
    if (name.startsWith('20261112000400')) sql = sql.slice(sql.indexOf('begin;'), sql.indexOf('commit;') + 7)
    try { await db.exec(sql) } catch (error) { console.error(name); throw error }
  }
  for (const test of ['club_officer_permissions.sql', 'club_posts.sql', 'club_post_images.sql', 'club_post_image_download_operations.sql']) {
    if (fs.existsSync('supabase/tests/' + test)) {
      await db.exec(fs.readFileSync('supabase/tests/' + test, 'utf8'))
      console.log('PASS', test)
    }
  }
  const q = async (sql, args = []) => (await db.query(sql, args)).rows
  const actor = '00000000-0000-0000-0000-000000000001'
  await q("insert into auth.users values ($1,'posts@sd.taylors.edu.my',now())", [actor])
  const [{ id: application }] = await q("insert into club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) values ($1,'Queued posts','Request overlap fixture','approved',$1,now()) returning id", [actor])
  const [{ id: club }] = await q("insert into clubs(application_id,leader_id,name,description) values ($1,$2,'Queued posts','Request overlap fixture') returning id", [application, actor])
  await q("select set_config('request.jwt.claim.sub',$1,false)", [actor])
  await db.exec('set role authenticated')
  const [{ id: post }] = await q("select create_club_post($1,'Overlap','Body','public') id", [club])
  const likes = await Promise.all([q('select like_club_post($1) inserted', [post]), q('select like_club_post($1) inserted', [post])])
  assert.deepEqual(likes.map(row => row[0].inserted), [true, false])
  assert.equal((await q('select * from get_club_post_engagement($1)', [post]))[0].like_count, 1)
  const unlikes = await Promise.all([q('select unlike_club_post($1) removed', [post]), q('select unlike_club_post($1) removed', [post])])
  assert.deepEqual(unlikes.map(row => row[0].removed), [true, false])
  const [{ id: privatePost }] = await q("select create_club_post($1,'Privacy overlap','Body','officers') id", [club])
  const privacyRequests = await Promise.allSettled([
    q("select comment_on_club_post($1,'Before audience edit')", [privatePost]),
    q("select edit_club_post($1,1,'Privacy overlap','Body','public')", [privatePost]),
  ])
  assert.equal(privacyRequests[0].status, 'fulfilled')
  assert.equal(privacyRequests[1].status, 'rejected')
  assert.equal(privacyRequests[1].reason.code, 'PT422')
  assert.equal((await q('select visibility from get_club_post($1)', [privatePost]))[0].visibility, 'officers')
  const [{ id: editFirstPost }] = await q("select create_club_post($1,'Edit first','Body','officers') id", [club])
  await Promise.all([
    q("select edit_club_post($1,1,'Edit first','Body','public')", [editFirstPost]),
    q("select comment_on_club_post($1,'Under the new audience')", [editFirstPost]),
  ])
  assert.equal((await q('select visibility from get_club_post($1)', [editFirstPost]))[0].visibility, 'public')
  console.log('PASS serialized comment/edit requests in both orders')
  await Promise.all([q("select comment_on_club_post($1,'Before delete')", [post]), q('select delete_club_post($1)', [post])])
  assert.equal((await q('select * from get_club_post_comments($1)', [post])).length, 0)
  await assert.rejects(q('select like_club_post($1)', [post]), { code: '42501' })
  console.log('PASS overlapping client requests in a serialized local engine: like/unlike uniqueness and deletion ordering')
  await db.close()
  console.log('PASS migration replay')
})().catch(error => { console.error(error.message, error.code, error.where, error.detail); process.exit(1) })
