import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { authorizationCatalog, verifyAuthorizationCatalog, exercisePhase2Review } from './phase2_account_review_native.mjs'
import { exercisePhase3 } from './phase3_administrator_native.mjs'
import { verifyMarketplaceReview } from './marketplace_review_native.mjs'
import { verifyMarketplaceFinal } from './marketplace_final_native.mjs'
import { verifyModerationNative } from './phase6_moderation_native.mjs'
import { verifyModerationReview } from './phase6_moderation_review_native.mjs'
import { verifyStudentGovernance } from './phase7a_student_governance_native.mjs'

// Pass the local module entry for the optional embedded-postgres package.
if (!process.argv[2]) throw Error('Provide the local embedded-postgres entry path.')
const {default:EmbeddedPostgres}=await import(pathToFileURL(resolve(process.argv[2])).href)
const clusterDir=await mkdtemp(resolve('temp','batch3-native-'))
const cluster=new EmbeddedPostgres({
  databaseDir:resolve(clusterDir,'cluster'),port:Number(process.argv[3]||55430),password:randomUUID(),
  autoRehydrateSymlinks:true,initdbFlags:['--encoding=UTF8'],postgresFlags:['-h','127.0.0.1'],onLog:()=>{},onError:()=>{},
})
const migrations=(await readdir('supabase/migrations')).sort()
async function install(db,prefix) {
  const name=migrations.find(file=>file.startsWith(prefix))
  assert.ok(name,prefix)
  let sql=await readFile('supabase/migrations/'+name,'utf8')
  if(name.startsWith('20261112000400')) sql=sql.slice(sql.indexOf('begin;'),sql.indexOf('commit;')+7)
  try {await db.query(sql)} catch(error) {throw new Error(name+': '+error.message,{cause:error})}
}
const connect=async()=>{const c=cluster.getPgClient();await c.connect();return c}
const as=async(db,actor)=>{
  await db.query('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor])
}
const owner=db=>db.query('reset role')
const clients=[]
try {
  await cluster.initialise()
  await cluster.start()
  const a=await connect();clients.push(a)
  const b=await connect();clients.push(b)
  const observer=await connect();clients.push(observer)
  assert.match((await a.query('show server_version')).rows[0].server_version,/^17\./)
  await a.query(await readFile('supabase/tests/disposable_club_bootstrap.sql','utf8'))
  for(const file of migrations.filter(file=>file<='20261204000300_club_event_execution.sql'))await install(a,file)
  await a.query(`create role supabase_auth_admin;
    alter table public.profiles add column course text,add column university text,add column email text,
      add column created_at timestamptz default now();
    alter table storage.objects add column owner uuid,add column owner_id text,
      add column created_at timestamptz not null default now();
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values ('marketplace-images','marketplace-images',false,5242880,array['image/jpeg','image/png','image/webp'])
      on conflict (id) do nothing;
    create table public.marketplace_listings(id uuid primary key,seller_id uuid,title text,price numeric,status text,
      image_paths text[] not null default '{}',description text,category text,item_condition text,is_negotiable boolean,
      created_at timestamptz default clock_timestamp());
    alter table public.marketplace_listings enable row level security;
    create function public.get_marketplace_sellers() returns table(id uuid,full_name text,university text)
      language sql stable security definer set search_path='' as $marketplace$select p.id,p.full_name,p.university from public.profiles p
      where campuslink_private.is_verified_student() and exists(select from public.marketplace_listings l where l.seller_id=p.id)$marketplace$;
    alter default privileges for role postgres in schema public grant truncate,references,trigger,maintain on tables to anon,authenticated,service_role;`)
  const ledger=await readFile('docs/prototype-installation-ledger.csv','utf8')
  const ordered=ledger.trim().split(/\r?\n/).slice(1).map(line=>line.split(',')[0])
  assert.equal(ordered.length,14)
  assert.equal(ordered[0],'20261212001200')
  const diagnostic=await readFile('supabase/diagnostics/preflight_application_acl_incremental.sql','utf8')
  const check=async statement=>(await a.query(statement)).flatMap(result=>result.rows)
  const initial=await check(diagnostic)
  assert.equal(initial.filter(row=>row.section==='installation'&&row.status==='PASS').length,13)
  await a.query(`
    create function public.campuslink_admin_programmes() returns boolean language sql as $$select true$$;
    create table campuslink_private.fixture_acl_check(id int);
    alter table campuslink_private.fixture_acl_check enable row level security;
    create role fixture_acl_parent;
    grant select on campuslink_private.fixture_acl_check to fixture_acl_parent;
    grant fixture_acl_parent to authenticated;
    grant update(id) on campuslink_private.fixture_acl_check to supabase_auth_admin;
    create table public.venue_fixture_acl_check(id int);
    alter table public.venue_fixture_acl_check enable row level security;
    grant delete on public.venue_fixture_acl_check to public;
  `)
  const drift=await check(diagnostic)
  assert.ok(drift.some(row=>row.section==='installation'&&row.details.version==='20261212000800'&&row.status==='BLOCKER'))
  assert.ok(drift.some(row=>row.section==='table ACL'&&row.details.table==='campuslink_private.fixture_acl_check'
    &&row.details.role==='authenticated'&&row.details.effective.includes('SELECT')&&row.status==='BLOCKER'))
  assert.ok(drift.some(row=>row.section==='column ACL'&&row.details.table==='campuslink_private.fixture_acl_check'
    &&row.details.role==='supabase_auth_admin'&&row.details.effective.includes('UPDATE')&&row.status==='BLOCKER'))
  assert.ok(drift.some(row=>row.section==='table ACL'&&row.details.table==='public.venue_fixture_acl_check'
    &&row.details.role==='anon'&&row.details.effective.includes('DELETE')&&row.status==='BLOCKER'))
  await a.query(`
    drop function public.campuslink_admin_programmes();
    drop table campuslink_private.fixture_acl_check,public.venue_fixture_acl_check;
    revoke fixture_acl_parent from authenticated;
    drop role fixture_acl_parent;
  `)
  for(const version of ordered) await install(a,version)
  const installed=await check(diagnostic.replace('array[]::text[]',`array[${ordered.map(version=>"'"+version+"'").join(',')}]::text[]`))
  const checks=installed.filter(row=>row.section==='installation'||row.section==='function ACL')
  assert.equal(checks.filter(row=>row.section==='installation'&&row.status==='PASS').length,13,JSON.stringify(checks))
  assert.ok(checks.every(row=>row.status==='PASS'||row.status==='EXPECTED PRIVILEGE'),JSON.stringify(checks))
  for(const name of ['verify_public_relation_defaults','verify_marketplace_security','verify_club_event_attendance_roster',
    'verify_academic_forums','verify_prototype_batch_2','verify_prototype_batch_3']){
    const rows=await check(await readFile('supabase/diagnostics/'+name+'.sql','utf8'))
    assert.ok(rows.length && rows.every(row=>row.status==='PASS'||row.result==='PASS'||row.passed===true),
      name+': '+JSON.stringify(rows))
  }
  console.log('PASS complete 14-migration ordered replay on the disposable native baseline, partial installation checks and effective routine ACLs')
  const [admin,leader,officer,member,guest,club,item,announcement,question]=Array.from({length:9},randomUUID)
  for(const id of [admin,leader,officer,member,guest]){
    await a.query("insert into auth.users values($1,$2,clock_timestamp())",[id,id+'@sd.taylors.edu.my'])
    await a.query("insert into public.profiles(id,full_name,course) values($1,'Synthetic fixture','Computing')",[id])
  }
  await a.query('insert into campuslink_private.platform_administrators(user_id) values($1)',[admin])
  const {id:application}=(await a.query("insert into public.club_applications(applicant_id,name,description) values($1,'Synthetic Club','Concurrency fixture only') returning id",[leader])).rows[0]
  await a.query("insert into public.clubs(id,application_id,leader_id,name,description) values($1,$2,$3,'Synthetic Club','Concurrency fixture only')",[club,application,leader])
  await a.query("insert into public.club_membership_settings values($1,'restricted',6,0)",[club])
  const terms={}
  for(const id of [officer,member]){
    terms[id]=(await a.query("insert into public.club_membership_terms(club_id,student_id,started_at) values($1,$2,clock_timestamp()-interval '1 day') returning id",[club,id])).rows[0].id
  }
  await a.query("insert into public.club_officer_appointments(club_id,student_id,membership_term_id,appointed_by,title,manage_invitations,status,accepted_at) values($1,$2,$3,$4,'Secretary',true,'accepted',clock_timestamp())",[club,officer,terms[officer],leader])
  await a.query("insert into public.marketplace_listings(id,seller_id,title,price,status) values($1,$2,'Synthetic listing',10,'Available')",[item,leader])
  const open=async(db,actor,kind,subject,to=null)=>{await as(db,actor);const row=(await db.query('select public.open_campuslink_message($1,$2,$3) as id',[kind,subject,to])).rows[0];await owner(db);return row.id}
  const official=await open(a,admin,'university',guest,guest)
  const market=await open(a,guest,'marketplace',item)
  const enquiry=await open(a,guest,'membership',club,officer)
  const send=(db,scope,clubId,thread,body,request=randomUUID())=>db.query(
    "select public.campuslink_message_mutation($1,$2,$3,'send',p_body=>$4,p_request=>$5) id",[scope,clubId,thread,body,request])
  await as(a,member)
  const first=(await send(a,'student',null,club,'Synthetic group message')).rows[0].id
  await owner(a)
  async function race(label,hold,contender,expected) {
    await a.query('begin')
    try {
      const committed=await hold()
      const result=contender().then(value=>({value}),error=>({error}))
      let waiting=false
      for(let round=0;round<100&&!waiting;round++){
        waiting=(await observer.query("select wait_event_type='Lock' as blocked from pg_stat_activity where pid=$1",[b.processID])).rows[0]?.blocked
        if(!waiting)await sleep(20)
      }
      assert.equal(waiting,true,label+' did not encounter a native lock')
      await a.query('commit')
      await expected(await result,committed)
      console.log('PASS native '+label)
    } catch(error) {await a.query('rollback').catch(()=>{});throw error}
    finally {await owner(a);await owner(b)}
  }
  const denied=(outcome)=>assert.equal(outcome.error?.code,'42501')
  const conflict=(outcome)=>assert.equal(outcome.error?.code,'PT409')
  await as(b,officer)
  await race('Officer invitation authority revocation',async()=>{
    await a.query('select id from public.clubs where id=$1 for update',[club])
    return a.query('update public.club_officer_appointments set manage_invitations=false where club_id=$1 and student_id=$2',[club,officer])
  },()=>send(b,'club',club,enquiry,'Must be denied'),denied)
  await as(b,leader)
  await race('leadership transfer during moderation',
    ()=>a.query('update public.clubs set leader_id=$2,leadership_revision=gen_random_uuid() where id=$1',[club,officer]),
    ()=>b.query("select public.campuslink_message_mutation('student',null,$1,'moderate',p_id=>$2,p_version=>1,p_body=>'Synthetic reason')",[club,first]),denied)
  await as(b,member)
  await race('membership revocation during group send',async()=>{
    await a.query('select id from public.clubs where id=$1 for update',[club])
    return a.query("update public.club_membership_terms set ended_at=clock_timestamp(),end_reason='removed' where id=$1",[terms[member]])
  },()=>send(b,'student',null,club,'Must be denied'),denied)
  await as(b,member)
  await assert.rejects(b.query("select public.campuslink_message_history('student',null,$1)",[club]),{code:'42501'})
  await owner(b)
  await as(b,admin)
  await race('administrator revocation during official sending',
    ()=>a.query('delete from campuslink_private.platform_administrators where user_id=$1',[admin]),
    ()=>send(b,'administrator',null,official,'Must be denied'),denied)
  await a.query('insert into campuslink_private.platform_administrators(user_id) values($1)',[admin])
  await as(b,guest)
  await race('listing status transition during submission',
    ()=>a.query("update public.marketplace_listings set status='Sold' where id=$1",[item]),
    ()=>send(b,'student',null,market,'Must be denied'),denied)
  await a.query("update public.marketplace_listings set status='Available' where id=$1",[item])
  const request=randomUUID()
  await as(a,guest);await as(b,guest)
  await race('duplicate concurrent retry',
    ()=>send(a,'student',null,market,'Retry once',request),
    ()=>send(b,'student',null,market,'Retry once',request),
    (outcome,original)=>assert.equal(outcome.value?.rows[0].id,original.rows[0].id))
  await as(a,guest)
  const unread=(await send(a,'student',null,market,'First incoming')).rows[0].id
  await as(b,leader)
  await race('concurrent arrival and read update',
    ()=>send(a,'student',null,market,'Second incoming'),
    ()=>b.query("select public.campuslink_message_mutation('student',null,$1,'read',p_seen=>array[$2]::bigint[])",[market,unread]),
    outcome=>assert.ok(outcome.value))
  await as(b,leader)
  const inbox=(await b.query("select public.campuslink_message_inbox('student') box")).rows[0].box
  assert.equal(inbox.threads.find(thread=>thread.id===market).unread,true)
  await as(a,admin)
  await a.query("select public.save_university_announcement($1,0,'draft','Synthetic draft','Draft body')",[announcement])
  await as(b,admin)
  await race('announcement publication against a stale edit',
    ()=>a.query("select public.save_university_announcement($1,1,'publish','Published title','Published body')",[announcement]),
    ()=>b.query("select public.save_university_announcement($1,1,'draft','Stale draft','Stale body')",[announcement]),conflict)
  await as(a,guest)
  await a.query("select public.write_academic_forum('create',$1,p_title=>'Synthetic question',p_module=>'CS100',p_course=>'Computing',p_body=>'Original body')",[question])
  await as(a,admin);await as(b,guest)
  await race('Forum archive against an author edit',
    ()=>a.query("select public.write_academic_forum('archive',$1,p_expected_version=>1,p_body=>'Synthetic reason')",[question]),
    ()=>b.query("select public.write_academic_forum('edit',$1,p_expected_version=>1,p_title=>'Stale edit',p_module=>'CS100',p_course=>'Computing',p_body=>'Stale body')",[question]),conflict)
  await owner(a)
  await a.query('alter table storage.buckets enable row level security')
  for (const version of ['20261205000100','20261205000200','20261212001300','20261212001400',
    '20261212001500','20261212001600','20261212001700']) await install(a,version)
  await a.query(await readFile('supabase/tests/club_payment_proofs.sql','utf8'))
  console.log('PASS private payment proof submission, review, renewal guard and cleanup eligibility')
  await a.query(await readFile('supabase/tests/club_messaging_peer_avatars.sql','utf8'))
  console.log('PASS scoped peer consent, Club membership, Messaging history and Storage access')
  await a.query('insert into campuslink_private.platform_administrators(user_id) values($1) on conflict do nothing',[admin])
  await as(a,admin)
  await send(a,'administrator',null,official,'Official message retained across account separation')
  await owner(a)
  const accountCheckpoint = () => a.query(`select to_jsonb(p) profile,
    (select to_jsonb(c) from public.clubs c where c.id=$2) club,
    (select to_jsonb(l) from public.marketplace_listings l where l.id=$3) listing,
    (select to_jsonb(t) from campuslink_private.message_threads t where t.id=$4) thread,
    (select jsonb_agg(to_jsonb(m) order by m.id) from campuslink_private.messages m where m.thread_id=$4) messages,
    (select to_jsonb(q) from campuslink_private.academic_questions q where q.id=$5) question,
    (select to_jsonb(u) from auth.users u where u.id=$1) identity
    from public.profiles p where p.id=$1`,[admin,club,item,official,question])
  const before = await accountCheckpoint()
  assert.equal(before.rowCount,1)
  assert.deepEqual(Object.entries(before.rows[0]).filter(([,value])=>value===null).map(([field])=>field),[])
  for (const version of ['20261214000100','20261214000200','20261214000300']) await install(a,version)
  const beforeReview = await authorizationCatalog(a)
  await install(a,'20261214000400')
  verifyAuthorizationCatalog(beforeReview,await authorizationCatalog(a))
  await assert.rejects(a.query('update campuslink_private.account_separation_rollout set strict_administrator_separation=true'),{code:'42501'})
  assert.deepEqual((await accountCheckpoint()).rows,before.rows)
  if (process.argv.includes('--phase3')) {
    const phase3=await exercisePhase3({a,b,as,owner,install,race,legacyAdmin:admin,guest,send})
    if (process.argv.includes('--phase4-foundation')) {
      await owner(a)
      await install(a,'20261214000800')
      await install(a,'20261214000900')
      await install(a,'20261214001000')
      await install(a,'20261214001100')
      await install(a,'20261214001200')
      await install(a,'20261214001300')
      await install(a,'20261214001400')
      await install(a,'20261214001500')
      await as(a,guest)
      await assert.rejects(a.query('select * from public.campuslink_admin_audit()'),{code:'42501'})
      await assert.rejects(a.query('select * from public.campuslink_administrative_decisions()'),{code:'42501'})
      await assert.rejects(a.query('select * from campuslink_private.administrative_decisions'),{code:'42501'})
      await owner(a)
      const {superUser,backup,invited,refreshed,signIn,prepare,confirmed,factor,getSession,activate}=phase3
      const other=randomUUID(), secret=(randomUUID()+randomUUID()).replaceAll('-',''), email='second-operator@example.invalid'
      await signIn(a,superUser,backup)
      await prepare(a,other,'invite',email,'Synthetic second operator',secret)
      await owner(a)
      await a.query("insert into auth.users(id,email,encrypted_password) values($1,$2,'provider placeholder')",[other,email])
      await a.query('update auth.users set raw_app_meta_data=$2 where id=$1',[other,{campuslink_admin_invitation:other}])
      await confirmed(other)
      const otherSession=await getSession(other,await factor(other))
      await signIn(a,other,otherSession)
      await activate(a,other,secret,'Synthetic second operator')
      await owner(a)
      const [plan,eventRevision,event]=Array.from({length:3},randomUUID)
      await a.query(`insert into public.club_event_plans(id,club_id,proposer_id,title,description,audience,campus_kind,registration_mode,status,closed_at)
        values($1,$2,$3,'Synthetic Event','Synthetic fixture','public','off_campus','open','published',clock_timestamp()+interval '1 second')`,[plan,club,leader])
      await a.query(`insert into public.club_event_revisions(id,plan_id,revision_number,title,description,audience,campus_kind,external_location,
        starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
        select $1,$2,1,'Synthetic Event','Synthetic fixture','public','off_campus','Synthetic venue',
          clock_timestamp()+interval '8 days',clock_timestamp()+interval '8 days 1 hour',5,10,'open',$3,$3,leadership_revision
        from public.clubs where id=$4`,[eventRevision,plan,leader,club])
      await a.query('insert into public.club_events(id,plan_id,club_id,effective_revision_id,published_by) values($1,$2,$3,$4,$5)',[event,plan,club,eventRevision,leader])
      await a.query(`insert into public.club_event_audit(plan_id,event_id,actor_id,actor_name_snapshot,action,after_data)
        values($1,$2,$3,'Synthetic Super','reviewed',jsonb_build_object('revision_id',$4::uuid,'decision','approved')),
              ($1,$2,$3,'Synthetic Super','published',jsonb_build_object('revision_id',$4::uuid))`,[plan,event,superUser,eventRevision])
      const revise=async(version,title,capacity)=>{
        await owner(a)
        const row=(await a.query(`select r.*,r.starts_at::text exact_start,r.ends_at::text exact_end,c.leader_id from public.club_events e join public.club_event_revisions r
          on r.id=e.effective_revision_id join public.clubs c on c.id=e.club_id where e.id=$1`,[event])).rows[0]
        await as(a,row.leader_id)
        return a.query(`select public.revise_published_club_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) result`,
          [event,version,title,'Synthetic edited description',row.audience,row.campus_kind,row.exact_start,row.exact_end,row.venue_id,
            row.external_location,row.expected_attendance,capacity,row.registration_mode,row.fee_myr,'Synthetic Leader revision'])
      }
      await assert.rejects(revise(1,'Synthetic material edit',11),{code:'42501'})
      await signIn(a,invited,refreshed)
      const request=async version=>(await a.query('select public.request_club_event_cancellation($1,$2,$3) id',
        [event,version,'Synthetic request'])).rows[0].id
      const withdraw=(id,version)=>a.query('select public.withdraw_club_event_cancellation_request($1,$2,$3)',[id,version,'Synthetic withdrawal'])
      const ordinaryRequest=await request(1)
      await signIn(a,other,otherSession)
      await withdraw(ordinaryRequest,1)
      await signIn(a,superUser,backup)
      const protectedRequest=await request(1)
      await signIn(a,other,otherSession)
      await assert.rejects(withdraw(protectedRequest,1),{code:'42501'})
      await signIn(a,superUser,backup)
      await withdraw(protectedRequest,1)
      await a.query("select public.freeze_club_event($1,1,'Synthetic freeze')",[event])
      await signIn(a,other,otherSession)
      await assert.rejects(a.query("select public.unfreeze_club_event($1,2,'Synthetic forbidden resume')",[event]),{code:'42501'})
      await signIn(a,superUser,backup)
      await a.query("select public.unfreeze_club_event($1,2,'Synthetic authorized resume')",[event])
      const lifecycle=(await a.query('select public.campuslink_administrative_decisions(p_entity_id=>$1) entry',[plan])).rows
      assert.equal(lifecycle[0].entry.reverses_id,lifecycle[1].entry.id)
      assert.equal(lifecycle[0].entry.protected,true)
      await signIn(a,other,otherSession)
      await assert.rejects(a.query("select public.freeze_club_event($1,3,'Synthetic forbidden refreeze')",[event]),{code:'42501'})
      const eventHistory=await a.query("select public.campuslink_administrative_decisions(p_entity_id=>$1,p_entity_type=>'event_plan',p_history=>true) entry",[plan])
      assert.ok(eventHistory.rows.some(row=>row.entry.action==='withdrawn'))
      await assert.rejects(a.query("select public.campuslink_administrative_decisions(p_history=>true,p_entity_type=>'administrator_account',p_entity_id=>$1)",[superUser]),{code:'42501'})
      const makeRequest=async(number,version,newCapacity=null)=>{
        await owner(a)
        const revision=randomUUID(), request=randomUUID()
        const currentLeader=(await a.query('select leader_id,leadership_revision from public.clubs where id=$1',[club])).rows[0]
        await a.query(`insert into public.club_event_revisions(id,plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,external_location,
          starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision)
          select $1,plan_id,$2,id,title,description,audience,campus_kind,external_location,starts_at,ends_at,expected_attendance,
            coalesce($4,capacity),registration_mode,$5,$5,$6 from public.club_event_revisions where id=$3`,[revision,number,eventRevision,newCapacity,currentLeader.leader_id,currentLeader.leadership_revision])
        await a.query(`insert into public.club_event_change_requests(id,event_id,revision_id,base_revision_id,expected_event_version,requires_administrator,requested_by,reason)
          values($1,$2,$3,$4,$5,true,$6,'Synthetic replacement request')`,[request,event,revision,eventRevision,version,currentLeader.leader_id])
        return {request,revision}
      }
      const rejected=await makeRequest(2,3)
      await signIn(a,superUser,backup)
      await a.query("select public.review_club_event_revision($1,3,'rejected','Synthetic rejection')",[rejected.request])
      const rejection=(await a.query("select public.campuslink_administrative_decisions(p_entity_id=>$1,p_action=>'reviewed') entry",[plan])).rows[0].entry
      assert.equal(rejection.after.revision_id,rejected.revision)
      assert.equal(rejection.protected,true)
      const duplicate=await makeRequest(3,4)
      await signIn(a,other,otherSession)
      await assert.rejects(a.query("select public.review_club_event_revision($1,4,'approved','Synthetic duplicate')",[duplicate.request]),{code:'PT422'})
      const replacement=await makeRequest(4,4,12)
      await signIn(a,superUser,backup)
      await a.query("select public.review_club_event_revision($1,4,'approved','Synthetic changed capacity')",[replacement.request])
      const applied=(await a.query("select public.campuslink_administrative_decisions(p_entity_id=>$1,p_action=>'revision_activated') entry",[plan])).rows[0].entry
      assert.equal(applied.protected,true)
      assert.equal(applied.after.capacity,12)
      assert.equal(applied.actor_authority,'super_administrator')
      assert.equal(applied.before.capacity,10)
      assert.ok(applied.reverses_id,'replacement links the initial protected approval')
      assert.equal((await revise(5,'Synthetic cosmetic title',12)).rows[0].result.status,'applied')
      await signIn(a,superUser,backup)
      const cosmetic=(await a.query("select public.campuslink_administrative_decisions(p_entity_id=>$1,p_entity_type=>'event_plan',p_history=>true) entry",[plan])).rows[0].entry
      assert.equal(cosmetic.actor_authority,'club_leader')
      assert.equal(cosmetic.after.title,'Synthetic cosmetic title')
      assert.equal(cosmetic.after.description,'Synthetic edited description')
      assert.equal(cosmetic.before.capacity,cosmetic.after.capacity)
      assert.equal(cosmetic.reverses_id,null)
      await signIn(a,other,otherSession)
      const scopedHistory=(await a.query("select public.campuslink_administrative_decisions(p_entity_id=>$1,p_entity_type=>'event_plan',p_history=>true) entry",[plan])).rows
      assert.ok(scopedHistory.some(row=>row.entry.id===cosmetic.id && row.entry.after.title==='Synthetic cosmetic title'))
      await assert.rejects(revise(6,'Synthetic cosmetic title',11),{code:'42501'})
      console.log('PASS Phase 4 equal cancellation withdrawal and protected request and freeze reversals')
      const statusRevision=async db=>(await db.query('select status_revision from public.clubs where id=$1',[club])).rows[0].status_revision
      const change=async (before,after,version)=>a.query('select public.change_club_status($1,$2,$3,$4,$5,$6)',
        [club,before,after,'Synthetic administrative decision','Synthetic student notice',version??await statusRevision(a)])
      await signIn(a,invited,refreshed)
      const staleRevision=await statusRevision(a)
      await change('active','suspended')
      await signIn(a,other,otherSession)
      await change('suspended','active')
      await assert.rejects(change('active','suspended',staleRevision),{code:'PT409'})
      await assert.rejects(a.query('select * from public.campuslink_administrative_decisions()'),{code:'42501'})
      await signIn(a,superUser,backup)
      await change('active','suspended')
      await signIn(a,other,otherSession)
      await assert.rejects(change('suspended','active'),{code:'42501'})
      await signIn(a,superUser,backup)
      await assert.rejects(change('active','suspended'),{code:'PT409'})
      await change('suspended','active')
      const decisions=(await a.query('select public.campuslink_administrative_decisions(p_entity_id=>$1) as entry',[club])).rows.map(row=>row.entry)
      assert.equal(decisions.length,4)
      assert.equal(decisions[0].reverses_id,decisions[1].id)
      assert.equal(decisions[1].reversal_id,decisions[0].id)
      assert.equal(decisions[2].reverses_id,decisions[3].id)
      assert.deepEqual(decisions.map(row=>row.protected),[true,true,false,false])
      assert.equal((await a.query('select public.campuslink_administrative_decisions(p_entity_id=>$1)',[item])).rowCount,0)
      const listingHistory=(await a.query("select public.campuslink_administrative_decisions(p_entity_id=>$1,p_entity_type=>'marketplace_listing',p_history=>true) entry",[item])).rows
      assert.equal(listingHistory[0].entry.legacy,true)
      const filtered=(await a.query(`select public.campuslink_administrative_decisions(
        p_entity_id=>$1,p_actor=>$2,p_authority=>'super_administrator',p_module=>'clubs',
        p_action=>'status_changed',p_protected=>true,p_reversed=>true,p_search=>'synthetic') as entry`,[club,superUser])).rows
      assert.deepEqual(filtered.map(row=>row.entry.id),[decisions[1].id])
      await signIn(b,other,otherSession)
      const competingRevision=await statusRevision(a)
      await race('Phase 4 concurrent Club status changes with same expected status',()=>change('active','suspended'),
        ()=>b.query("select public.change_club_status($1,'active','suspended','Second decision','Synthetic notice',$2)",[club,competingRevision]),conflict)
      const notice=randomUUID()
      const earlierCopy=randomUUID()
      await signIn(a,superUser,backup)
      await a.query("select public.save_university_announcement($1,0,'publish','Synthetic notice','Synthetic announcement body',null)",[notice])
      await a.query("select public.save_university_announcement($1,0,'draft','Earlier draft','Synthetic announcement body',null)",[earlierCopy])
      await a.query("select public.save_university_announcement($1,1,'archive',null,null,'Synthetic reason')",[notice])
      await signIn(a,other,otherSession)
      await assert.rejects(a.query('select * from public.campuslink_admin_audit()'),{code:'42501'})
      await assert.rejects(a.query("select public.save_university_announcement($1,0,'draft','Different title','Synthetic   announcement body',null)",[randomUUID()]),{code:'PT422'})
      await assert.rejects(a.query("select public.save_university_announcement($1,1,'publish','Edited title','Synthetic announcement body.',null)",[earlierCopy]),{code:'PT422'})
      assert.equal((await a.query('select * from public.campuslink_admin_audit(p_announcement=>$1)',[notice])).rowCount,2)
      await signIn(a,superUser,backup)
      await change('suspended','active')
      await owner(a)
      const revision=(await a.query('select leadership_revision from public.clubs where id=$1',[club])).rows[0].leadership_revision
      await signIn(a,superUser,backup)
      const nomination=(await a.query("select public.nominate_club_leader($1,$2,$3,'Synthetic selection','Synthetic authorization') id",
        [club,revision,guest])).rows[0].id
      await signIn(a,other,otherSession)
      await assert.rejects(a.query("select public.cancel_club_leadership_nomination($1,'Synthetic cancellation')",[nomination]),{code:'42501'})
      await as(a,guest)
      const accepted=(await a.query("select public.respond_to_club_leadership_invitation($1,'accept') state",[nomination])).rows[0].state
      assert.equal(accepted,'accepted')
      const protectedPost=(await a.query("select public.create_club_post($1,'Synthetic Club post','Synthetic post body','public') id",[club])).rows[0].id
      await signIn(a,invited,refreshed)
      await a.query("select public.moderate_club_post($1,1,true,'Synthetic ordinary archive')",[protectedPost])
      await signIn(a,other,otherSession)
      await a.query("select public.moderate_club_post($1,2,false,'Synthetic ordinary restore')",[protectedPost])
      const postHistory=(await a.query("select public.campuslink_administrative_decisions(p_history=>true,p_entity_type=>'club_post',p_entity_id=>$1) entry",[protectedPost])).rows
      assert.equal(postHistory[0].entry.reverses_id,postHistory[1].entry.id)
      await signIn(a,superUser,backup)
      await a.query("select public.moderate_club_post($1,3,true,'Synthetic archive')",[protectedPost])
      await signIn(a,other,otherSession)
      await assert.rejects(a.query("select public.moderate_club_post($1,4,false,'Synthetic blocked restore')",[protectedPost]),{code:'42501'})
      await signIn(a,superUser,backup)
      await a.query("select public.moderate_club_post($1,4,false,'Synthetic authorized restore')",[protectedPost])
      await owner(a)
      const acceptedRevision=(await a.query('select leadership_revision from public.clubs where id=$1',[club])).rows[0].leadership_revision
      await signIn(a,other,otherSession)
      await assert.rejects(a.query("select public.nominate_club_leader($1,$2,$3,'Synthetic selection','Synthetic authorization')",
        [club,acceptedRevision,leader]),{code:'42501'})
      await signIn(a,superUser,backup)
      const succession=(await a.query("select public.nominate_club_leader($1,$2,$3,'Synthetic succession','Synthetic authorization') id",
        [club,acceptedRevision,leader])).rows[0].id
      await as(a,leader)
      assert.equal((await a.query("select public.respond_to_club_leadership_invitation($1,'accept') state",[succession])).rows[0].state,'accepted')
      await a.query("select public.create_club_post($1,'Successor Club post','Synthetic post body','public')",[club])
      await as(a,guest)
      await assert.rejects(a.query("select public.create_club_post($1,'Outgoing Leader post','Synthetic post body','public')",[club]),{code:'42501'})
      const protectedQuestion=randomUUID()
      await as(a,guest)
      await a.query("select public.write_academic_forum('create',$1,p_title=>'Synthetic protected question',p_module=>'CS100',p_course=>'Computing',p_body=>'Synthetic body')",[protectedQuestion])
      await signIn(a,superUser,backup)
      await a.query("select public.write_academic_forum('archive',$1,p_expected_version=>1,p_body=>'Synthetic archive reason')",[protectedQuestion])
      const archived=(await a.query('select public.campuslink_administrative_decisions(p_entity_id=>$1) entry',[protectedQuestion])).rows[0].entry
      assert.equal(archived.protected,true)
      await owner(a)
      await assert.rejects(a.query('delete from campuslink_private.administrative_decisions'),{code:'23514'})
      await assert.rejects(a.query('update campuslink_private.academic_questions set archived_at=null where id=$1',[protectedQuestion]),{code:'PT422'})
      const historyAnchor=(await a.query(`insert into campuslink_private.administrative_decisions
        (module,action,entity_type,entity_id,actor_authority,recorded_at)
        values('events','published','event_plan',$1,'system',now()-interval '1 year') returning id`,[plan])).rows[0].id
      await a.query(`insert into campuslink_private.administrative_decisions
        (module,action,entity_type,entity_id,actor_authority)
        select 'events','published','event_plan',$1,'system' from generate_series(1,61)`,[plan])
      await signIn(a,other,otherSession)
      const focused=(await a.query(`select public.campuslink_administrative_decisions(
        p_entity_id=>$1,p_entity_type=>'event_plan',p_history=>true,p_focus=>$2) entry`,[plan,historyAnchor])).rows.map(row=>row.entry)
      assert.equal(focused[0].page_offset,60)
      assert.ok(focused.some(row=>row.id===historyAnchor))
      await assert.rejects(a.query('select public.campuslink_audit_filter_options()'),{code:'42501'})
      await signIn(a,superUser,backup)
      const options=(await a.query('select public.campuslink_audit_filter_options() options')).rows[0].options
      assert.ok(options.actors.some(actor=>actor.value===superUser && actor.label==='Synthetic Super'))
      await owner(a)
      console.log('PASS Phase 4 Club status equal authority, protection, linked reversal, stale rejection, and private immutable audit')
      console.log('PASS Phase 4 protected leadership nomination and Forum archive, and retained entity-scoped announcement history')
      if (process.argv.includes('--phase5')) {
        await a.query("alter table public.marketplace_listings alter column id set default gen_random_uuid(), alter column status set default 'Available'")
        await install(a,'20261214001600')
        await install(a,'20261214001700')
        await install(a,'20261214001800')
        const retainedPhoto=leader+'/'+randomUUID()+'.jpg'
        await a.query("insert into storage.objects(bucket_id,name,owner_id) values('marketplace-images',$1,$2)",[retainedPhoto,leader])
        await as(a,leader)
        await a.query('update public.marketplace_listings set image_paths=$2 where id=$1',[item,[retainedPhoto]])
        await as(a,guest)
        const saleThread=(await a.query("select public.open_campuslink_message('marketplace',$1) id",[item])).rows[0].id
        await as(b,guest)
        await signIn(a,superUser,backup)
        let restriction
        await race('Phase 5 restriction wins concurrent Marketplace send',async()=>{
          restriction=(await a.query("select public.marketplace_selling_decision($1,true,now()+interval '1 hour','Synthetic temporary action') id",[leader])).rows[0].id
        },()=>send(b,'student',null,saleThread,'Synthetic blocked concurrent send'),denied)
        await signIn(a,other,otherSession)
        await assert.rejects(a.query("select public.marketplace_selling_decision($1,false,null,'Synthetic denied reversal',$2)",[leader,restriction]),{code:'42501'})
        await as(a,guest)
        await assert.rejects(send(a,'student',null,saleThread,'Synthetic message after restriction'),{code:'42501'})
        assert.equal((await a.query('select id from public.browse_marketplace_listings() where id=$1',[item])).rowCount,0)
        assert.ok((await a.query("select public.campuslink_message_history('student',null,$1) history",[saleThread])).rows[0].history)
        await owner(a)
        await a.query("update campuslink_private.marketplace_selling_state set restricted_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where seller_id=$1",[leader])
        await as(a,leader)
        assert.equal((await a.query('select public.marketplace_selling_notice() notice')).rows[0].notice.restricted,false)
        assert.equal((await a.query('select id from public.browse_marketplace_listings() where id=$1',[item])).rowCount,0)
        await signIn(a,superUser,backup)
        await a.query("select public.marketplace_selling_decision($1,false,null,'Synthetic authorized lift',$2)",[leader,restriction])
        await as(a,guest)
        assert.equal((await a.query('select id from public.browse_marketplace_listings() where id=$1',[item])).rowCount,0)
        await as(a,leader)
        await a.query("update public.marketplace_listings set image_paths='{}' where id=$1",[item])
        await as(a,guest)
        const readPhoto=async ()=>(await a.query('select campuslink_private.marketplace_image_read($1,$2,now()) allowed',[retainedPhoto,leader])).rows[0].allowed
        assert.equal(await readPhoto(),true)
        await as(a,officer)
        assert.equal(await readPhoto(),false)
        await as(a,leader)
        await assert.rejects(a.query("select public.marketplace_listing_action($1,'restore','Available')",[item]),{code:'PT422'})
        assert.equal((await a.query("update public.marketplace_listings set meetup_other='Synthetic public campus entrance',meetup_acknowledged=true where id=$1",[item])).rowCount,1)
        await a.query("select public.marketplace_listing_action($1,'restore','Available')",[item])
        await assert.rejects(a.query("select public.marketplace_listing_action($1,'Sold','Available')",[item]),{code:'22023'})
        await a.query("select public.marketplace_listing_action($1,'Sold','Available',true)",[item])
        await assert.rejects(a.query("select public.marketplace_listing_action($1,'Available','Sold')",[item]),{code:'PT422'})
        await assert.rejects(a.query('delete from public.marketplace_listings where id=$1',[item]),{code:'42501'})
        await a.query("select public.marketplace_listing_action($1,'archive','Sold')",[item])
        assert.ok((await a.query('select * from public.marketplace_listing_history($1)',[item])).rowCount>=4)
        const location=randomUUID()
        await signIn(a,other,otherSession)
        await a.query("select public.save_marketplace_meetup_location($1,0,'Synthetic campus entrance',false,'Synthetic verification')",[location])
        await as(a,leader)
        await assert.rejects(a.query("update public.marketplace_listings set meetup_location_id=$2,meetup_other=null where id=$1",[item,location]),{code:'22023'})
        await signIn(a,other,otherSession)
        await a.query("select public.save_marketplace_meetup_location($1,1,'Synthetic campus entrance',true,'Synthetic approval')",[location])
        await as(a,leader)
        await a.query("update public.marketplace_listings set meetup_location_id=$2,meetup_other=null where id=$1",[item,location])
        const snapshot=(await a.query('select details from public.marketplace_listing_history($1)',[item])).rows[0].details
        assert.equal(snapshot.meetup_location_version,2)
        assert.equal(snapshot.policy_version,1)
        await assert.rejects(a.query("insert into public.marketplace_listings(seller_id,title,price) values($1,'Synthetic denied listing',10)",[leader]),{code:'22023'})
        const newListing=await a.query("insert into public.marketplace_listings(seller_id,title,price,meetup_other,meetup_acknowledged) values($1,'Synthetic allowed listing',10,'Public synthetic entrance',true) returning id",[leader])
        assert.equal(newListing.rowCount,1)
        const moderated=newListing.rows[0].id
        await assert.rejects(a.query('update public.marketplace_listings set image_paths=$2 where id=$1',[moderated,[retainedPhoto]]),{code:'PT422'})
        await signIn(a,superUser,backup)
        await a.query("select public.moderate_marketplace_listing($1,'clear','blocked','Synthetic protected block')",[moderated])
        await signIn(a,other,otherSession)
        await assert.rejects(a.query("select public.moderate_marketplace_listing($1,'blocked','clear','Synthetic denied restoration')",[moderated]),{code:'42501'})
        await as(a,leader)
        await assert.rejects(a.query("select public.marketplace_listing_action($1,'restore','Available')",[moderated]),{code:'42501'})
        await as(a,guest)
        assert.equal((await a.query('select * from public.marketplace_listing_history($1)',[moderated])).rowCount,0)
        await assert.rejects(a.query("select public.open_campuslink_message('marketplace',$1)",[moderated]),{code:'42501'})
        await signIn(a,superUser,backup)
        await a.query("select public.moderate_marketplace_listing($1,'blocked','clear','Synthetic authorized restoration')",[moderated])
        await owner(a)
        console.log('PASS Phase 5 restriction, protected reversal, historical access, meetup validation, terminal sale and archive evidence')
        await install(a,'20261214001900')
        // Reproduce the hosted permissive policy that the production restrictive policy intersects.
        await a.query(`create policy "Students can view marketplace images" on storage.objects
          for select to authenticated using(bucket_id='marketplace-images')`)
        await verifyMarketplaceReview({a,b,as,owner,signIn,race,send,denied,conflict,leader,guest,officer,
          other,otherSession,superUser,backup,item,saleThread})
        await install(a,'20261214002000')
        await verifyMarketplaceFinal({a,b,observer,as,owner,signIn,race,leader,guest,other,otherSession,superUser,backup})
        if (process.argv.includes('--phase6') || process.argv.includes('--phase6-review') || process.argv.includes('--phase7a')) {
          for (const migration of ['20261214002100','20261214002200','20261214002300']) await install(a,migration)
          console.log('PASS Phase 6 ordered migration replay')
          if (process.argv.includes('--phase7a')) {
            await a.query('create role authenticator noinherit login')
            for (const migration of ['20261214002400','20261214002500','20261214002600','20261214002700','20261214002800','20261214002900']) await install(a,migration)
            console.log('PASS Phase 7A ordered migration replay')
            await verifyStudentGovernance({a,b,as,owner,signIn,race,send,club,leader,guest,officer,other,otherSession,
              invited,refreshed,superUser,backup})
          } else if (process.argv.includes('--phase6-review')) {
            await install(a,'20261214002400')
            await verifyModerationReview({a,b,as,owner,signIn,race,send,leader,guest,officer,other,otherSession,superUser,backup,saleThread})
          } else {
            await verifyModerationNative({a,b,as,owner,signIn,race,send,leader,guest,officer,other,otherSession,invited,refreshed,superUser,backup})
          }
        }
      }
    }
  } else {
    const [independent,superAdmin,pending] = Array.from({length:3},randomUUID)
    for(const [id,authority,state,email] of [
      [independent,'administrator','active','operator@example.invalid'],
      [superAdmin,'super_administrator','active','super@example.invalid'],
      [pending,'administrator','pending','pending@sd.taylors.edu.my'],
    ]) {
      await a.query('insert into auth.users values($1,$2,now())',[id,email])
      await a.query("insert into campuslink_private.account_identities values($1,'administrative',$2,$3)",[id,authority,state])
      await a.query('insert into campuslink_private.administrator_profiles(user_id,full_name) values($1,$2)',[id,'Synthetic administrator'])
    }
    const context=async(db,id)=>{
      await as(db,id)
      return (await db.query('select public.campuslink_account_context() context')).rows[0].context
    }
    assert.equal((await context(a,admin)).authority,'legacy_administrator')
    const legacyHistory=await a.query("select public.campuslink_message_history('administrator',null,$1) history",[official])
    assert.equal((await context(a,superAdmin)).authority,'super_administrator')
    assert.equal((await context(a,pending)).state,'pending')
    await assert.rejects(a.query("select public.open_campuslink_message('university',$1,$1)",[guest]),{code:'42501'})
    await owner(a)
    await assert.rejects(a.query('insert into public.profiles(id) values($1)',[pending]),{code:'42501'})
    await assert.rejects(a.query("update campuslink_private.account_identities set state='suspended' where user_id=$1",[superAdmin]),{code:'42501'})
    assert.equal((await context(a,guest)).category,'student')
    const ownPhoto=(await a.query("select public.get_identity_photo('student_avatar',$1) photo",[guest])).rows[0].photo
    assert.equal(typeof ownPhoto.version,'number')
    await a.query("select public.get_identity_photo('club_cover',$1)",[club])
    await assert.rejects(a.query("select public.get_identity_photo('student_avatar',$1)",[independent]),{code:'42501'})
    await assert.rejects(a.query('select * from public.campuslink_admin_students()'),{code:'42501'})
    await assert.rejects(a.query("update campuslink_private.account_identities set state='suspended'"),{code:'42501'})
    assert.equal((await context(a,independent)).authority,'administrator')
    assert.equal((await a.query('select * from public.profiles')).rowCount,0)
    assert.equal((await a.query('select can_message from public.campuslink_admin_students() where id=$1',[guest])).rows[0].can_message,true)
    assert.equal((await a.query('select * from public.campuslink_admin_students(p_id=>$1)',[pending])).rowCount,0)
    await assert.rejects(a.query("select public.get_identity_photo('student_avatar',$1)",[guest]),{code:'42501'})
    assert.equal((await a.query("select public.identity_photo_object_access('student-avatars','unallocated.jpg','read') access")).rows[0].access,false)
    await a.query('select * from public.get_club_event_venues(true)')
    await a.query('select * from public.get_club_leader_names(array[$1]::uuid[])',[club])
    await a.query('select * from public.get_club_event_cancellation_requests(p_club_id=>$1)',[club])
    await a.query("select public.save_university_announcement($1,0,'draft','Local draft','Local test body')",[randomUUID()])
    await assert.rejects(a.query("select public.write_academic_forum('create',$1,p_title=>'Should fail',p_module=>'CS100',p_course=>'Computing',p_body=>'Should fail')",[randomUUID()]),{code:'42501'})
    await assert.rejects(a.query("select public.open_campuslink_message('marketplace',$1)",[item]),{code:'42501'})
    const independentThread=await open(a,independent,'university',guest,guest)
    await send(a,'administrator',null,independentThread,'Local independent administrator message')
    await as(b,guest)
    const independentHistory=await b.query("select public.campuslink_message_history('student',null,$1) history",[independentThread])
    assert.match(JSON.stringify(independentHistory.rows),/Synthetic administrator/)
    await exercisePhase2Review({a,b,as,owner,race,independent,guest,club,pending,official,independentThread,legacyAdmin:admin,send})
    await owner(a)
    await a.query('update campuslink_private.account_separation_rollout set strict_administrator_separation=true')
    await a.query("update campuslink_private.account_identities set state='suspended' where user_id=$1",[independent])
    await as(a,independent)
    await assert.rejects(send(a,'administrator',null,independentThread,'Suspended'),{code:'42501'})
    assert.equal((await a.query('select public.campuslink_account_context() context')).rows[0].context.state,'suspended')
    assert.equal((await context(a,admin)).authority,null)
    await assert.rejects(send(a,'administrator',null,official,'Revoked'),{code:'42501'})
    await as(b,guest)
    const guestHistory=await b.query("select public.campuslink_message_history('student',null,$1) history",[official])
    assert.deepEqual(guestHistory.rows[0].history.messages.map(m=>m.author),legacyHistory.rows[0].history.messages.map(m=>m.author))
    await owner(a)
    await a.query('set role anon')
    await assert.rejects(a.query('select public.campuslink_account_context()'),{code:'42501'})
    await owner(a)
    console.log('PASS role separation, current authority, preserved records, Official Messages history and strict cutover on disposable identities')
  }
} finally {
  for(const c of clients) await c.end().catch(()=>{})
  await cluster.stop().catch(()=>{})
}
