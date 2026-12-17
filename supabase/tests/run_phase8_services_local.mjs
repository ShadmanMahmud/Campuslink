import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { createClient } from '@supabase/supabase-js'
import { verifyServiceBrowser } from './phase8_browser_local.mjs'
import { createProtectedFileHandler } from '../functions/protected-file/handler.mjs'

const deliveryBoundary = '20261214003100_protected_file_storage_boundary.sql'

// Only pinned local images, an isolated network, temporary volumes and synthetic identities.
const tag = `campuslink-p8-${randomBytes(4).toString('hex')}`
const net = `${tag}-net`
const containers = []
const database = `${tag}-database`
const password = randomBytes(24).toString('hex')
const signingKey = randomBytes(40).toString('hex')
const redact = message => message.replaceAll(password,'[fixture password]').replaceAll(signingKey,'[fixture signing key]')
  .replace(/eyJ[A-Za-z0-9_.-]{20,}/g,'[fixture token]')
const quote = value => "'" + value.replaceAll("'", "''") + "'"
const envArgs = env => Object.entries(env).flatMap(([key,value]) => ['-e', `${key}=${value}`])
const jwt = role => {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${encode({alg:'HS256',typ:'JWT'})}.${encode({role,iss:'supabase',exp:Math.floor(Date.now()/1000)+3600})}`
  return `${body}.${createHmac('sha256',signingKey).update(body).digest('base64url')}`
}
const anonymous = jwt('anon')
const service = jwt('service_role')
function docker(args,{input,allowFailure=false}={}) {
  const result = spawnSync(process.env.CAMPUSLINK_TEST_DOCKER ?? 'docker',args,{input,encoding:'utf8',windowsHide:true,timeout:90_000,maxBuffer:12_000_000})
  if (!allowFailure && (result.error || result.status !== 0)) {
    throw new Error(`${args[0]} failed: ${redact((result.stderr || result.error?.code || '').split('\n').slice(0,5).join('\n'))}`)
  }
  return result
}
const sql = (input,db='postgres') => docker(['exec','-i',database,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d',db],{input}).stdout.trim()
const appSql = input => sql(`set role postgres;\n${input}`)
const dbUri = role => `postgres://${role}:${password}@database:5432/postgres`

function start(name,image,environment,port,extra=[]) {
  const container = `${tag}-${name}`
  const hostPort = {auth:55455,storage:55456,realtime:55457,rest:55458}[name]
  containers.push(container)
  docker(['run','--pull=never','-d','--name',container,'--network',net,'--network-alias',name,
    ...port ? ['-p',`127.0.0.1:${hostPort}:${port}`] : [],...envArgs(environment),`public.ecr.aws/supabase/${image}`,...extra])
  if (!port) return container
  return `http://127.0.0.1:${hostPort}`
}

async function wait(check,name) {
  for (let attempt=0; attempt<120;attempt++) {
    try {if(await check())return} catch { /* Start-up is asynchronous. */ }
    await sleep(300)
  }
  throw new Error(`${name} did not become ready`)
}

async function waitService(check,name) {
  try {await wait(check,name)} catch (error) {
    const log=docker(['logs','--tail','12',`${tag}-${name}`],{allowFailure:true})
    throw new Error(`${error.message}: ${redact((log.stderr+'\n'+log.stdout).trim().slice(-1800))}`)
  }
}

async function request(base,path,{method='GET',token=anonymous,body,bytes}={}) {
  const response = await fetch(base+path,{method,headers:{apikey:anonymous,Authorization:`Bearer ${token}`,
    ...(bytes ? {'Content-Type':'image/png'} : body ? {'Content-Type':'application/json'} : {})},
  body:bytes ?? (body ? JSON.stringify(body) : undefined)})
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer())
  return {status:response.status,ok:response.ok,data}
}

