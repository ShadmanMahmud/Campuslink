import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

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
} finally {
  for(const c of clients) await c.end().catch(()=>{})
  await cluster.stop().catch(()=>{})
}
