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
    if (process.env.CAMPUSLINK_TEST_MESSAGING === '1') {
      await db.exec(`create role supabase_auth_admin; alter table public.profiles add column course text;
        create table public.marketplace_listings(id uuid primary key,seller_id uuid,title text,price numeric,status text,image_paths text[]);`)
      await db.exec(fs.readFileSync('supabase/migrations/20261212000100_student_entry_requirements.sql','utf8'))
      const diagnose = async name => {
        const checks = (await db.exec(fs.readFileSync('supabase/diagnostics/'+name+'.sql','utf8'))).flatMap(result=>result.rows)
        assert.equal(checks.find(row=>row.check_name==='Overall')?.passed,true,JSON.stringify(checks))
      }
      await diagnose('preflight_prototype_batch_2')
      for (const migration of ['20261212000300_campuslink_messaging.sql',
        '20261212000400_club_communication_reads.sql','20261212000500_university_announcements.sql']) {
        await db.exec(fs.readFileSync('supabase/migrations/'+migration,'utf8'))
      }
      await diagnose('verify_prototype_batch_2')
      await db.exec(fs.readFileSync('supabase/tests/campuslink_messaging.sql','utf8'))
      console.log('PASS CampusLink messaging scope, listing lifecycle, unread, idempotency and official ownership')
      await db.exec(fs.readFileSync('supabase/tests/campuslink_club_communication.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/tests/university_announcements.sql','utf8'))
      console.log('PASS club contact privacy, automatic groups and official announcement lifecycle')
    }
    if(process.env.CAMPUSLINK_TEST_INTEGRITY_FIXED_REPLAY==='1') {
      await db.exec(fs.readFileSync('supabase/migrations/20261129000600_club_event_integrity_execution_context.sql','utf8'))
      console.log('CHECK running existing SQL suites with corrected integrity execution context')
    }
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
    for(const name of ['20261127000100_club_announcement_interactions.sql','20261127000200_club_event_venue_requests.sql','20261127000300_club_event_photos.sql']) {
      await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));console.log('PASS new migration',name)
    }
    for(const name of ['club_post_images.sql','club_post_image_download_operations.sql','club_event_proposals.sql','club_event_arrangements.sql','club_event_lifecycle.sql','university_moderation.sql','club_event_frontend_reads.sql']) {
      await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'));console.log('PASS after Club Home migrations',name)
    }
    await db.exec(fs.readFileSync('supabase/tests/club_home_interactions.sql','utf8'))
    if (process.env.CAMPUSLINK_TEST_EVENT_DASHBOARD === '1') {
      await db.exec(fs.readFileSync('supabase/migrations/20261128000100_club_leader_event_dashboard.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/tests/club_leader_event_dashboard.sql','utf8'))
      console.log('PASS proposed Leader dashboard read: authorization, drafts, reviews, publication and pagination')
    }
    if (process.env.CAMPUSLINK_TEST_CLUB_APPLICATION_HISTORY === '1') {
      await db.exec(fs.readFileSync('supabase/migrations/20261128000200_club_application_history_reads.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/tests/club_application_history_reads.sql','utf8'))
      console.log('PASS proposed application history read: administrator authorization, privacy, filters, stable paging and original decisions')
    }
    if (process.env.CAMPUSLINK_TEST_EVENT_ADMIN_REDESIGN === '1') {
      // Existing private-planning administrator assertions predate the new
      // official-only boundary. Run them on their intended schema, then verify
      // the changed boundary and actual public approval paths below.
      for (const name of ['club_event_venue_requests_review.sql','club_event_photos_review.sql']) {
        await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'))
        console.log('PASS before administration read boundary',name)
      }
      for (const name of ['20261128000300_official_event_administration_reads.sql','20261128000400_club_event_venue_buffers.sql']) {
        if (name.startsWith('20261128000400')) await db.exec(fs.readFileSync('supabase/tests/event_venue_buffer_backfill.sql','utf8'))
        await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8')); console.log('PASS proposed migration',name)
      }
      await db.exec(fs.readFileSync('supabase/tests/event_administration_redesign.sql','utf8'))
      console.log('PASS official Event privacy, review cases, reservation buffers, rollback and authorization')
      if (process.env.CAMPUSLINK_TEST_VENUE_CREATION === '1') {
        await db.exec(fs.readFileSync('supabase/tests/venue_creation_with_buffers.sql','utf8'))
        console.log('PASS authenticated venue creation, initialization ownership/RLS, audit and trigger failure rollback')
      }
      const [fixture] = (await db.query('select e.plan_id,e.published_by from event_buffer_backfill_fixture f join club_events e on e.id=f.event_id')).rows
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[fixture.published_by])
      await db.exec('set role authenticated')
      const contracts = {}
      for (const name of ['get_admin_club_event_plan','get_admin_published_club_event','get_admin_club_event_revisions','get_admin_club_event_audit']) {
        const rows = (await db.query(`select ${name}($1) data`,[fixture.plan_id])).rows
        contracts[name] = name.endsWith('_revisions') || name.endsWith('_audit') ? rows.map(x=>x.data) : rows[0].data
      }
      for (const name of ['get_admin_published_club_events','get_admin_club_event_review_cases']) {
        contracts[name] = (await db.query(name==='get_admin_club_event_review_cases'
          ? "select get_admin_club_event_review_cases('responses') data" : 'select get_admin_published_club_events() data')).rows.map(x=>x.data)
      }
      contracts.get_admin_event_administration_version = (await db.query('select get_admin_event_administration_version() data')).rows[0].data
      await db.exec('reset role')
      const { validateOfficialAdminContracts } = await import('../../tests/helpers/validateOfficialAdminContracts.mjs')
      await validateOfficialAdminContracts(contracts,fixture.plan_id)
      console.log('PASS real local SQL payloads through existing administrator frontend response validators')
      if(process.env.CAMPUSLINK_TEST_VENUE_CALENDAR==='1'){
        await db.exec(fs.readFileSync('supabase/migrations/20261129000200_university_venue_calendar_reads.sql','utf8'))
        const beforeHours=(await db.query('select id::text,to_jsonb(b) row from public.club_event_reservations b order by id')).rows
        await db.exec(fs.readFileSync('supabase/migrations/20261129000300_university_venue_operating_hours.sql','utf8'))
        assert.deepEqual((await db.query('select id::text,to_jsonb(b) row from public.club_event_reservations b order by id')).rows,beforeHours,'Hours policy rewrote historical bookings')
        await db.exec(fs.readFileSync('supabase/tests/university_venue_calendar.sql','utf8'))
        console.log('PASS venue calendar, pending requests, operating boundaries, approval/configuration rollback, legacy preservation and authorization')
      }
    }
    if(process.env.CAMPUSLINK_TEST_REVIEW_VENUE_NAMES==='1'){
      await db.exec(fs.readFileSync('supabase/migrations/20261129000400_club_event_review_venue_names.sql','utf8'))
      if(process.env.CAMPUSLINK_TEST_REVIEW_DISPLAY==='1')await db.exec(fs.readFileSync('supabase/migrations/20261129000500_club_event_review_display.sql','utf8'))
      const reviewNamesTest=fs.readFileSync('supabase/tests/club_event_review_venue_names.sql','utf8')
      if(process.env.CAMPUSLINK_TEST_REVIEW_DISPLAY==='1'){
        await db.exec(reviewNamesTest.replace(/rollback;\s*$/,''))
        const rows=(await db.query('select payload from review_display_contracts')).rows.map(row=>row.payload)
        const {validateReviewDisplayContracts}=await import('../../tests/helpers/validateReviewDisplayContracts.mjs')
        await validateReviewDisplayContracts(rows)
        await db.exec('rollback')
        console.log('PASS actual allowlisted SQL payloads through frontend validators; future-column exclusion, null reviews and role separation')
      }else await db.exec(reviewNamesTest)
      console.log('PASS historical suggested venue names, disabled venues, scoped access and validation')
    }
    if(process.env.CAMPUSLINK_TEST_DEFERRED_PERMISSIONS==='1') await require('./event_deferred_permissions.cjs')(db,fs)
    if(process.env.CAMPUSLINK_TEST_CANCELLATION_REQUESTS==='1') {
      await db.exec(fs.readFileSync('supabase/migrations/20261129000700_club_event_cancellation_requests.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/tests/club_event_cancellation_requests.sql','utf8'))
      console.log('PASS administrative cancellation requests: authorization, private notices, frozen Events, duplicates, unchanged bookings, cancellation, succession and rollback')
    }
    if(process.env.CAMPUSLINK_TEST_CANCELLATION_LIFECYCLE==='1') {
      await db.exec(fs.readFileSync('supabase/migrations/20261203000100_club_leader_event_dashboard_published_view.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/tests/club_event_cancellation_lifecycle_backfill.sql','utf8'))
      const lifecycleQuery=async(sql,args=[]) => (await db.query(sql,args)).rows
      const previewSource=fs.readFileSync('supabase/diagnostics/preview_club_event_cancellation_request_lifecycle.sql','utf8')
      await db.exec(previewSource) // validate the entire read-only script and pre-install guard
      const previewSql=previewSource.split('-- preview-query-begin')[1].split('-- preview-query-end')[0]
      const metadataSql="select oid::regprocedure::text signature,proowner,proacl::text,prosecdef,proconfig from pg_proc where oid in ('public.request_club_event_cancellation(uuid,bigint,text)'::regprocedure,'public.get_club_event_cancellation_requests(uuid,uuid,boolean,integer,integer)'::regprocedure,'public.get_club_leader_event_dashboard(uuid,text,text,integer,integer)'::regprocedure) order by 1"
      const beforeOwnership=await lifecycleQuery(metadataSql)
      await db.exec('begin transaction read only')
      const predictions=await lifecycleQuery(previewSql)
      await db.exec('commit')
      const [fixture]=await lifecycleQuery('select * from cancellation_lifecycle_test.fixture')
      assert.equal(predictions.find(row=>row.event_id===fixture.rescheduled).predicted_outcome,'resolved_by_reschedule')
      assert.equal(predictions.find(row=>row.event_id===fixture.unchanged).predicted_outcome,'pending')
      assert.equal(predictions.find(row=>row.event_id===fixture.admin_rescheduled).predicted_outcome,'resolved_by_reschedule')
      await db.exec(fs.readFileSync('supabase/migrations/20261204000100_club_event_cancellation_request_lifecycle.sql','utf8'))
      await assert.rejects(db.exec(previewSource),/PRE-INSTALL only/)
      await db.exec('rollback') // preview guard aborted its read-only transaction as intended
      assert.deepEqual(await lifecycleQuery(metadataSql),beforeOwnership,'Replaced RPC ownership, grants, definer and search_path unchanged')
      assert.equal((await lifecycleQuery('select count(*) n from public.club_event_cancellation_request_outcomes'))[0].n,0,'Schema cutover does not scan/materialize historical outcomes')
      await db.exec(fs.readFileSync('supabase/maintenance/reconcile_club_event_cancellation_requests.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/maintenance/reconcile_club_event_cancellation_requests.sql','utf8'))
      assert.equal((await lifecycleQuery('select count(*) n from public.club_event_cancellation_request_outcomes'))[0].n,2,'Separate backfill is idempotent')
      for(const row of predictions){
        const [actual]=await lifecycleQuery('select campuslink_private.cancellation_request_state($1,statement_timestamp()) state',[row.request_id])
        assert.equal(actual.state,row.predicted_outcome,'Read-only preview agrees with post-backfill state')
      }
      await db.exec(fs.readFileSync('supabase/tests/club_event_cancellation_lifecycle.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/tests/club_event_cancellation_lifecycle_boundaries.sql','utf8'))
      await db.exec(fs.readFileSync('supabase/diagnostics/verify_club_event_cancellation_request_lifecycle.sql','utf8'))
      console.log('PASS cancellation request outcomes, ownership, rescheduling, backfill, rollback and published overlap')
      const reclamationSql=fs.readFileSync('supabase/migrations/20261204000200_club_event_venue_reclamation.sql','utf8')
      const replacements=Array.from(reclamationSql.matchAll(/^CREATE OR REPLACE FUNCTION (\w+)\.(\w+)\(/gm),m=>m[1]+'.'+m[2])
      const reclamationMetadata=() => lifecycleQuery("select p.oid::regprocedure::text signature,proowner,proacl::text,prosecdef,proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname||'.'||p.proname=any($1::text[]) order by 1",[replacements])
      const beforeReclamation=await reclamationMetadata()
      await db.exec(reclamationSql)
      assert.deepEqual(await reclamationMetadata(),beforeReclamation,'Existing function security metadata stays identical')
      const verification=await db.exec(fs.readFileSync('supabase/diagnostics/verify_club_event_venue_reclamation.sql','utf8'))
      const checks=verification.flatMap(result=>result.rows)
      assert.equal(checks.length,13)
      for(const check of checks) assert.equal(check.passed,true,check.check_name)
      await db.exec(fs.readFileSync('supabase/tests/club_event_venue_reclamation.sql','utf8'))
      console.log('PASS venue reclamation, reservation reuse, fixed deadline, privacy and administrator cancellation')
      if (process.env.CAMPUSLINK_TEST_EVENT_EXECUTION==='1') {
        const executionSql=fs.readFileSync('supabase/migrations/20261204000300_club_event_execution.sql','utf8')
        const executionReplacements=Array.from(executionSql.matchAll(/^CREATE OR REPLACE FUNCTION (\w+)\.(\w+)\(/gm),m=>m[1]+'.'+m[2])
        const executionMetadata=() => lifecycleQuery("select p.oid::regprocedure::text signature,proowner,proacl::text,prosecdef,proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname||'.'||p.proname=any($1::text[]) order by 1",[executionReplacements])
        const [legacyOfficer] = await lifecycleQuery(`with actor as (
          insert into auth.users(id,email,email_confirmed_at)
          values(gen_random_uuid(),'exec-upgrade-officer@sd.taylors.edu.my',clock_timestamp()) returning id
        ), term as (
          insert into public.club_membership_terms(club_id,student_id,started_at)
          select f.club,actor.id,clock_timestamp()-interval '1 day' from actor cross join cancellation_lifecycle_test.fixture f
          returning student_id
        )
        select f.club,f.leader,term.student_id from term cross join cancellation_lifecycle_test.fixture f`)
        await lifecycleQuery("select set_config('request.jwt.claim.sub',$1,false)",[legacyOfficer.leader])
        const [legacyAppointment] = await lifecycleQuery("select public.appoint_club_officer($1,$2,'Upgrade regression officer',false,false) id",
          [legacyOfficer.club,legacyOfficer.student_id])
        await lifecycleQuery("select set_config('request.jwt.claim.sub',$1,false)",[legacyOfficer.student_id])
        await lifecycleQuery("select public.respond_to_club_officer_appointment($1,'accept')",[legacyAppointment.id])
        const beforeExecution=await executionMetadata()
        await db.exec(executionSql)
        assert.deepEqual(await executionMetadata(),beforeExecution,'Execution upgrade preserves existing function ownership and permissions')
        const [legacyFlags] = await lifecycleQuery('select propose_events,invite_event_participants,withdraw_event_invitations,remove_event_participants,manage_event_attendance,register_event_walk_ins from public.club_officer_appointments where id=$1',[legacyAppointment.id])
        assert.deepEqual(legacyFlags,{propose_events:true,invite_event_participants:true,withdraw_event_invitations:true,remove_event_participants:true,manage_event_attendance:false,register_event_walk_ins:false})

        const [upgradeAudit] = await lifecycleQuery('select legacy_upgrade,actor_id from campuslink_private.event_officer_permission_audit where appointment_id=$1',[legacyAppointment.id])
        assert.deepEqual(upgradeAudit,{legacy_upgrade:true,actor_id:null})
        const rosterPreflight=fs.readFileSync('supabase/diagnostics/preflight_club_event_attendance_roster.sql','utf8')
        const checkRosterPreflight=async expected=>{
          const rows=(await db.exec(rosterPreflight)).flatMap(result=>result.rows)
          assert.equal(rows.find(row=>row.check_name==='Overall')?.result,expected,JSON.stringify(rows.filter(row=>row.result==='FAIL')))
        }
        await checkRosterPreflight('PASS')
        await db.exec(fs.readFileSync('supabase/migrations/20261211000100_club_event_attendance_roster.sql','utf8'))
        await checkRosterPreflight('FAIL')
        await db.exec(fs.readFileSync('supabase/tests/club_event_execution.sql','utf8'))
        await db.exec(fs.readFileSync('supabase/tests/club_event_attendance_roster.sql','utf8'))
        const rosterChecks=(await db.exec(fs.readFileSync('supabase/diagnostics/verify_club_event_attendance_roster.sql','utf8'))).flatMap(result=>result.rows)
        assert.deepEqual(rosterChecks.map(row=>row.passed),[true,true,true])
        console.log('PASS attendance roster pagination, lifecycle, privilege checks and role isolation')
        const executionChecks=(await db.exec(fs.readFileSync('supabase/diagnostics/verify_club_event_execution.sql','utf8'))).flatMap(result=>result.rows)
        assert.equal(executionChecks.length,8)
        for(const check of executionChecks) assert.equal(check.passed,true,check.check_name)
        await db.exec(fs.readFileSync('supabase/tests/club_event_venue_reclamation.sql','utf8'))
        console.log('PASS Event execution, attendance, installation checks and post-upgrade venue reclamation')
      }
    }
    console.log('PASS new Club Home SQL regressions')
    if (process.env.CAMPUSLINK_TEST_VENUE_REQUESTS === '1') {
      await db.exec(fs.readFileSync('supabase/tests/club_event_venue_requests_review.sql','utf8'))
      console.log('PASS targeted venue request review regressions')
    }
    if (process.env.CAMPUSLINK_TEST_EVENT_PHOTOS === '1') {
      await db.exec(fs.readFileSync('supabase/tests/club_event_photos_review.sql','utf8'))
      console.log('PASS targeted Event photo review regressions')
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
    if (process.env.CAMPUSLINK_TEST_EVENT_EXECUTION==='1') {
      await q("select set_config('request.jwt.claim.sub',$1,false)",[leader])
      await q('select set_club_event_permission_flags($1,$2,false,false,true,true,false,false)',[club,appointment])
      await q("select set_config('request.jwt.claim.sub',$1,false)",[officer])
    }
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
    if (process.env.CAMPUSLINK_TEST_CANCELLATION_REQUESTS === '1') {
      await db.exec('reset role')
      const [{ id: noticeAdmin }] = await q('select gen_random_uuid() id')
      await q("insert into auth.users values($1,'queued-notice-admin@sd.taylors.edu.my',now())",[noticeAdmin])
      await q('insert into campuslink_private.platform_administrators(user_id) values($1)',[noticeAdmin])
      const [{ version: expected, snapshot }] = await q('select version,to_jsonb(e) snapshot from club_events e where id=$1',[capacityEvent])
      await q("select set_config('request.jwt.claim.sub',$1,false)",[noticeAdmin])
      await db.exec('set role authenticated')
      const requests = await Promise.allSettled([
        q("select request_club_event_cancellation($1,$2,'First request')",[capacityEvent,expected]),
        q("select request_club_event_cancellation($1,$2,'Second request')",[capacityEvent,expected]),
      ])
      assert.equal(requests.filter(r=>r.status==='fulfilled').length,1)
      assert.equal(requests.find(r=>r.status==='rejected').reason.code,'PT409')
      await db.exec('reset role')
      assert.deepEqual((await q('select to_jsonb(e) snapshot from club_events e where id=$1',[capacityEvent]))[0].snapshot,snapshot)
      assert.equal((await q('select count(*)::int n from club_event_cancellation_requests where event_id=$1',[capacityEvent]))[0].n,1)
      console.log('PASS queued cancellation notices: one immutable record and unchanged Event (serialized engine)')
    }
    if (process.env.CAMPUSLINK_TEST_VENUE_REQUESTS === '1') {
      await db.exec('reset role')
      const [{ id: reviewAdmin }] = await q('select gen_random_uuid() id')
      await q("insert into auth.users values($1,'queued-venue-admin@sd.taylors.edu.my',now())",[reviewAdmin])
      await q('insert into campuslink_private.platform_administrators(user_id) values($1)',[reviewAdmin])
      await q("select set_config('request.jwt.claim.sub',$1,false)",[leader])
      const [{ id: requestPlan }] = await q("select create_leader_event_plan($1,'Queued venue','Body','public','on_campus','open',0) id",[club])
      const [{ v: requestVersion }] = await q("select save_club_event_arrangements_request($1,1,'Queued venue','Body','public','on_campus',now()+interval '60 days',now()+interval '60 days 2 hours',null,null,5,10,'open',0,'LT21') v",[requestPlan])
      const [{ id: requestRevision }] = await q('select submit_club_event_arrangements($1,$2) id',[requestPlan,requestVersion])
      const [{ version: reviewVersion }] = await q('select version from club_event_plans where id=$1',[requestPlan])
      await q("select set_config('request.jwt.claim.sub',$1,false)",[reviewAdmin])
      const [{ id: raceVenue }] = await q("select save_club_event_venue(null,null,'Queued venue',20,true,'External office','Fixture') id")
      await db.exec('set role authenticated')
      const reviews = await Promise.allSettled([
        q("select review_club_event_venue_request($1,$2,$3,'approved','Approved','External checked',true)",[requestRevision,reviewVersion,raceVenue]),
        q("select review_club_event_venue_request($1,$2,null,'rejected','Rejected')",[requestRevision,reviewVersion]),
      ])
      assert.equal(reviews.filter(r=>r.status==='fulfilled').length,1)
      assert.equal(reviews.find(r=>r.status==='rejected').reason.code,'PT409')
      await db.exec('reset role')
      const [{ total,unique_revisions }] = await q('select count(*) total,count(distinct x.revision_id) unique_revisions from club_event_reviews x join club_event_revisions r on r.id=x.revision_id where r.plan_id=$1',[requestPlan])
      assert.equal(total,unique_revisions)
      const [{ n: publishedCount }] = await q('select count(*) n from club_events where plan_id=$1',[requestPlan])
      assert.ok(publishedCount<=1)
      console.log('PASS queued venue approval/rejection: one winner, no duplicate decisions/publication (serialized engine)')
    }
    if (process.env.CAMPUSLINK_TEST_EVENT_PHOTOS === '1') {
      await db.exec('reset role')
      await q("select set_config('request.jwt.claim.sub',$1,false)",[leader])
      const [{id: mediaPlan}] = await q("select create_leader_event_plan($1,'Photo queue','Body','public','off_campus','open',0) id",[club])
      const [{v: mediaVersion}] = await q("select save_club_event_arrangements_request($1,1,'Photo queue','Body','public','off_campus',now()+interval '90 days',now()+interval '90 days 2 hours',null,'External Hall',1,2,'open',0,null) v",[mediaPlan])
      const [{id: mediaEvent}] = await q('select publish_off_campus_club_event($1,$2) id',[mediaPlan,mediaVersion])
      const [reservation] = await q("select * from reserve_club_event_image($1,'image/jpeg')",[mediaPlan])
      await q("insert into storage.objects(bucket_id,name,metadata) values('club-event-images',$1,$2::jsonb)",[reservation.path,JSON.stringify({mimetype:'image/jpeg',size:100})])
      const [schedule] = await q('select r.starts_at::text starts,r.ends_at::text ends from club_events e join club_event_revisions r on r.id=e.effective_revision_id where e.id=$1',[mediaEvent])
      await db.exec('set role authenticated')
      const mutations = await Promise.allSettled([
        q("select revise_published_club_event_media($1,1,'Photo queue','Body','public','off_campus',$2,$3,null,'External Hall',1,2,'open',0,'Photo queue test',array[$4]::uuid[]) result",[mediaEvent,schedule.starts,schedule.ends,reservation.image_id]),
        q('select * from get_club_event_image_cleanup($1)',[mediaPlan]),
      ])
      assert.equal(mutations[1].status,'fulfilled')
      if(mutations[0].status==='rejected')assert.equal(mutations[0].reason.code,'PT422')
      await db.exec('reset role')
      assert.equal((await q('select count(*) n from club_event_revision_images x join club_event_images i on i.id=x.image_id where i.plan_id=$1 and i.retired_at is not null',[mediaPlan]))[0].n,0)
      assert.equal((await q('select count(*) n from campuslink_private.club_event_photo_revision_intents where plan_id=$1',[mediaPlan]))[0].n,0)
      console.log('PASS queued photo revision/cleanup: no retired attachment or leaked intent (serialized engine)')
    }
    if (process.env.CAMPUSLINK_TEST_IDENTITY_PHOTOS === '1') {
      await db.exec('reset role')
      // Match the hosted Storage bucket RLS flag for this compatibility replay.
      await db.exec('alter table storage.buckets enable row level security')
      const beforeIdentityPhotos = await fingerprint()
      for (const name of ['20261205000100_identity_photo_foundation.sql','20261205000200_identity_photo_storage.sql']) {
        await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'))
      }
      const existingIdentityPhotoKeys = new Set(beforeIdentityPhotos.map(row => `${row.kind}:${row.id}`))
      const existingAfterIdentityPhotos = (await fingerprint()).filter(row => existingIdentityPhotoKeys.has(`${row.kind}:${row.id}`))
      assert.deepEqual(existingAfterIdentityPhotos, beforeIdentityPhotos, 'An existing policy or function changed during identity-photo installation')
      for (const name of ['club_post_images.sql','club_post_image_download_operations.sql','identity_photo_foundation.sql']) {
        await db.exec(fs.readFileSync('supabase/tests/'+name,'utf8'))
        console.log('PASS after identity photo migrations',name)
      }
    }
    console.log('NOTE: PGlite is serialized; independent-session lock races require native PostgreSQL later.')
  } finally { await db.close() }
})().catch(error => { console.error(error.message,error.code,error.where,error.detail); process.exitCode=1 })
