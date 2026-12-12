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
  for(const file of migrations.filter(file=>file<='20261126000300_club_event_participation.sql'))await install(a,file)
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
      where campuslink_private.is_verified_student() and exists(select from public.marketplace_listings l where l.seller_id=p.id)$marketplace$;`)
  await install(a,'20261205000000')
  for(const prefix of ['20261212000100','20261212001000','20261212001100','20261212000200','20261212000300','20261212000400','20261212000500','20261212000600']) await install(a,prefix)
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
} finally {
  for(const c of clients) await c.end().catch(()=>{})
  await cluster.stop().catch(()=>{})
}