async function install() {
  const bootstrap = await readFile('supabase/tests/disposable_club_bootstrap.sql','utf8')
  // Managed Auth and Storage are initialized by their services. Import only
  // the application-owned legacy baseline from the native test fixture.
  appSql(bootstrap.slice(bootstrap.indexOf('create table public.profiles'),bootstrap.indexOf('create table storage.buckets')))
  const files = (await readdir('supabase/migrations')).sort()
  const installed = new Set()
  async function apply(version) {
    const file = files.find(name => name.startsWith(version))
    assert.ok(file && !installed.has(file),version)
    let statement = await readFile(`supabase/migrations/${file}`,'utf8')
    if (file.startsWith('20261112000400')) statement = statement.slice(statement.indexOf('begin;'),statement.indexOf('commit;')+7)
    try {appSql(statement)} catch (error) {throw new Error(`${file}: ${error.message}`)}
    installed.add(file)
  }
  for (const file of files.filter(name=>name<='20261204000300_club_event_execution.sql')) await apply(file)
  appSql(`alter table public.profiles add column course text, add column university text, add column email text,
    add column created_at timestamptz default now();
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values ('marketplace-images','marketplace-images',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict do nothing;
    create table public.marketplace_listings(id uuid primary key default gen_random_uuid(),seller_id uuid,title text,price numeric,status text default 'Available',
      image_paths text[] not null default '{}',description text,category text,item_condition text,is_negotiable boolean,created_at timestamptz default now());
    alter table public.marketplace_listings enable row level security;
    create policy phase8_legacy_marketplace_read on storage.objects for select to authenticated using(bucket_id='marketplace-images');
    create policy phase8_legacy_marketplace_upload on storage.objects for insert to authenticated with check(bucket_id='marketplace-images');
    create function public.get_marketplace_sellers() returns table(id uuid,full_name text,university text)
      language sql stable security definer set search_path='' as $$select p.id,p.full_name,p.university from public.profiles p
      where campuslink_private.is_verified_student() and exists(select from public.marketplace_listings l where l.seller_id=p.id)$$;`)
  const ledger = await readFile('docs/prototype-installation-ledger.csv','utf8')
  for (const line of ledger.trim().split(/\r?\n/).slice(1)) await apply(line.split(',')[0])
  for (const version of ['20261205000100','20261205000200','20261212001300','20261212001400',
    '20261212001500','20261212001600','20261212001700']) await apply(version)
  for (const file of files.filter(name=>name.startsWith('20261214') && name!==deliveryBoundary)) await apply(file)
  assert.deepEqual(files.filter(file=>!installed.has(file)),[deliveryBoundary])
  console.log(`PASS ${installed.size} repository migrations on disposable PostgreSQL with provider-managed Auth, Storage and Realtime schemas`)
}

function check(result,description) {
  assert.ok(result.ok,`${description}: HTTP ${result.status} (${result.data?.code ?? result.data?.error_code ?? 'no response code'})`)
  return result.data
}

async function verifyStorage({storage,student,reporter,admin,rpc,suspensionBody}) {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2pYAAAAASUVORK5CYII=','base64')
  const path = `marketplace-images/${student.id}/${randomUUID()}.png`
  const upload = await request(storage,`/object/${path}`,{method:'POST',token:student.token,bytes})
  check(upload,'authenticated upload')
  const download = token=>request(storage,`/object/authenticated/${path}`,{token})
  assert.deepEqual(check(await download(student.token),'authenticated owner download'),bytes)
  assert.equal((await download(reporter.token)).ok,false)
  assert.equal((await download(anonymous)).ok,false)
  assert.equal((await request(storage,`/object/sign/${path}`,{method:'POST',token:student.token,body:{expiresIn:30}})).ok,false)
  const signed = check(await request(storage,`/object/sign/${path}`,{method:'POST',token:service,body:{expiresIn:60}}),'fixture bearer link')
  const signedPath = signed.signedURL.replace(/^\/storage\/v1/, '')
  const overview = check(await rpc('campuslink_admin_student_governance',admin.token,{p_student:student.id}),'discipline revision')
  const suspended = check(await rpc('decide_student_account',admin.token,{...suspensionBody,p_expected:overview.restrictions.account.decision}), 'Storage suspension')
  assert.equal((await download(student.token)).ok,false)
  assert.equal((await request(storage,`/object/marketplace-images/${student.id}/${randomUUID()}.png`,{method:'POST',token:student.token,bytes})).ok,false)
  assert.deepEqual(check(await request(storage,signedPath),'previously issued bearer link'),bytes)
  check(await rpc('decide_student_account',admin.token,{...suspensionBody,p_action:'reinstate',p_expected:suspended}),'Storage reinstatement')
  assert.deepEqual(check(await download(student.token),'Storage after reinstatement'),bytes)
  assert.equal(sql(`select owner_id from storage.objects where bucket_id='marketplace-images' and name=${quote(path.slice('marketplace-images/'.length))}`),student.id)
  console.log('PASS real Storage object bytes and ownership, anonymous and unrelated denial, signed URL creation denial and existing bearer-link behavior')
  return {path, bytes}
}

