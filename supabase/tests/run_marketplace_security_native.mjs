import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { verifyPublicRelationDefaults } from './public_relation_default_privileges.mjs'

const entry = process.argv[2]
if (!entry) throw Error('Provide the local embedded-postgres entry path.')
const { default: EmbeddedPostgres } = await import(pathToFileURL(resolve(entry)).href)
const cluster = new EmbeddedPostgres({
  databaseDir: resolve(await mkdtemp(resolve('temp', 'marketplace-native-')), 'cluster'),
  port: Number(process.argv[3] || 55431), password: randomUUID(), onLog: () => {}, onError: () => {},
  autoRehydrateSymlinks: true, initdbFlags: ['--encoding=UTF8'], postgresFlags: ['-h', '127.0.0.1'],
})
const clients = []
const sql = file => readFile('supabase/' + file, 'utf8')
const as = async (db, id, email, role = 'authenticated') => {
  await db.query('reset role')
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
    [id ?? '', JSON.stringify({email})])
  await db.query('set role ' + role)
}
const denied = (promise, code = '42501') => assert.rejects(promise, error => error.code === code)
const create = (db,seller,paths = []) => db.query(
  "insert into public.marketplace_listings(seller_id,title,description,price,category,item_condition,image_paths) values($1,'Lab workbook','Synthetic workbook',12,'Textbooks','Good',$2) returning id",
  [seller,paths],
)
const profile = (db,id,email) => db.query("insert into public.profiles(id,email,student_id,full_name,course) values($1,$2,split_part($2,'@',1),'','')",[id,email])
const complete = (db,id) => db.query("update public.profiles set full_name='Test Student',course='Computing' where id=$1",[id])
async function waitForLock(observer, db) {
  for (let i=0;i<100;i++) {
    const { rows } = await observer.query("select wait_event_type from pg_stat_activity where pid=$1",[db.processID])
    if (rows[0]?.wait_event_type === 'Lock') return
    await sleep(25)
  }
  throw Error('Expected a native lock wait')
}

