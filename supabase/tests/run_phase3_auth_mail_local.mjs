import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, createHmac, randomBytes,randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { exerciseBrowserAuth } from './phase3_browser_local.mjs'

// Uses only the three pinned local Docker images below. All tokens, credentials,
// UUIDs and mailbox contents are synthetic and scoped to a disposable stack.
const tag='campuslink-phase3-'+randomBytes(4).toString('hex')
const [net,db,auth,mail]=['net','db','auth','mail'].map(name=>tag+'-'+name)
const password=randomBytes(24).toString('hex')
const jwtSecret=randomBytes(40).toString('hex')
const url='http://127.0.0.1:55445',mailUrl='http://127.0.0.1:55446',origin='http://127.0.0.1:5392'
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const serviceJwt=(()=>{
  const body=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'service_role',iss:'supabase',exp:Math.floor(Date.now()/1000)+3600})
  return body+'.'+createHmac('sha256',jwtSecret).update(body).digest('base64url')
})()
function docker(args,input,success=true){
  const executable=process.env.CAMPUSLINK_TEST_DOCKER || (process.platform==='win32'?'docker.exe':'docker')
  const response=spawnSync(executable,args,{input,encoding:'utf8',windowsHide:true,timeout:60000})
  if(success&&response.error)throw Error('Docker process failed: '+response.error.code)
  if(success&&response.status!==0)throw Error('Docker '+args[0]+' '+(args[1]||'')+' failed: '+(response.stderr??'').split('\n').filter(l=>!l.includes(password)).slice(0,3).join('\n'))
  return response
}
const sql=statement=>docker(['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],statement).stdout.trim()
const quote=value=>"'"+value.replaceAll("'","''")+"'"
const asUser=(token,statement)=>sql("set role authenticated; set request.jwt.claims="+quote(Buffer.from(token.split('.')[1],'base64url').toString())+"; "+statement)
async function wait(check,description){
  for(let attempt=0;attempt<120;attempt++){
    try {const result=await check();if(result)return result}catch {}
    await sleep(320)
  }
  throw Error(description+' did not become ready')
}
function authRun(withHook){
  const env={
    GOTRUE_API_HOST:'0.0.0.0',GOTRUE_API_PORT:'9999',API_EXTERNAL_URL:url,
    GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_DATABASE_URL:'postgres://supabase_auth_admin:'+password+'@database:5432/postgres',
    GOTRUE_JWT_SECRET:jwtSecret,GOTRUE_JWT_ADMIN_ROLES:'service_role',GOTRUE_JWT_AUD:'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',
    GOTRUE_SITE_URL:origin,GOTRUE_URI_ALLOW_LIST:origin+'/admin/accept?invitation=*&proof=*,'+origin+'/reset-password,'+origin+'/login',
    GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'false',
    GOTRUE_SMTP_HOST:'mail',GOTRUE_SMTP_PORT:'1025',GOTRUE_SMTP_ADMIN_EMAIL:'campuslink@example.invalid',
    GOTRUE_SMTP_SENDER_NAME:'CampusLink fixture',GOTRUE_RATE_LIMIT_EMAIL_SENT:'100',
    GOTRUE_SMTP_MAX_FREQUENCY:'1s',GOTRUE_MFA_TOTP_ENROLL_ENABLED:'true',GOTRUE_MFA_TOTP_VERIFY_ENABLED:'true',
    ...(withHook?{GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED:'true',GOTRUE_HOOK_BEFORE_USER_CREATED_URI:'pg-functions://postgres/public/campuslink_before_user_created'}:{}),
  }
  docker(['run','-d','--name',auth,'--network',net,'-p','127.0.0.1:55445:9999',
    ...Object.entries(env).flatMap(([key,value])=>['-e',key+'='+value]),'public.ecr.aws/supabase/gotrue:v2.199.0'])
}
async function api(path,body,token,method='POST'){
  const response=await fetch(url+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
  const data=await response.json()
  if(!response.ok)throw Error('GoTrue '+path.split('?')[0]+' '+response.status+' '+(data.error_code??data.code??''))
  return data
}
async function redeem(email,path,invitation,proof,{browser=false,callbackPath='/admin/accept',verificationType}={}){
  const callback=new URL(callbackPath,origin)
  if(invitation)callback.searchParams.set('invitation',invitation)
  if(proof)callback.searchParams.set('proof',proof)
  const before=await fetch(mailUrl+'/api/v1/messages').then(r=>r.json())
  const previous=new Set(before.messages.map(message=>message.ID))
  const signup = path === '/signup'
  await api(path+'?redirect_to='+encodeURIComponent(callback),
    signup ? {email,password:randomBytes(18).toString('hex')} : {email}, signup ? undefined : serviceJwt)
  const message=await wait(async()=>{
    const index=await fetch(mailUrl+'/api/v1/messages').then(r=>r.json())
    const item=index.messages.find(message=>!previous.has(message.ID)&&message.To.some(to=>to.Address===email))
    return item?fetch(mailUrl+'/api/v1/message/'+item.ID).then(r=>r.json()):null
  },'mail for the synthetic recipient')
  const link=message.Text.match(/https?:\/\/127\.0\.0\.1:[0-9]+\/verify\?[^\s>)\]]+/)?.[0]
    ?? message.HTML.match(/https?:\/\/127\.0\.0\.1:[0-9]+\/verify\?[^"]+/)?.[0].replaceAll('&amp;','&')
  assert.ok(link,'GoTrue verification URL missing from mail')
  if(browser)return link
  if(verificationType){
    const verificationUrl=new URL(link)
    assert.equal(new URL(verificationUrl.searchParams.get('redirect_to')).href,callback.href)
    const token=verificationUrl.searchParams.get('token')
    assert.ok(token,'GoTrue omitted the email proof')
    const result=await api('/verify',{type:verificationType,token_hash:token})
    await assert.rejects(api('/verify',{type:verificationType,token_hash:token}),/otp_expired/)
    return result.access_token
  }
  const result=await fetch(link,{redirect:'manual'})
  const location=new URL(result.headers.get('location'))
  assert.equal(location.origin,origin)
  assert.equal(location.searchParams.get('proof'),proof)
  const token=new URLSearchParams(location.hash.slice(1)).get('access_token')
  assert.ok(token,'GoTrue omitted the Auth session')
  return token
}
function totp(secret){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits=secret.replace(/=+$/,'').split('').map(letter=>alphabet.indexOf(letter).toString(2).padStart(5,'0')).join('')
  const key=Buffer.from((bits.match(/.{8}/g)??[]).map(bits=>parseInt(bits,2)))
  const count=Buffer.alloc(8)
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)))
  const digest=createHmac('sha1',key).update(count).digest()
  return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1e6).padStart(6,'0')
}
async function verifyTotp(token,name){
  const factor=await api('/factors',{factor_type:'totp',friendly_name:name},token)
  return {factor,session:await challengeTotp(token,factor)}
}
async function challengeTotp(token,factor){
  const path='/factors/'+factor.id
  const challenge=await api(path+'/challenge',{},token)
  const verified=await api(path+'/verify',{challenge_id:challenge.id,code:totp(factor.totp.secret)},token)
  return verified
}
async function complete(token,code,invitation,name){
  assert.equal(asUser(token,'select public.campuslink_admin_setup_status('+quote(invitation)+','+quote(code)+');'),'ready')
  const password=randomBytes(18).toString('hex')
  await api('/user',{password},token,'PUT')
  const {factor,session:{access_token:verifiedToken}}=await verifyTotp(token,'Fixture authenticator')
  const result=asUser(verifiedToken,
    'select public.campuslink_activate_administrator('+quote(invitation)+','+quote(code)+','+quote(name)+'); select public.campuslink_account_context();')
  assert.equal(JSON.parse(result.split('\n').at(-1)).state,'active')
  return {token:verifiedToken,factor,password}
}
const sessionId=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).session_id