async function verifyProtectedDelivery({auth,storage,student,reporter,admin,rpc,suspensionBody,fixture}) {
  const {path, bytes} = fixture
  const [bucket, ...segments] = path.split('/')
  const name = segments.join('/')
  const handler = createProtectedFileHandler({
    authenticate: async token => (await request(auth,'/user',{token})).ok,
    authorize: async (token, target) => {
      const result = await rpc('can_deliver_protected_file',token,{p_bucket:target.bucket,p_path:target.path})
      return result.ok && result.data===true
    },
    download: target => fetch(storage+`/object/authenticated/${target.bucket}/${target.path}`,{
      headers:{Authorization:`Bearer ${service}`},cache:'no-store',
    }),
  })
  const deliver = (token, target={bucket,path:name}) => handler(new Request('http://fixture/protected-file',{
    method:'POST', headers:token ? {Authorization:`Bearer ${token}`} : {}, body:JSON.stringify(target),
  }))
  async function verifyResult(token, status) {
    const response = await deliver(token)
    assert.equal(response.status,status)
    assert.match(response.headers.get('cache-control'),/private, no-store/)
    assert.equal(response.headers.get('cdn-cache-control'),'no-store')
    if (status===200) assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
    else await response.body?.cancel()
  }
  await verifyResult(student.token,200)
  await verifyResult(reporter.token,404)
  await verifyResult(null,401)
  assert.equal((await deliver(student.token,{bucket,path:'../other.png'})).status,400)

  const signed = check(await request(storage,'/object/sign/'+path,{method:'POST',token:service,body:{expiresIn:180}}),'bearer issued before boundary')
  const signedPath = signed.signedURL.replace(/^\/storage\/v1/, '')
  appSql(await readFile('supabase/migrations/'+deliveryBoundary,'utf8'))
  const rawDownload = () => request(storage,'/object/authenticated/'+path,{token:student.token})
  assert.equal((await rawDownload()).ok,false,'old download path remains closed for an active student')
  assert.equal((await request(storage,'/object/sign/'+path,{method:'POST',token:student.token,body:{expiresIn:30}})).ok,false)
  const freshUpload = `${bucket}/${student.id}/${randomUUID()}.png`
  assert.equal((await request(storage,'/object/upload/sign/'+freshUpload,{method:'POST',token:student.token,body:{}})).ok,false)
  check(await request(storage,'/object/'+freshUpload,{method:'POST',token:student.token,bytes}),'ordinary upload after closing direct download')
  await verifyResult(student.token,200)

  const overview = check(await rpc('campuslink_admin_student_governance',admin.token,{p_student:student.id}),'delivery test revision')
  const decision = check(await rpc('decide_student_account',admin.token,{...suspensionBody,p_expected:overview.restrictions.account.decision}),'delivery test suspension')
  await verifyResult(student.token,404)
  // The new boundary closes direct authenticated reads and new signing.
  // Existing bearer URLs have an independent expiry and cache lifecycle.
  assert.deepEqual(check(await request(storage,signedPath),'legacy bearer URL remains independent'),bytes)
  check(await rpc('decide_student_account',admin.token,{...suspensionBody,p_action:'reinstate',p_expected:decision}),'delivery test reinstatement')
  await verifyResult(student.token,200)
  assert.equal((await rawDownload()).ok,false)
  console.log('PASS protected delivery with real GoTrue, PostgREST and Storage, unchanged JWT, no-store responses, closed direct routes and preserved upload')
}

