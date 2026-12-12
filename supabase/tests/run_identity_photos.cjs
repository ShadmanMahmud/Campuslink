// Disposable PGlite test only. Pass package/dist/index.cjs if not installed locally.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const entry = process.argv[2] ? path.resolve(process.argv[2]) : require.resolve('@electric-sql/pglite')
const { PGlite } = require(entry)
const root = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(root, 'supabase', file), 'utf8')

async function run() {
  const db = await PGlite.create()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
      grant usage on schema auth to authenticated;
      create table public.profiles(id uuid primary key references auth.users on delete cascade,
        full_name text, university text not null default 'Taylor''s University', student_id text,
        course text, email text not null, created_at timestamptz not null default now());
      alter table public.profiles enable row level security;
      grant select,insert,update on public.profiles to authenticated;
      grant truncate,references,trigger on public.profiles to anon,authenticated,service_role;
      do $$begin
        if current_setting('server_version_num')::integer >= 170000 then
          execute 'grant maintain on public.profiles to anon,authenticated,service_role';
        end if;
      end $$;
      create policy "Students can view own profile" on public.profiles for select to authenticated
        using ((select auth.uid() as uid) = id);
      create policy "Students can create own profile" on public.profiles for insert to authenticated
        with check ((select auth.uid() as uid) = id AND
          lower(email) = lower((select auth.jwt() ->> 'email'::text)) AND university = 'Taylor''s University'::text);
      create policy "Students can update own profile" on public.profiles for update to authenticated
        using ((select auth.uid() as uid) = id)
        with check ((select auth.uid() as uid) = id AND
          lower(email) = lower((select auth.jwt() ->> 'email'::text)) AND university = 'Taylor''s University'::text);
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
    await db.exec(`
      insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      select bucket,bucket,false,5242880,array['image/jpeg','image/png','image/webp']
      from unnest(array['marketplace-images','club-post-images','club-event-images']) bucket
      on conflict (id) do nothing;
      create table public.marketplace_listings(id uuid primary key default gen_random_uuid(), seller_id uuid not null);
      create function public.get_marketplace_sellers()
      returns table(id uuid, full_name text, university text)
      language sql stable security definer set search_path='' as $$
        select p.id,p.full_name,p.university from public.profiles p
        where exists (
          select 1 from auth.users u
          where u.id=auth.uid() and u.email_confirmed_at is not null
            and u.email ~* '^[^[:space:]@]+@sd[.]taylors[.]edu[.]my$'
        )
        and exists(select 1 from public.marketplace_listings l where l.seller_id=p.id)
      $$;
      revoke all on function public.get_marketplace_sellers() from public;
      grant execute on function public.get_marketplace_sellers() to authenticated;
    `)
    const sellerDiagnostic = read('diagnostics/marketplace_seller_profile_dependencies.sql')
    const [sellerBefore] = (await db.exec(sellerDiagnostic))[0].rows
    const before = (await db.query(`
      select policyname, permissive, roles, cmd, qual, with_check
      from pg_policies where schemaname='public' and tablename='profiles' order by policyname
    `)).rows
    const version = Number((await db.query('show server_version_num')).rows[0].server_version_num)
    if (version >= 170000) {
      assert.equal((await db.query(`
        select bool_and(has_table_privilege(r,'public.profiles','MAINTAIN')) as granted
        from unnest(array['anon','authenticated','service_role']) r
      `)).rows[0].granted, true)
    }
    const verify = read('diagnostics/verify_identity_photo_stage_2b.sql')
    const checkInstallation = async phase => {
      const results = (await db.exec(phase === 'preflight' ? verify :
        verify.replace("expected_phase constant text := 'preflight'", "expected_phase constant text := 'installed'")))
        .flatMap(result => result.rows)
      assert.equal(results.find(row => row.phase === phase)?.result, 'PASS')
      return results.find(row => row.baseline)?.baseline
    }
    const preflight = await checkInstallation('preflight')
    await db.exec(read('migrations/20261205000000_profile_identity_hardening.sql'))
    const after = (await db.query(`
      select policyname, permissive, roles, cmd, qual, with_check
      from pg_policies where schemaname='public' and tablename='profiles' and permissive='PERMISSIVE' order by policyname
    `)).rows
    assert.deepEqual(after,before,'Existing hosted policy definitions must remain intact')
    const [sellerAfter] = (await db.exec(sellerDiagnostic))[0].rows
    assert.deepEqual(sellerAfter,sellerBefore,'Existing seller RPC metadata and projection grants must remain intact')
    await db.exec(read('tests/profile_identity_hardening.sql'))
    console.log('PASS profile hardening with hosted profile policies, ACLs and Marketplace seller behavior (PostgreSQL ' + version + ')')
    for (const name of ['20261205000100_identity_photo_foundation.sql','20261205000200_identity_photo_storage.sql']) {
      await db.exec(read('migrations/' + name))
      console.log('PASS apply locally', name)
    }
    assert.deepEqual(await checkInstallation('installed'), preflight,
      'Existing seller RPC, legacy policies and bucket configuration must match the preflight baseline')
    await assert.rejects(checkInstallation('preflight'), /Unexpected profile .* in preflight/)
    await db.exec('rollback')
    await db.exec('update campuslink_private.identity_photo_rollout set uploads_enabled=true')
    await assert.rejects(checkInstallation('installed'), /rollout flag must be false/)
    await db.exec('rollback')
    await db.exec('update campuslink_private.identity_photo_rollout set uploads_enabled=false')
    console.log('PASS read-only preflight and post-installation checks')
    await db.exec(read('migrations/20261212001300_identity_photo_validation_request.sql'))
    await db.exec(read('tests/identity_photo_foundation.sql'))
    console.log('PASS identity photo lifecycle, policies and role regressions (serialized local engine)')
    await db.exec(read('migrations/20261212000100_student_entry_requirements.sql'))
    await db.exec(`
      create function campuslink_private.marketplace_eligible()
      returns boolean language sql stable security definer set search_path='' as $$
        select coalesce(campuslink_private.student_profile_complete(auth.uid()),false)
      $$;
      revoke all on function campuslink_private.marketplace_eligible() from public,anon,authenticated,service_role;
      grant execute on function campuslink_private.marketplace_eligible() to authenticated;
    `)
    await db.exec(read('migrations/20261212001400_marketplace_peer_avatars.sql'))
    await db.exec(read('tests/marketplace_peer_avatars.sql'))
    console.log('PASS scoped Marketplace peer avatar visibility (simulated Storage operations)')
    await db.exec(read('migrations/20261116000200_club_officer_membership_permissions.sql'))
    await db.exec(read('migrations/20261212001500_club_joining_approval_flows.sql'))
    await db.exec(read('tests/club_joining_approval_flows.sql'))
    console.log('PASS joining policy, invitation and Leader approval regressions (serialized local engine)')
  } finally {
    await db.close()
  }
}
run().catch(error => { console.error(error.message, error.code, error.where, error.detail); process.exitCode = 1 })
