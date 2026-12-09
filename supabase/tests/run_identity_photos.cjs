// Disposable PGlite test only. Pass package/dist/index.cjs if not installed locally.
const fs = require('node:fs')
const path = require('node:path')
const entry = process.argv[2] ? path.resolve(process.argv[2]) : require.resolve('@electric-sql/pglite')
const { PGlite } = require(entry)
const root = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(root, 'supabase', file), 'utf8')

async function run() {
  const db = await PGlite.create()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated;
      create table public.profiles(id uuid primary key references auth.users on delete cascade,
        full_name text, university text not null default 'Taylor''s University', student_id text,
        course text, email text not null, created_at timestamptz not null default now());
      alter table public.profiles enable row level security;
      grant select,insert,update on public.profiles to authenticated;
      grant truncate,references,trigger on public.profiles to anon,authenticated,service_role;
      create policy fixture_profile_select on public.profiles for select to authenticated using(id=auth.uid());
      create policy fixture_profile_insert on public.profiles for insert to authenticated with check(id=auth.uid());
      create policy fixture_profile_update on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
      create table storage.buckets(id text primary key,name text not null unique,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
      alter table storage.buckets enable row level security;
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated,anon,service_role;
      grant select,insert,update,delete on storage.buckets,storage.objects to authenticated,anon,service_role;
      create function storage.allow_only_operation(text) returns boolean language sql stable as $$select coalesce(current_setting('storage.operation',true)=$1,false)$$;
      create function storage.allow_any_operation(text[]) returns boolean language sql stable as $$select exists(select 1 from unnest($1) op where storage.allow_only_operation(op))$$;
    `)
    const prior = fs.readdirSync(path.join(root,'supabase/migrations')).sort()
      .filter(name => name <= '20261116000100_club_officer_foundation.sql')
    for (const migration of prior) {
      let sql = read('migrations/' + migration)
      if (migration.startsWith('20261112000400')) sql = sql.slice(sql.indexOf('begin;'),sql.indexOf('commit;')+7)
      try { await db.exec(sql) } catch (error) { console.error('Migration:', migration); throw error }
    }
    await db.exec(read('proposals/20261205000000_profile_identity_hardening.sql'))
    await db.exec(read('tests/profile_identity_hardening.sql'))
    console.log('PASS profile hardening against representative hosted schema and fixture ACLs/policies')
    for (const name of ['20261205000100_identity_photo_foundation.sql','20261205000200_identity_photo_storage.sql']) {
      await db.exec(read('migrations/' + name))
      console.log('PASS apply locally', name)
    }
    await db.exec(read('tests/identity_photo_foundation.sql'))
    console.log('PASS identity photo lifecycle, policies and role regressions (serialized local engine)')
  } finally {
    await db.close()
  }
}
run().catch(error => { console.error(error.message, error.code, error.where, error.detail); process.exitCode = 1 })