async function verifyRealtime({realtime,admin,reporter,student,rpc}) {
  sql(`do $$begin if not exists(select from pg_publication where pubname='supabase_realtime') then
      create publication supabase_realtime; end if; end$$;
    alter publication supabase_realtime add table public.club_applications;`)
  // Mirror the gateway's path and tenant Host, without DNS changes or a public binding.
  const bridge = createServer((_,response)=>{response.writeHead(404).end()})
  const streams = new Set()
  bridge.on('upgrade',(incoming,downstream,head)=>{
    const upstream=connect(Number(new URL(realtime).port),'127.0.0.1',()=>{
      const headers=Object.entries(incoming.headers).filter(([key])=>key!=='host').map(([key,value])=>`${key}: ${value}`).join('\r\n')
      upstream.write(`GET ${incoming.url.replace(/^\/realtime\/v1/,'/socket')} HTTP/1.1\r\nHost: realtime-dev.localhost\r\n${headers}\r\n\r\n`)
      if(head.length)upstream.write(head)
      downstream.pipe(upstream).pipe(downstream)
    })
    for(const socket of [upstream,downstream]) {
      streams.add(socket)
      socket.on('close',()=>streams.delete(socket))
      socket.on('error',()=>{upstream.destroy();downstream.destroy()})
    }
  })
  await new Promise((resolve,reject)=>{bridge.once('error',reject);bridge.listen(0,'127.0.0.1',resolve)})
  const endpoint=`http://127.0.0.1:${bridge.address().port}`
  const participants = [admin,student,reporter]
  const clients = participants.map(user=>createClient(endpoint,anonymous,{accessToken:async()=>user.token,auth:{persistSession:false}}))
  try {
    const ids = [randomUUID(),randomUUID()]
    const events = [0,0,0]
    await Promise.all(clients.map((client,index)=>client.realtime.setAuth(participants[index].token)))
    await Promise.all(clients.map((client,index) => new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Realtime subscription timeout')),10000)
      client.channel(`phase8-withdrawals-${index}`,{config:{postgres_changes_options:{wait:true,timeout:8000}}}).on('postgres_changes',{
        event:'UPDATE',schema:'public',table:'club_applications',filter:'status=eq.withdrawn',
      },()=>{events[index]++}).subscribe(status=>{
        if(status==='SUBSCRIBED'){clearTimeout(timer);resolve()}
        else if(status==='CHANNEL_ERROR'){clearTimeout(timer);reject(new Error('Realtime subscription rejected'))}
      })
    })))
    async function withdraw(id) {
      sql(`insert into public.club_applications(id,applicant_id,name,description) values (${quote(id)},${quote(reporter.id)},'Synthetic withdrawal','Disposable application');`)
      check(await rpc('withdraw_club_application',reporter.token,{p_application_id:id}),'real Club withdrawal')
    }
    await wait(()=>Number(sql('select count(*) from realtime.subscription'))>=3,'active Postgres Changes subscriptions')
    await withdraw(ids[0])
    await wait(()=>events[0]===1&&events[2]===1,'authorized Realtime event')
    // Remove fixture legacy authority while its existing subscription stays connected.
    sql(`delete from campuslink_private.platform_administrators where user_id=${quote(admin.id)};`)
    await withdraw(ids[1])
    await wait(()=>events[2]===2,'author Realtime control event')
    assert.deepEqual(events,[1,0,2])
    console.log('PASS real Realtime withdrawal subscription rechecks access after authority revocation')
  } catch (error) {
    const log=docker(['logs','--tail','14',`${tag}-realtime`],{allowFailure:true})
    throw new Error(`${error.message}: ${redact((log.stderr+'\n'+log.stdout).trim().slice(-2100))}`)
  } finally {
    for (const client of clients) await client.removeAllChannels()
    for (const socket of streams) socket.destroy()
    await new Promise(resolve=>bridge.close(resolve))
  }
}

