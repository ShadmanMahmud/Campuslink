// Disposable local PostgreSQL/WASM only. No URLs, credentials or network calls.
// node supabase/tests/run_club_events.cjs [path/to/pglite/dist/index.cjs] [public]
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const entry = process.argv[2] ? path.resolve(process.argv[2]) : require.resolve('@electric-sql/pglite')
const { PGlite } = require(entry)
const { btree_gist } = require(path.join(path.dirname(entry), 'contrib/btree_gist.cjs'))
const preinstalledExtensionSchema = process.argv[3]
assert.ok(!preinstalledExtensionSchema || preinstalledExtensionSchema === 'public')
process.chdir(path.resolve(__dirname, '../..'))
;(async () => {
  const db = await PGlite.create({ extensions: { btree_gist } })
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
      grant usage on schema auth to authenticated;
      create table public.profiles(id uuid primary key, full_name text, student_id text);
      alter table public.profiles enable row level security;
      grant select on public.profiles to authenticated;
      create policy own_profile on public.profiles for select to authenticated using(id=auth.uid());
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated,anon;
      grant select,insert,update,delete on storage.objects to authenticated,anon;
      create function storage.operation() returns text language sql stable as $$select current_setting('storage.operation',true)$$;
      create function storage.allow_only_operation(text) returns boolean language sql stable as $$select coalesce(regexp_replace(current_setting('storage.operation',true),'^storage[.]','')=regexp_replace($1,'^storage[.]',''),false)$$;
      create function storage.allow_any_operation(text[]) returns boolean language sql stable as $$select exists(select 1 from unnest($1) op where storage.allow_only_operation(op))$$;
    `)
    if (preinstalledExtensionSchema === 'public') {
      await db.exec('create extension btree_gist with schema public')
      console.log('CHECK btree_gist preinstalled in public (alternate hosted configuration)')
    }
    const foundation = '20261125000100_club_events_foundation.sql'
    const proposals = '20261126000100_club_event_proposals.sql'
    const arrangements = '20261126000200_club_event_arrangements_and_publication.sql'
    const participation = '20261126000300_club_event_participation.sql'
    const lifecycle = '20261126000400_club_event_lifecycle.sql'
    const fingerprint = async () => (await db.query(`
      select 'function' kind,p.oid::text id,pg_get_functiondef(p.oid)
        || ':' || p.proowner::text || ':' || coalesce(p.proacl::text,'') definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','campuslink_private') and p.prokind='f'
      union all select 'policy',p.oid::text,p.polname||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'') from pg_policy p
      order by kind,id
    `)).rows
    let before
    let beforeProposals
    let beforeArrangements
    let beforeParticipation
    for (const name of fs.readdirSync('supabase/migrations').sort()) {
      if (name > participation) continue
      if (name === foundation) before = await fingerprint()
      if (name === proposals) beforeProposals = await fingerprint()
      if (name === arrangements) beforeArrangements = await fingerprint()
      if (name === participation) beforeParticipation = await fingerprint()
      let sql = fs.readFileSync('supabase/migrations/' + name, 'utf8')
      if (name.startsWith('20261112000400')) sql = sql.slice(sql.indexOf('begin;'),sql.indexOf('commit;')+7)
      try { await db.exec(sql) } catch(error) { console.error('Migration:',name); throw error }
    }
    const baselineKeys = new Set(before.map(row => `${row.kind}:${row.id}`))
    const retained = (await fingerprint()).filter(row => baselineKeys.has(`${row.kind}:${row.id}`))
    assert.deepEqual(retained,before,'Existing function definitions/owners/grants or policies changed')
    const proposalBaselineKeys = new Set(beforeProposals.map(row => `${row.kind}:${row.id}`))
    assert.deepEqual((await fingerprint()).filter(row => proposalBaselineKeys.has(`${row.kind}:${row.id}`)),beforeProposals,
      'Phase 2 modified an existing function/owner/grant or policy')
    const arrangementBaselineKeys = new Set(beforeArrangements.map(row => `${row.kind}:${row.id}`))
    assert.deepEqual((await fingerprint()).filter(row => arrangementBaselineKeys.has(`${row.kind}:${row.id}`)),beforeArrangements,
      'Phase 3 modified an existing function/owner/grant or policy')
    const participationBaselineKeys = new Set(beforeParticipation.map(row => `${row.kind}:${row.id}`))
    assert.deepEqual((await fingerprint()).filter(row => participationBaselineKeys.has(`${row.kind}:${row.id}`)),beforeParticipation,
      'Phase 4 modified an existing function/owner/grant or policy')
    console.log('PASS complete migration replay and existing function/policy compatibility')
    for (const name of ['club_officer_permissions.sql','club_posts.sql','club_post_images.sql','club_post_image_download_operations.sql','club_events_foundation.sql','club_event_proposals.sql','club_event_arrangements.sql','club_event_participation.sql']) {
      await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'))
      console.log('PASS',name)
    }
    // Older foundation/participation fixtures intentionally write raw freeze
    // fields. Validate them BEFORE the upgrade, then test the authorized paths.
    const beforeLifecycle = await fingerprint()
    const lifecycleSecurity = async () => (await db.query(`select p.oid::text id,p.proowner::text owner,
      coalesce(p.proacl::text,'') acl,p.prosecdef,p.proconfig from pg_proc p
      where p.pronamespace='campuslink_private'::regnamespace and p.proname=any($1::text[]) order by p.oid`,
      [['guard_club_event_freeze_deadline','event_participation_state','lock_participation_event',
        'reconcile_event_invitations','event_participation_details']])).rows
    const priorLifecycleSecurity = await lifecycleSecurity()
    await db.exec(fs.readFileSync('supabase/migrations/'+lifecycle,'utf8'))
    assert.deepEqual(await lifecycleSecurity(),priorLifecycleSecurity,'Replaced helper owner/ACL/security settings changed')
    const allowedLifecycleChanges = new Set(['guard_club_event_freeze_deadline','event_participation_state',
      'lock_participation_event','reconcile_event_invitations','event_participation_details'])
    const allowedIds = (await db.query(`select oid::text id from pg_proc where pronamespace='campuslink_private'::regnamespace
      and proname=any($1::text[])`,[[...allowedLifecycleChanges]])).rows.map(x=>x.id)
    const lifecycleKeys = new Set(beforeLifecycle.filter(x=>x.kind!=='function'||!allowedIds.includes(x.id)).map(x=>`${x.kind}:${x.id}`))
    assert.deepEqual((await fingerprint()).filter(x=>lifecycleKeys.has(`${x.kind}:${x.id}`)),
      beforeLifecycle.filter(x=>lifecycleKeys.has(`${x.kind}:${x.id}`)),'Unrelated definition/grant changed in Phase 5')
    for (const name of ['club_officer_permissions.sql','club_posts.sql','club_post_images.sql','club_post_image_download_operations.sql','club_event_proposals.sql','club_event_arrangements.sql','club_event_lifecycle.sql']) {
      await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'))
      console.log('PASS after Phase 5',name)
    }
    const moderation = '20261126000500_university_administrator_moderation.sql'
    const beforeModeration = await fingerprint()
    const changedModerationNames = ['has_club_management_permission','can_read_club_post_audience',
      'can_read_club_post','can_engage_club_post','lock_club_post','read_club_posts','search_club_posts_feed',
      'get_my_club_authored_posts','get_my_club_post_tools','club_post_image_access']
    const securityForModeration = async () => (await db.query(`select p.oid::text id,p.proowner::text owner,
      coalesce(p.proacl::text,'') acl,p.prosecdef,p.proconfig from pg_proc p
      where p.proname=any($1::text[]) and p.pronamespace in ('public'::regnamespace,'campuslink_private'::regnamespace)
      order by p.oid`,[changedModerationNames])).rows
    const priorModerationSecurity = await securityForModeration()
    await db.exec(fs.readFileSync('supabase/migrations/'+moderation,'utf8'))
    assert.deepEqual(await securityForModeration(),priorModerationSecurity,'Phase 6 changed existing owners/ACLs/security settings')
    const changedModerationIds = new Set(priorModerationSecurity.map(x=>x.id))
    const moderationKeys = new Set(beforeModeration.filter(x=>x.kind!=='function'||!changedModerationIds.has(x.id)).map(x=>`${x.kind}:${x.id}`))
    assert.deepEqual((await fingerprint()).filter(x=>moderationKeys.has(`${x.kind}:${x.id}`)),
      beforeModeration.filter(x=>moderationKeys.has(`${x.kind}:${x.id}`)),'Unrelated definition/policy changed in Phase 6')
    // Old post suites intentionally assert the superseded inactive-club reading
    // policy; they ran above. Phase 6 tests enforce the new moderation boundary.
    for (const name of ['club_post_images.sql','club_post_image_download_operations.sql','club_event_proposals.sql','club_event_arrangements.sql','club_event_lifecycle.sql','university_moderation.sql']) {
      await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'))
      console.log('PASS after Phase 6',name)
    }
    const frontendReads = '20261126000600_club_event_frontend_reads.sql'
    const beforeFrontendReads = await fingerprint()
    await db.exec(fs.readFileSync('supabase/migrations/'+frontendReads,'utf8'))
    const frontendReadKeys = new Set(beforeFrontendReads.map(x=>`${x.kind}:${x.id}`))
    assert.deepEqual((await fingerprint()).filter(x=>frontendReadKeys.has(`${x.kind}:${x.id}`)),beforeFrontendReads,
      'Stage 0 changed existing function definitions/owners/ACLs or RLS policies')
    for (const name of ['club_post_images.sql','club_post_image_download_operations.sql','club_event_proposals.sql',
      'club_event_arrangements.sql','club_event_lifecycle.sql','university_moderation.sql','club_event_frontend_reads.sql']) {
      await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'))
      console.log('PASS after Stage 0',name)
    }
    // Same-session queued requests exercise stale-version handling, not native
    // independent-session locks. Keep identity fixed during each Promise.all.
    const q = async (sql,args=[]) => (await db.query(sql,args)).rows
    const [{ leader,officer }] = await q('select gen_random_uuid() leader,gen_random_uuid() officer')
    await q("insert into auth.users values($1,'queued-leader@sd.taylors.edu.my',now()),($2,'queued-officer@sd.taylors.edu.my',now())",[leader,officer])
    const [{ id: application }] = await q("insert into club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at) values($1,'Queued proposal','Serialized request fixture','approved',$1,now()) returning id",[leader])
    const [{ id: club }] = await q("insert into clubs(application_id,leader_id,name,description) values($1,$2,'Queued proposal','Serialized request fixture') returning id",[application,leader])
    await q("insert into club_membership_terms(club_id,student_id,started_at) values($1,$2,now()-interval '1 day')",[club,officer])
    await q("select set_config('request.jwt.claim.sub',$1,false)",[leader])
    await db.exec('set role authenticated')
    const [{ id: appointment }] = await q("select appoint_club_officer($1,$2,'Basic',false,false) id",[club,officer])
    await q("select set_config('request.jwt.claim.sub',$1,false)",[officer])
    await q("select respond_to_club_officer_appointment($1,'accept')",[appointment])
    const [{ id: proposal }] = await q("select submit_club_event_proposal($1,'Queued concept','Body','public','off_campus','open',0) id",[club])
    const edits = await Promise.allSettled([
      q("select edit_club_event_proposal($1,1,'First edit','Body','public','off_campus','open',0)",[proposal]),
      q("select edit_club_event_proposal($1,1,'Second edit','Body','public','off_campus','open',0)",[proposal]),
    ])
    assert.equal(edits.filter(x=>x.status==='fulfilled').length,1)
    assert.equal(edits.find(x=>x.status==='rejected').reason.code,'PT409')
    assert.equal((await q('select version from get_club_event_proposal($1)',[proposal]))[0].version,2)
    await q("select set_config('request.jwt.claim.sub',$1,false)",[leader])
    const decisions = await Promise.allSettled([
      q("select review_club_event_proposal($1,2,'accept','Queued approval')",[proposal]),
      q("select cancel_club_event_proposal($1,2,'Queued cancellation')",[proposal]),
    ])
    assert.equal(decisions.filter(x=>x.status==='fulfilled').length,1)
    assert.equal(decisions.find(x=>x.status==='rejected').reason.code,'PT409')
    assert.equal((await q('select status from get_club_event_proposal($1)',[proposal]))[0].status,'arrangements')
    assert.equal((await q('select * from get_club_event_proposal_history($1)',[proposal])).length,3)
    console.log('PASS queued edits and accept/cancel requests: one winner and no duplicate audit (serialized engine)')
    const [{ v: arrangedVersion }] = await q("select save_club_event_arrangements($1,3,'Capacity queue','Body','public','off_campus',now()+interval '1 day',now()+interval '2 days',null,'External location',1,1,'open',0) v",[proposal])
    const [{ id: capacityEvent }] = await q('select publish_off_campus_club_event($1,$2) id',[proposal,arrangedVersion])
    await q("select set_config('request.jwt.claim.sub',$1,false)",[officer])
    const capacityRequests = await Promise.allSettled([
      q('select issue_club_event_invitation($1,$2) id',[capacityEvent,leader]),
      q('select register_for_club_event($1)',[capacityEvent]),
    ])
    assert.equal(capacityRequests.filter(x=>x.status==='fulfilled').length,1)
    assert.equal(capacityRequests.find(x=>x.status==='rejected').reason.code,'PT409')
    const capacityOffer = capacityRequests.find(x=>x.status==='fulfilled').value[0].id
    assert.equal((await q("select (get_club_event_participation_details($1)->>'occupied')::int n",[capacityEvent]))[0].n,1)
    await q("select set_config('request.jwt.claim.sub',$1,false)",[leader])
    const acceptCancel = await Promise.all([
      q("select respond_to_club_event_invitation($1,'accept') result",[capacityOffer]),
      q("select cancel_club_event_invitation($1,'Queued cancellation') result",[capacityOffer]),
    ])
    assert.equal(acceptCancel[0][0].result.status,'confirmed')
    assert.equal(acceptCancel[1][0].result.status,'accepted')
    assert.equal((await q('select * from get_club_event_participants($1)',[capacityEvent])).length,1)
    await q('select cancel_club_event_registration($1)',[acceptCancel[0][0].result.registration_id])
    await q("select set_config('request.jwt.claim.sub',$1,false)",[officer])
    assert.equal((await q('select register_for_club_event($1) result',[capacityEvent]))[0].result.status,'confirmed')
    console.log('PASS queued last-slot invitation/registration and accept/cancel: no overbooking (serialized engine)')
    console.log('NOTE: PGlite is serialized; independent-session lock races require native PostgreSQL later.')
  } finally { await db.close() }
})().catch(error => { console.error(error.message,error.code,error.where,error.detail); process.exitCode=1 })