try {
  docker(['network','create',net])
  docker(['run','-d','--name',db,'--network',net,'--network-alias','database','-e','POSTGRES_PASSWORD='+password,
    'public.ecr.aws/supabase/postgres:17.12.0.006'])
  docker(['run','-d','--name',mail,'--network',net,'--network-alias','mail','-p','127.0.0.1:55446:8025','public.ecr.aws/supabase/mailpit:v1.31.3'])
  await wait(()=>docker(['exec',db,'pg_isready','-h','127.0.0.1','-U','postgres','-d','postgres'],undefined,false).status===0,'disposable database')
  sql('alter role supabase_auth_admin with login password '+quote(password)+';')
  authRun(false)
  await wait(()=>fetch(url+'/health').then(r=>r.ok),'GoTrue')
  sql("create schema if not exists campuslink_private; create table campuslink_private.platform_administrators(user_id uuid primary key);"+
    "create table public.profiles(id uuid primary key references auth.users(id),full_name text,student_id text,course text,university text);"+
    "create table public.clubs(id uuid primary key);"+
    "create table campuslink_private.message_threads(id uuid primary key);"+
    "create table campuslink_private.messages(id bigint primary key);"+
    "create function campuslink_private.is_verified_student(student_id uuid) returns boolean language sql stable as $$ select false $$;"+
    "create function campuslink_private.is_verified_student() returns boolean language sql stable as $$ select campuslink_private.is_verified_student(auth.uid()) $$;")
  // This focused fixture uses the real Auth schema and the original Phase 2 routine contracts.
  for(const n of ['20261214000100_account_authority_foundation','20261214000500_administrator_assurance','20261214000600_administrator_onboarding','20261214000700_student_domains_and_administrator_review']){
    sql(await readFile('supabase/migrations/'+n+'.sql','utf8'))
  }
  sql('grant usage on schema campuslink_private to authenticated;' +
    'grant execute on function campuslink_private.is_platform_administrator() to authenticated;')
  sql(await readFile('supabase/migrations/20261112000200_get_my_clubs_admin_status.sql','utf8'))
  docker(['rm','-f',auth])
  authRun(true)
  await wait(()=>fetch(url+'/health').then(r=>r.ok),'GoTrue with exact-domain hook')
  await assert.rejects(api('/signup',{email:'public@example.invalid',password:randomBytes(18).toString('hex')}),/403/)
  await assert.rejects(api('/signup',{email:'fixture@lab.taylors.edu.my',password:randomBytes(18).toString('hex')}),/403/)
  await redeem('mail-fixture@sd.taylors.edu.my','/signup',null,null,{callbackPath:'/login',verificationType:'signup'})
  const superInvite=randomUUID(), superProof=randomBytes(32).toString('hex')
  const bootstrap=await api('/admin/users',{email:'super@example.invalid',email_confirm:false,
    app_metadata:{campuslink_super_setup:superInvite}},serviceJwt)
  const digest=proof=>createHash('sha256').update(proof).digest('hex')
  sql('select campuslink_private.prepare_first_super_administrator('+[bootstrap.id,superInvite,'Synthetic Super',digest(superProof)].map(quote).join(',')+');')
  const primary=await complete(await redeem(bootstrap.email,'/invite',superInvite,superProof,{verificationType:'invite'}),superProof,superInvite,'Synthetic Super')
  assert.equal(JSON.parse(Buffer.from(primary.token.split('.')[1],'base64url')).role,'authenticated')
  const enrolledBackup=await verifyTotp(primary.token,'Fixture backup authenticator')
  const login=await api('/token?grant_type=password',{email:bootstrap.email,password:primary.password})
  assert.notEqual(sessionId(login.access_token),sessionId(enrolledBackup.session.access_token))
  assert.equal(JSON.parse(asUser(login.access_token,'select public.campuslink_account_context();')).state,'mfa_required')
  await assert.rejects(api('/factors',{factor_type:'totp',friendly_name:'Unapproved replacement'},login.access_token),/403.*insufficient_aal/)
  assert.throws(()=>sql('select campuslink_private.recover_administrator_totp('+[bootstrap.id,sessionId(login.access_token),'Password-only recovery must fail'].map(quote).join(',')+');'),/fresh verified replacement/)
  // A verified backup TOTP must be challenged on the new session, using a fresh code.
  await sleep(30000-Date.now()%30000+1100)
  const backup=await challengeTotp(login.access_token,enrolledBackup.factor)
  const recovery=JSON.parse(asUser(backup.access_token,'select public.campuslink_admin_recovery_reference();'))
  assert.equal(recovery.account,bootstrap.id)
  sql('select campuslink_private.recover_administrator_totp('+[recovery.account,recovery.session,'Synthetic recovery rehearsal'].map(quote).join(',')+');')
  assert.equal(JSON.parse(asUser(backup.access_token,'select public.campuslink_account_context();')).state,'mfa_required')
  await sleep(1100)
  const {access_token:superToken}=await api('/token?grant_type=refresh_token',{refresh_token:backup.refresh_token})
  assert.equal(JSON.parse(asUser(superToken,'select public.campuslink_account_context();')).authority,'super_administrator')
  const invite=randomUUID(),code=randomBytes(32).toString('hex'),address='admin@example.invalid'
  asUser(superToken,'select public.campuslink_prepare_admin_invitation('+[invite,'invite',address,'Synthetic campus operator',digest(code)].map(quote).join(',')+');')
  const invited=await api('/admin/users',{id:invite,email:address,email_confirm:false,app_metadata:{campuslink_admin_invitation:invite}},serviceJwt)
  assert.equal(sql('select user_id from campuslink_private.administrator_invitations where id='+quote(invite)+';'),invited.id)
  const firstLink=await redeem(address,'/invite',invite,code)
  assert.equal(asUser(firstLink,'select public.campuslink_admin_setup_status('+quote(invite)+','+quote(code)+');'),'ready')
  sql("update campuslink_private.administrator_invitations set issued_at=issued_at-interval '2 minutes',"+
    "expires_at=expires_at-interval '2 minutes' where id="+quote(invite)+";")
  const rotated=randomBytes(32).toString('hex')
  asUser(superToken,'select public.campuslink_prepare_admin_invitation('+quote(invite)+",'resend',null,null,"+quote(digest(rotated))+');')
  assert.equal(asUser(firstLink,'select public.campuslink_admin_setup_status('+quote(invite)+','+quote(code)+');'),'invalid')
  const admin=await complete(await redeem(address,'/recover',invite,rotated,{verificationType:'recovery'}),rotated,invite,'Synthetic campus operator')
  assert.equal(JSON.parse(asUser(admin.token,'select public.campuslink_account_context();')).authority,'administrator')
  const recoveryLink=await redeem(address,'/recover',null,null,{browser:true,callbackPath:'/reset-password'})
  const recoveryToken=new URL(recoveryLink).searchParams.get('token')
  assert.ok(recoveryToken,'GoTrue omitted the recovery proof')
  // The confirmation screen sends this POST only after an explicit user action.
  const {access_token:reset}=await api('/verify',{type:'recovery',token_hash:recoveryToken})
  await assert.rejects(api('/verify',{type:'recovery',token_hash:recoveryToken}),/otp_expired/)
  assert.notEqual(sessionId(reset),sessionId(admin.token))
  assert.equal(JSON.parse(asUser(reset,'select public.campuslink_account_context();')).state,'mfa_required')
  const replacementPassword=randomBytes(18).toString('hex')
  await assert.rejects(api('/user',{password:replacementPassword},reset,'PUT'),/401.*insufficient_aal/)
  await sleep(30000-Date.now()%30000+1100)
  const verifiedReset=await challengeTotp(reset,admin.factor)
  await api('/user',{password:replacementPassword},verifiedReset.access_token,'PUT')
  const relogin=await api('/token?grant_type=password',{email:address,password:replacementPassword})
  assert.equal(JSON.parse(asUser(relogin.access_token,'select public.campuslink_account_context();')).state,'mfa_required')
  asUser(superToken,'select public.campuslink_admin_account_action('+[invite,'suspend','Synthetic test reason'].map(quote).join(',')+');')
  assert.equal(JSON.parse(asUser(relogin.access_token,'select public.campuslink_account_context();')).state,'suspended')
  console.log('PASS real GoTrue: invitations, callback and password reset mail, fresh-login backup MFA, owner replacement, stale-token and AAL1 denial')
  const abandoned=randomUUID(), oldProof=randomBytes(32).toString('hex'), browserAddress='browser-admin@example.invalid'
  asUser(superToken,'select public.campuslink_prepare_admin_invitation('+[abandoned,'invite',browserAddress,'Browser Fixture',digest(oldProof)].map(quote).join(',')+');')
  await api('/admin/users',{id:abandoned,email:browserAddress,email_confirm:false,
    app_metadata:{campuslink_admin_invitation:abandoned}},serviceJwt)
  const oldSession=await redeem(browserAddress,'/invite',abandoned,oldProof)
  await api('/user',{password:randomBytes(18).toString('hex')},oldSession,'PUT')
  await api('/factors',{factor_type:'totp',friendly_name:'Abandoned fixture factor'},oldSession)
  asUser(superToken,'select public.campuslink_admin_account_action('+[abandoned,'revoke','Synthetic revocation'].map(quote).join(',')+');')
  sql('select campuslink_private.retire_revoked_administrator_setup('+[abandoned,'Synthetic owner approval'].map(quote).join(',')+');')
  assert.equal(sql('select count(*) from auth.users where id='+quote(abandoned)+';'),'0')
  assert.equal(sql('select count(*) from auth.sessions where user_id='+quote(abandoned)+';'),'0')
  assert.equal(sql('select count(*) from auth.mfa_factors where user_id='+quote(abandoned)+';'),'0')
  assert.equal(asUser(oldSession,'select public.campuslink_admin_setup_status('+[abandoned,oldProof].map(quote).join(',')+');'),'invalid')
  const replacement=randomUUID(), replacementProof=randomBytes(32).toString('hex')
  asUser(superToken,'select public.campuslink_prepare_admin_invitation('+[replacement,'invite',browserAddress,'Browser Fixture',digest(replacementProof)].map(quote).join(',')+');')
  const newPrincipal=await api('/admin/users',{id:replacement,email:browserAddress,email_confirm:false,
    app_metadata:{campuslink_admin_invitation:replacement}},serviceJwt)
  assert.notEqual(newPrincipal.id,abandoned)
  console.log('PASS real GoTrue: revoke, retire a never-activated identity, and provision a fresh UUID without inherited sessions or factors')
  if(process.argv.includes('--browser')){
    await exerciseBrowserAuth({
      origin, authUrl:url, signingSecret:jwtSecret, sql, quote, totp,
      invitationLink:await redeem(browserAddress,'/invite',replacement,replacementProof,{browser:true}),
      makeRecoveryLink:()=>redeem(browserAddress,'/recover',null,null,{browser:true,callbackPath:'/reset-password'}),
    })
  }
} finally {
  for(const name of [auth,mail,db])docker(['rm','-f','-v',name],undefined,false)
  docker(['network','rm',net],undefined,false)
}