function rehearseRecovery() {
  const archive='/tmp/campuslink-phase8-fixture.dump'
  const contents = ['auth.users','public.profiles','public.clubs','public.club_membership_terms','public.marketplace_listings',
    'campuslink_private.academic_questions','campuslink_private.messages','campuslink_private.moderation_reports',
    'campuslink_private.administrative_decisions','campuslink_private.student_appeals','campuslink_private.student_notices','storage.objects']
    .map(relation=>`${quote(relation)},(select md5(coalesce(string_agg(to_jsonb(r)::text,chr(10) order by to_jsonb(r)::text),'')) from ${relation} r)`)
  const query=`select jsonb_build_object('users',(select count(*) from auth.users),
    'profiles',(select count(*) from public.profiles),'membership',(select count(*) from public.club_membership_terms),
    'reports',(select count(*) from campuslink_private.moderation_reports),'notices',(select count(*) from campuslink_private.student_notices),
    'decisions',(select count(*) from campuslink_private.administrative_decisions), 'appeals',(select count(*) from campuslink_private.student_appeals),
    'objects',(select count(*) from storage.objects),'photo_acl',(select count(*) from pg_policies where schemaname='storage' and tablename='objects'),
    'appeal_grant',has_function_privilege('authenticated','public.submit_student_appeal(uuid,text,text,uuid)','execute'),
    'anon_appeal_grant',has_function_privilege('anon','public.submit_student_appeal(uuid,text,text,uuid)','execute'),
    'content_fingerprints',jsonb_build_object(${contents.join(',')}))`
  const baseline = sql(query)
  docker(['exec',database,'pg_dump','-Fc','-U','supabase_admin','-d','postgres','-f',archive])
  sql('create database phase8_recovery template template0;')
  docker(['exec',database,'pg_restore','--exit-on-error','--single-transaction','-U','supabase_admin','-d','phase8_recovery',archive])
  assert.equal(sql(query,'phase8_recovery'),baseline)
  // Database-scoped role settings are infrastructure configuration and must
  // be restored separately from a plain single-database archive.
  sql("alter role authenticator in database phase8_recovery set pgrst.db_pre_request='public.campuslink_student_request_guard';")
  assert.equal(sql(`select 'pgrst.db_pre_request=public.campuslink_student_request_guard'=any(s.setconfig)
    from pg_db_role_setting s join pg_database d on d.oid=s.setdatabase join pg_roles r on r.oid=s.setrole
    where d.datname='phase8_recovery' and r.rolname='authenticator'`),'t')
  console.log('PASS disposable native database archive restoration and separately restored PostgREST binding')
}