try {
  await cluster.initialise()
  await cluster.start()
  for (let j=0;j<3;j++) {const db=cluster.getPgClient();await db.connect();clients.push(db)}
  const [owner,a,b]=clients
  await owner.query(await sql('tests/marketplace_security_bootstrap.sql'))
  await owner.query(await sql('maintenance/hold_marketplace_before_prototype.sql'))
  const {rows:[hold]}=await owner.query(`select
    not has_function_privilege('authenticated','public.get_marketplace_sellers()','EXECUTE') as legacy_closed,
    to_regprocedure('public.get_marketplace_sellers_for_listings(uuid[])') is null as replacement_absent,
    (select count(*)=2 from pg_policy where polname in ('marketplace_incident_hold','marketplace_media_incident_hold')
      and not polpermissive) as restrictive_holds`)
  assert.deepEqual(hold,{legacy_closed:true,replacement_absent:true,restrictive_holds:true})
  await assert.rejects(owner.query('select public.get_marketplace_sellers_for_listings(array[]::uuid[])'),{code:'42883'})
  await owner.query(`drop policy marketplace_incident_hold on public.marketplace_listings;
    drop policy marketplace_media_incident_hold on storage.objects;
    grant execute on function public.get_marketplace_sellers() to authenticated;`)
  console.log('PASS pre-installation hold against the legacy Marketplace RPC and private bucket')
  await verifyPublicRelationDefaults(owner)
  const migrations = [
    '20261205000000_profile_identity_hardening.sql','20261212000100_student_entry_requirements.sql',
    '20261212001000_marketplace_database_security.sql','20261212001100_marketplace_storage_security.sql',
  ]
  for (const file of migrations.slice(0,2)) await owner.query(await sql('migrations/'+file))
  await owner.query("create role marketplace_extra; grant truncate on public.marketplace_listings to marketplace_extra; grant marketplace_extra to authenticated")
  await assert.rejects(owner.query(await sql('migrations/'+migrations[2])), /Unexpected inherited ACL/)
  await owner.query('rollback')
  await owner.query('revoke marketplace_extra from authenticated')
  for (const file of migrations.slice(2)) await owner.query(await sql('migrations/'+file))
  await owner.query(await sql('migrations/20261212000800_administrator_inspection.sql'))
  for(const name of ['preflight_marketplace_security','marketplace_identity_aggregate','verify_marketplace_security']){
    const results=await owner.query(await sql('diagnostics/'+name+'.sql'))
    const rows=results.flatMap(result=>result.rows)
    assert.ok(rows.length,name)
    if(name.startsWith('verify')) assert.ok(rows.every(row=>row.result==='PASS'),JSON.stringify(rows))
  }
  const users = ['seller','other','admin','unverified','outside','incomplete'].map(name => ({
    id:randomUUID(), email:name+(name==='outside'?'@example.invalid':'@sd.taylors.edu.my'), verified:name!=='unverified',
  }))
  const [seller,other,admin,unverified,outside,incomplete]=users
  for(const u of users) await owner.query('insert into auth.users values($1,$2,case when $3 then now() end)',[u.id,u.email,u.verified])
  await owner.query('insert into campuslink_private.platform_administrators values($1)',[admin.id])
  for(const u of [other,incomplete]){
    await as(a,u.id,u.email)
    await profile(a,u.id,u.email)
  }
  await as(a,other.id,other.email)
  await complete(a,other.id)
  await as(a,seller.id,seller.email)
  await as(b,seller.id,seller.email)
  await denied(a.query("insert into public.profiles(id,email,student_id) values($1,$2,'forged')",[seller.id,seller.email]))
  await a.query('begin')
  await profile(a,seller.id,seller.email)
  const duplicate=denied(profile(b,seller.id,seller.email),'23505')
  await waitForLock(owner,b)
  await a.query('commit')
  await duplicate
  assert.equal((await b.query('select id from public.profiles')).rows[0].id,seller.id)
  await complete(a,seller.id)
  await denied(a.query("update public.profiles set student_id='changed'"))
  assert.equal((await a.query('select id from public.profiles where id=$1',[other.id])).rowCount,0)
  await as(b,null,null,'anon')
  await denied(b.query('select id from public.profiles'))
  await denied(b.query('select id from public.marketplace_listings'))
  for(const u of [unverified,outside,incomplete]){
    await as(b,u.id,u.email)
    assert.equal((await b.query('select id from public.marketplace_listings')).rowCount,0)
    await denied(create(b,u.id))
    if (u!==incomplete) await denied(profile(b,u.id,u.email))
  }
  const photo=seller.id+'/'+randomUUID()+'.jpg'
  await a.query("select set_config('storage.operation','object.upload',false)")
  await a.query("insert into storage.objects(bucket_id,name,owner_id) values('marketplace-images',$1,$2)",[photo,seller.id])
  await denied(a.query("insert into storage.objects(bucket_id,name,owner_id) values('marketplace-images',$1,$2)",[other.id+'/'+randomUUID()+'.jpg',seller.id]))
  await as(b,other.id,other.email)
  await b.query("select set_config('storage.operation','object.get_authenticated',false)")
  assert.equal((await b.query('select name from storage.objects where name=$1',[photo])).rowCount,0)
  await a.query("select set_config('storage.operation','object.get_authenticated',false)")
  assert.equal((await a.query('select name from storage.objects where name=$1',[photo])).rowCount,1)
  await denied(create(a,seller.id,[photo,photo]),'23514')
  await denied(create(a,seller.id,[seller.id+'/missing.jpg']),'23514')
  await denied(create(a,other.id))
  const first=(await create(a,seller.id,[photo])).rows[0].id
  await denied(a.query("update public.marketplace_listings set created_at=now() where id=$1",[first]))
  assert.equal((await a.query("update public.marketplace_listings set status='Sold' where id=$1",[first])).rowCount,1)
  assert.equal((await b.query('select name from storage.objects where name=$1',[photo])).rowCount,1)
  assert.equal((await b.query('update public.marketplace_listings set price=9 where id=$1',[first])).rowCount,0)
  assert.equal((await b.query('delete from public.marketplace_listings where id=$1',[first])).rowCount,0)
  await denied(b.query('select * from public.get_marketplace_sellers()'))
  await denied(b.query('select * from public.campuslink_admin_marketplace()'))
  assert.deepEqual((await b.query('select id from public.get_marketplace_sellers_for_listings(array[$1::uuid])',[first])).rows,[{id:seller.id}])
  await as(b,admin.id,admin.email)
  assert.equal((await b.query('select id from public.marketplace_listings')).rowCount,0)
  assert.equal((await b.query('select id from public.campuslink_admin_marketplace()')).rows[0].id,first)
  assert.equal((await b.query('select name from storage.objects where name=$1',[photo])).rowCount,1)
  await b.query("select set_config('storage.operation','object.list',false)")
  assert.equal((await b.query('select name from storage.objects where name=$1',[photo])).rowCount,0)
  await as(b,seller.id,seller.email)
  await b.query("select set_config('storage.operation','object.delete',false)")
  await a.query('begin')
  const second=(await create(a,seller.id,[photo])).rows[0].id
  assert.equal((await b.query('delete from storage.objects where name=$1',[photo])).rowCount,0)
  assert.equal((await b.query('delete from public.marketplace_listings where id=$1',[first])).rowCount,1)
  await a.query('commit')
  assert.equal((await owner.query('select name from storage.objects where name=$1',[photo])).rowCount,1)
  const third=(await create(a,seller.id)).rows[0].id
  await b.query('begin')
  assert.equal((await b.query('delete from storage.objects where name=$1',[photo])).rowCount,0)
  await a.query('update public.marketplace_listings set image_paths=$1 where id=$2',[[photo],third])
  await b.query('commit')
  await a.query('delete from public.marketplace_listings where id=$1',[second])
  assert.equal((await a.query('select name from storage.objects where name=$1',[photo])).rowCount,1)
  await a.query('delete from public.marketplace_listings where id=$1',[third])
  assert.equal((await a.query('select name from storage.objects where name=$1',[photo])).rowCount,0)
  assert.equal((await owner.query('select name from storage.objects where name=$1',[photo])).rowCount,1)
  await a.query('begin')
  await create(a,seller.id)
  const concurrentRevocation=owner.query('update auth.users set email_confirmed_at=null where id=$1',[seller.id])
  await b.query('reset role')
  await waitForLock(b,owner)
  await a.query('commit')
  await concurrentRevocation
  await owner.query('update auth.users set email_confirmed_at=now() where id=$1',[seller.id])
  await owner.query('begin')
  await owner.query('update auth.users set email_confirmed_at=null where id=$1',[seller.id])
  const revoked=denied(create(a,seller.id))
  await waitForLock(owner,a)
  await owner.query('commit')
  await revoked
  assert.equal((await a.query('select id from public.profiles')).rowCount,0)
  console.log('PASS native profile duplicate and live eligibility lock races, hosted ACL fixture, scoped seller reads and simulated Storage reference protection')
} finally {
  for(const client of clients) await client.end()
  await cluster.stop()
}