try {
  docker(['network','create',net])
  start('database','postgres:17.12.0.006',{POSTGRES_PASSWORD:password},null,['postgres','-D','/etc/postgresql','-c','wal_level=logical'])
  await wait(()=>docker(['exec',database,'pg_isready','-h','127.0.0.1','-U','postgres','-d','postgres'],{allowFailure:true}).status===0,'database')
  sql(`alter role supabase_auth_admin with login password ${quote(password)};
    alter role supabase_storage_admin with login password ${quote(password)};
    alter role authenticator with login password ${quote(password)};
    alter role supabase_admin with login password ${quote(password)};
    create schema if not exists _realtime authorization supabase_admin;
    grant supabase_storage_admin, supabase_auth_admin to postgres;
    grant authenticator to postgres with admin option;`)
  const auth = start('auth','gotrue:v2.199.0',{GOTRUE_API_HOST:'0.0.0.0',GOTRUE_API_PORT:'9999',API_EXTERNAL_URL:'http://localhost',
    GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_DATABASE_URL:dbUri('supabase_auth_admin'),GOTRUE_JWT_SECRET:signingKey,
    GOTRUE_JWT_ADMIN_ROLES:'service_role',GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',
    GOTRUE_SITE_URL:'http://localhost',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'false',
    GOTRUE_MFA_TOTP_ENROLL_ENABLED:'true',GOTRUE_MFA_TOTP_VERIFY_ENABLED:'true'},9999)
  await waitService(()=>fetch(auth+'/health').then(r=>r.ok),'auth')
  const storage = start('storage','storage-api:v1.106.5',{ANON_KEY:anonymous,SERVICE_KEY:service,AUTH_JWT_SECRET:signingKey,
    DATABASE_URL:dbUri('supabase_storage_admin'),POSTGREST_URL:'http://rest:3000',FILE_SIZE_LIMIT:'5242880',
    STORAGE_BACKEND:'file',FILE_STORAGE_BACKEND_PATH:'/var/lib/storage',GLOBAL_S3_BUCKET:'phase8-fixtures',TENANT_ID:'phase8',REGION:'local',
    ENABLE_IMAGE_TRANSFORMATION:'false'},5000)
  await waitService(()=>fetch(storage+'/status').then(r=>r.ok),'storage')
  const realtime = start('realtime','realtime:v2.190.3',{PORT:'4000',DB_HOST:'database',DB_PORT:'5432',DB_NAME:'postgres',
    DB_USER:'supabase_admin',DB_PASSWORD:password,DB_AFTER_CONNECT_QUERY:'SET search_path TO _realtime',DB_ENC_KEY:randomBytes(8).toString('hex'),
    API_JWT_SECRET:signingKey,SECRET_KEY_BASE:randomBytes(48).toString('hex'),METRICS_JWT_SECRET:signingKey,
    APP_NAME:'realtime',SEED_SELF_HOST:'true',RUN_JANITOR:'false',ERL_AFLAGS:'-proto_dist inet_tcp',DNS_NODES:"''"},4000)
  await waitService(()=>request(realtime,'/api/tenants/realtime-dev/health').then(r=>r.ok),'realtime')
  await install()
  const rest = start('rest','postgrest:v16.7',{PGRST_DB_URI:dbUri('authenticator'),PGRST_DB_SCHEMAS:'public',
    PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:signingKey},3000)
  await waitService(()=>request(rest,'/rpc/campuslink_student_domains').then(r=>r.ok),'rest')

  async function signIn(label) {
    const email = `${label}-${randomBytes(5).toString('hex')}@sd.taylors.edu.my`
    const credential = randomBytes(24).toString('hex')
    const user = check(await request(auth,'/admin/users',{method:'POST',token:service,body:{email,password:credential,email_confirm:true}}),'create disposable identity')
    const session = check(await request(auth,'/token?grant_type=password',{method:'POST',body:{email,password:credential}}),'password login')
    sql(`insert into public.profiles(id,full_name,university,student_id,course,email)
      values (${quote(user.id)},'Synthetic Phase 8','Taylor''s University','FIXTURE','Computing',${quote(email)});`)
    return {id:user.id,token:session.access_token,email,credential}
  }
  const student = await signIn('student')
  const reporter = await signIn('reporter')
  const laterReporter = await signIn('later-reporter')
  const admin = await signIn('legacy-admin')
  const reviewer = await signIn('reviewer')
  sql(`insert into campuslink_private.platform_administrators(user_id) values (${quote(admin.id)}),(${quote(reviewer.id)});`)
  const rpc = (name,token,body={})=>request(rest,`/rpc/${name}`,{method:'POST',token,body})
  assert.equal(check(await rpc('campuslink_account_context',student.token),'student account').state,'active')
  assert.equal(check(await rpc('campuslink_account_context',admin.token),'administrator account').authority,'legacy_administrator')
  assert.equal((await rpc('campuslink_admin_student_governance',student.token,{p_student:reporter.id})).ok,false)
  assert.equal((await rpc('read_my_student_governance',anonymous)).ok,false)
  assert.equal((await request(rest,'/student_notices',{token:student.token})).ok,false)

  const question = randomUUID()
  const submitQuestion = (token,id)=>rpc('write_academic_forum',token,{p_action:'create',p_question:id,p_title:'Synthetic Phase 8 discussion',
    p_module:'LOCAL',p_course:'Computing',p_body:'Synthetic discussion for a disposable stack'})
  check(await submitQuestion(student.token,question),'real Forum post')
  const submitReport = token=>rpc('submit_moderation_report',token,{p_kind:'question',p_scope:question,p_item:null,
    p_reason:'Spam',p_explanation:'Synthetic confidential report'})
  const link = check(await submitReport(reporter.token),'real report')
  const reportRows = check(await rpc('list_my_governance_reports',reporter.token),'self-scoped reports')
  assert.equal(reportRows.find(row=>row.id===link)?.status,'pending')
  assert.deepEqual(Object.keys(reportRows[0]).sort(),['content_type','id','reason','status','submitted_at'])
  assert.deepEqual(check(await rpc('list_my_governance_reports',student.token),'unrelated report scope'),[])
  const caseId = sql(`select case_id from campuslink_private.moderation_reports where id=${quote(link)}`)
  const context = check(await rpc('read_moderation_case',admin.token,{p_case:caseId}),'case context')
  assert.equal((await rpc('read_moderation_evidence',student.token,{p_case:caseId,p_report:link})).status,403)
  check(await rpc('read_moderation_evidence',admin.token,{p_case:caseId,p_report:link}),'audited evidence read')
  check(await rpc('decide_moderation_case',admin.token,{p_case:caseId,p_revision:context.revision,p_action:'resolve',p_reason:'Synthetic resolution'}),'case resolution')
  const lateId = check(await submitReport(laterReporter.token),'late report')
  assert.equal(check(await rpc('list_my_governance_reports',laterReporter.token),'late self-scoped report').find(row=>row.id===lateId)?.status,'awaiting_review')
  assert.equal(check(await rpc('list_my_governance_reports',reporter.token),'earlier self-scoped report').find(row=>row.id===link)?.status,'resolved')

  const suspensionBody = {p_student:student.id,p_action:'suspend',p_expected:null,p_reason:'Synthetic confidential reason',p_student_reason:'Synthetic public notice'}
  const suspension = check(await rpc('decide_student_account',admin.token,suspensionBody),'account suspension')
  assert.equal(check(await rpc('campuslink_account_context',student.token),'suspended account context').state,'suspended')
  for (const denial of [await request(rest,'/profiles',{token:student.token}),await submitQuestion(student.token,randomUUID())]) {
    assert.equal(denial.status,403)
    assert.equal(denial.data.message,'Student account participation is suspended.')
  }
  const read = check(await rpc('read_my_student_governance',student.token,{p_offset:0}),'restricted notice')
  assert.equal(read.suspension.explanation,'Synthetic public notice')
  assert.doesNotMatch(JSON.stringify(read),/confidential/)
  const appeal = check(await rpc('submit_student_appeal',student.token,{p_decision:suspension,p_explanation:'Synthetic reconsideration request'}),'restricted appeal')
  assert.equal((await rpc('submit_student_appeal',reporter.token,{p_decision:suspension,p_explanation:'Synthetic unauthorized request'})).status,403)
  const appealRows = check(await rpc('campuslink_admin_student_appeals',reviewer.token,{p_student:student.id}),'administrator appeal context')
  assert.equal(appealRows[0].original.student_explanation,'Synthetic public notice')
  const outcomes = await Promise.all(['accept','deny'].map(p_action=>rpc('decide_student_appeal',reviewer.token,{p_appeal:appeal,
    p_revision:appealRows[0].revision,p_action,p_reason:'Synthetic decision reason',p_student_outcome:'Synthetic outcome'})))
  assert.equal(outcomes.filter(result=>result.ok).length,1)
  assert.equal(outcomes.filter(result=>result.status===409).length,1)
  if (outcomes[1].ok) check(await rpc('decide_student_account',reviewer.token,{...suspensionBody,p_action:'reinstate',p_expected:suspension}),'explicit reinstatement')
  assert.equal(check(await rpc('campuslink_account_context',student.token),'reinstated account context').state,'active')
  check(await submitQuestion(student.token,randomUUID()),'student operation after reinstatement using same Auth JWT')
  console.log('PASS GoTrue sessions, real PostgREST request guard, Forum and report isolation, suspended notice and appeal, concurrent adjudication and reinstatement')

  const storageFixture = await verifyStorage({storage,student,reporter,admin,rpc,suspensionBody})
  if (process.argv.includes('--browser')) {
    let activeSuspension
    await verifyServiceBrowser({auth,rest,storage,anonymous,student,
      suspend:async()=>{
        const current=check(await rpc('campuslink_admin_student_governance',admin.token,{p_student:student.id}),'browser suspension revision')
        activeSuspension=check(await rpc('decide_student_account',admin.token,{...suspensionBody,p_expected:current.restrictions.account.decision}),'browser suspension')
      },reinstate:async()=>{
        check(await rpc('decide_student_account',reviewer.token,{...suspensionBody,p_action:'reinstate',p_expected:activeSuspension}),'browser reinstatement')
      },
    })
  }
  await verifyProtectedDelivery({auth,storage,student,reporter,admin,rpc,suspensionBody,fixture:storageFixture})
  rehearseRecovery()
  if (process.argv.includes('--realtime')) await verifyRealtime({realtime,admin,reporter,student,rpc})
} finally {
  for (const name of containers.reverse()) docker(['rm','-f','-v',name],{allowFailure:true})
  docker(['network','rm',net],{allowFailure:true})
}
