import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'

const proof = () => randomBytes(32).toString('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
const denied = { code:'42501' }

export async function exercisePhase3({a,b,as,owner,install,race,legacyAdmin,guest,send}) {
  await a.query("alter table auth.users add column raw_app_meta_data jsonb not null default '{}',"+
    "add column encrypted_password text,add column deleted_at timestamptz,add column banned_until timestamptz;"+
    "create table auth.mfa_factors(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,status text not null,factor_type text not null);"+
    "create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,aal text not null,factor_id uuid,created_at timestamptz not null default clock_timestamp(),not_after timestamptz);"+
    "create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}')$$")
  await install(a,'20261214000500')
  await install(a,'20261214000600')
  await install(a,'20261214000700')

  async function signIn(db,user,session,aal='aal2',issued=Math.floor(Date.now()/1000)){
    await as(db,user)
    await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,session_id:session,aal,iat:issued})])
  }
  async function getSession(user,factor,aal='aal2'){
    const id=randomUUID()
    await a.query('insert into auth.sessions(id,user_id,aal,factor_id) values($1,$2,$3,$4)',[id,user,aal,factor])
    return id
  }
  async function factor(user,type='totp'){
    const id=randomUUID()
    await a.query("insert into auth.mfa_factors values($1,$2,'verified',$3)",[id,user,type])
    return id
  }
  const context=async db=>(await db.query('select public.campuslink_account_context() ctx')).rows[0].ctx
  const status=async (db,ticket,code)=>(await db.query('select public.campuslink_admin_setup_status($1,$2) status',[ticket,code])).rows[0].status
  const activate=(db,ticket,code,name)=>db.query('select public.campuslink_activate_administrator($1,$2,$3)',[ticket,code,name])
  const prepare=async (db,id,action,email,name,code)=>(await db.query('select public.campuslink_prepare_admin_invitation($1,$2,$3,$4,$5) ticket',[id,action,email,name,digest(code)])).rows[0].ticket
  const confirmed=async user=>a.query("update auth.users set email_confirmed_at=now(),encrypted_password='synthetic password hash' where id=$1",[user])

  // Hosted hook behavior is exercised under precisely the managed hook role.
  await a.query('set role supabase_auth_admin')
  for(const [email,allowed] of [['student@SD.TAYLORS.EDU.MY',true],['person@taylors.edu.my',false],['person@sd.taylors.edu.my.example.invalid',false],['operator@example.invalid',false],['fixture@lab.taylors.edu.my',false]]){
    const result=await a.query('select public.campuslink_before_user_created($1::jsonb) hook',[JSON.stringify({user:{email,user_metadata:{campuslink_admin_invitation:randomUUID()}}})])
    assert.equal(!result.rows[0].hook.error,allowed,email)
  }
  await owner(a)
  const addedStudent=randomUUID(), deceptiveStudent=randomUUID()
  await a.query(`insert into campuslink_private.approved_student_domains values ('lab.taylors.edu.my','taylors.edu.my',true);
    insert into auth.users(id,email,email_confirmed_at) values ('${addedStudent}','fixture@lab.taylors.edu.my',now()),
      ('${deceptiveStudent}','fixture@lab.taylors.edu.my.example.invalid',now());`)
  await a.query('set role anon')
  assert.deepEqual((await a.query('select public.campuslink_student_domains() domains')).rows[0].domains,['lab.taylors.edu.my','sd.taylors.edu.my'])
  await owner(a)
  const separation=await a.query(`select campuslink_private.is_verified_student($1) added,
    campuslink_private.is_verified_student($2) deceptive, campuslink_private.is_verified_student($3) existing,
    public.campuslink_before_user_created('{"user":{"email":"fixture@LAB.TAYLORS.EDU.MY"}}') approved,
    public.campuslink_before_user_created('{"user":{"email":"fixture@notlab.taylors.edu.my"}}') rejected`,
  [addedStudent,deceptiveStudent,guest])
  assert.deepEqual(separation.rows[0],{added:true,deceptive:false,existing:true,approved:{},rejected:{error:{http_code:403,message:'Use your approved Taylor’s student email to create a CampusLink account.'}}})
  await signIn(a,legacyAdmin,null,'aal1')
  assert.equal((await context(a)).authority,'legacy_administrator')
  await assert.rejects(prepare(a,randomUUID(),'invite','unapproved@example.invalid','Forbidden fixture',proof()),denied)
  await owner(a)

  const superUser=randomUUID(), superInvite=randomUUID(), superProof=proof()
  await a.query("insert into auth.users(id,email,raw_app_meta_data,encrypted_password) values($1,'super@example.invalid',$2,'provider placeholder')",
    [superUser,{campuslink_super_setup:superInvite}])
  await assert.rejects(a.query('select campuslink_private.prepare_first_super_administrator($1,$2,$3,$4)',[legacyAdmin,superInvite,'Forbidden takeover',digest(superProof)]),denied)
  const bootstrap=()=>a.query('select campuslink_private.prepare_first_super_administrator($1,$2,$3,$4)',[superUser,superInvite,'Synthetic Super',digest(superProof)])
  await bootstrap()
  await assert.rejects(bootstrap(),denied)
  await signIn(a,superUser,null,'aal1')
  assert.equal((await context(a)).state,'pending')
  await assert.rejects(activate(a,superInvite,superProof,'Synthetic Super'),denied)
  await owner(a)
  await confirmed(superUser)
  const primary=await factor(superUser), second=await factor(superUser)
  const weak=await getSession(superUser,primary,'aal1'), strong=await getSession(superUser,primary)
  await signIn(a,superUser,weak,'aal1')
  assert.equal(await status(a,superInvite,superProof),'ready')
  await assert.rejects(activate(a,superInvite,superProof,'Synthetic Super'),denied)
  await signIn(a,superUser,strong)
  await activate(a,superInvite,superProof,'Synthetic Super')
  assert.equal(await status(a,superInvite,superProof),'used')
  await assert.rejects(activate(a,superInvite,superProof,'Synthetic Super'),denied)
  assert.equal((await context(a)).authority,'super_administrator')
  assert.equal((await a.query('select * from public.campuslink_admin_students(p_id=>$1)',[addedStudent])).rowCount,1)
  assert.equal((await a.query('select * from public.campuslink_admin_students(p_id=>$1)',[deceptiveStudent])).rowCount,0)
  await owner(a)
  await a.query("delete from campuslink_private.approved_student_domains where domain='lab.taylors.edu.my'")
  await signIn(a,superUser,strong)
  await signIn(a,superUser,weak,'aal2')
  assert.equal((await context(a)).state,'mfa_required')
  await assert.rejects(a.query('select * from public.campuslink_admin_accounts()'),denied)
  await owner(a)
  await assert.rejects(a.query("update auth.users set email_confirmed_at=null where id=$1",[superUser]),denied)
  await assert.rejects(a.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[superUser]),denied)
  await assert.rejects(a.query("update auth.users set email='changed@example.invalid' where id=$1",[superUser]),denied)
  await assert.rejects(a.query('delete from auth.mfa_factors where id=$1',[primary]),{code:'23503'})
  await assert.rejects(a.query('delete from campuslink_private.administrator_profiles where user_id=$1',[superUser]),{code:'23503'})
  await assert.rejects(a.query('delete from campuslink_private.administrator_credentials where user_id=$1',[superUser]),denied)
  const backup=await getSession(superUser,second)
  await signIn(a,superUser,backup)
  assert.equal((await context(a)).state,'mfa_required')
  assert.equal((await a.query('select public.campuslink_admin_recovery_reference() ref')).rows[0].ref.session,backup)
  await assert.rejects(a.query("select campuslink_private.recover_administrator_totp($1,$2,'Synthetic case')",[superUser,backup]),denied)
  await owner(a)
  await assert.rejects(a.query("select campuslink_private.recover_administrator_totp($1,$2,'Synthetic case')",[superUser,weak]),denied)
  await a.query("select campuslink_private.recover_administrator_totp($1,$2,'Synthetic case')",[superUser,backup])
  const validFrom=Number((await a.query('select tokens_after from campuslink_private.administrator_credentials where user_id=$1',[superUser])).rows[0].tokens_after)
  await signIn(a,superUser,backup,'aal2',validFrom-1)
  assert.equal((await context(a)).state,'mfa_required')
  await new Promise(resolve=>setTimeout(resolve,1100))
  await signIn(a,superUser,strong)
  assert.equal((await context(a)).state,'mfa_required')
  await signIn(a,superUser,backup)
  assert.equal((await context(a)).authority,'super_administrator')
  console.log('PASS first Super provisioning, exact signup hook, verified TOTP, dependency guards and owner-only recovery')

  const id=randomUUID(), invited=id, oldProof=proof(), freshProof=proof(), email='invited@example.invalid'
  await assert.rejects(prepare(a,randomUUID(),'invite',guest+'@sd.taylors.edu.my','Existing student',proof()),{code:'PT409'})
  await prepare(a,id,'invite',email,'Synthetic invitee',oldProof)
  await assert.rejects(prepare(a,randomUUID(),'invite',email,'Duplicate invitee',proof()),{code:'PT409'})
  await assert.rejects(a.query('select public.campuslink_record_admin_delivery($1,1,true)',[id]),denied)
  await owner(a)
  await a.query('set role service_role')
  await a.query('select public.campuslink_record_admin_delivery($1,1,true)',[id])
  await owner(a)
  const metadata={campuslink_admin_invitation:id}
  await assert.rejects(a.query("insert into auth.users(id,email,raw_app_meta_data) values($1,'wrong@example.invalid',$2)",[id,metadata]),denied)
  await a.query("insert into auth.users(id,email,encrypted_password) values($1,$2,'provider placeholder')",[invited,email])
  await a.query('update auth.users set raw_app_meta_data=$2 where id=$1',[invited,metadata])
  await confirmed(invited)
  const factorId=await factor(invited)
  const stale=await getSession(invited,factorId)
  await signIn(a,invited,stale)
  assert.equal((await context(a)).state,'pending')
  assert.equal(await status(a,id,oldProof),'ready')
  await assert.rejects(a.query('select * from public.campuslink_admin_accounts()'),denied)
  await owner(a)
  await a.query("update campuslink_private.administrator_invitations set issued_at=now()-interval '3 days',expires_at=now()-interval '2 days' where id=$1",[id])
  await signIn(a,invited,stale)
  assert.equal(await status(a,id,oldProof),'expired')
  await assert.rejects(activate(a,id,oldProof,'Expired invitee'),denied)
  await signIn(a,superUser,backup)
  assert.equal((await prepare(a,id,'resend',null,null,freshProof)).generation,2)
  await assert.rejects(prepare(a,id,'resend',null,null,proof()),{code:'PT429'})
  await owner(a)
  const current=await getSession(invited,factorId)
  await signIn(a,invited,stale)
  assert.equal(await status(a,id,freshProof),'invalid')
  await assert.rejects(activate(a,id,freshProof,'Stale invitee'),denied)
  await signIn(a,invited,current)
  assert.equal(await status(a,id,oldProof),'invalid')
  await assert.rejects(activate(a,id,oldProof,'Superseded invitee'),denied)
  assert.equal((await a.query('select public.campuslink_claim_administrator_setup($1,$2) status',[id,freshProof])).rows[0].status,'ready')
  await signIn(a,invited,stale)
  assert.equal((await a.query('select public.campuslink_resume_administrator_setup() setup')).rows[0].setup.state,'invalid')
  await signIn(a,invited,current)
  assert.equal((await a.query('select public.campuslink_resume_administrator_setup() setup')).rows[0].setup.password_set,true)
  await activate(a,null,null,'Synthetic administrator')
  assert.equal((await context(a)).authority,'administrator')
  await assert.rejects(a.query('select * from public.campuslink_admin_account_history($1)',[id]),denied)
  await assert.rejects(a.query("insert into public.profiles(id) values($1)",[invited]),denied)
  const thread=(await a.query("select public.open_campuslink_message('university',$1,$1) thread",[guest])).rows[0].thread
  await send(a,'administrator',null,thread,'Preserve this message')

  const revokeId=randomUUID(), revokeProof=proof(), revokeUser=revokeId
  await signIn(a,superUser,backup)
  await prepare(a,revokeId,'invite','revoked@example.invalid','Revoked fixture',revokeProof)
  await owner(a)
  await a.query("insert into auth.users(id,email,raw_app_meta_data) values($1,'revoked@example.invalid',$2)",[revokeUser,{campuslink_admin_invitation:revokeId}])
  await confirmed(revokeUser)
  const revokeFactor=await factor(revokeUser)
  const revokeSession=await getSession(revokeUser,revokeFactor)
  await signIn(a,superUser,backup)
  await signIn(b,revokeUser,revokeSession)
  await race('invitation revoke before activation',
    ()=>a.query("select public.campuslink_admin_account_action($1,'revoke','Synthetic revoke')",[revokeId]),
    ()=>activate(b,revokeId,revokeProof,'Revoked fixture'),result=>assert.equal(result.error?.code,'42501'))
  await signIn(a,superUser,backup)
  await assert.rejects(a.query("select campuslink_private.retire_revoked_administrator_setup($1,'Synthetic re-invitation')",[revokeId]),denied)
  await owner(a)
  assert.equal((await a.query("select campuslink_private.retire_revoked_administrator_setup($1,'Synthetic re-invitation') as retired",[revokeId])).rows[0].retired,revokeUser)
  assert.equal((await a.query('select 1 from auth.users where id=$1',[revokeUser])).rowCount,0)
  assert.equal((await a.query('select 1 from auth.sessions where id=$1',[revokeSession])).rowCount,0)
  await signIn(a,superUser,backup)
  const replacement=randomUUID()
  await prepare(a,replacement,'invite','revoked@example.invalid','Replacement fixture',proof())
  assert.deepEqual((await a.query('select public.campuslink_admin_account_counts() counts')).rows[0].counts,{active:2,pending:1,suspended:0})
  await assert.rejects(a.query("select campuslink_private.retire_revoked_administrator_setup($1,'Synthetic attempt')",[id]),denied)
  await owner(a)
  await a.query(`insert into campuslink_private.administrator_invitations(id,email,recipient_name,proof_digest,issued_at,expires_at)
    select gen_random_uuid(),'fixture-'||n||'@example.invalid','Pagination fixture',repeat('a',64),now(),
      now()+interval '1 day' from generate_series(1,23) n`)
  await signIn(a,superUser,backup)
  assert.equal((await a.query("select * from public.campuslink_admin_accounts('', 'pending')")).rowCount,21)
  assert.deepEqual((await a.query('select public.campuslink_admin_account_counts() counts')).rows[0].counts,{active:2,pending:24,suspended:0})
  await owner(a)
  await a.query('begin')
  try{
    await a.query('select id from auth.sessions where id=$1 for update',[current])
    await signIn(b,invited,current)
    await assert.rejects(send(b,'administrator',null,thread,'Denied while Auth changes the session'),denied)
  } finally {
    await a.query('rollback')
    await owner(b)
  }
  await a.query('begin')
  try {
    await a.query('select id from auth.mfa_factors where id=$1 for update',[factorId])
    await signIn(b,invited,current)
    await assert.rejects(send(b,'administrator',null,thread,'Denied while Auth changes the factor'),denied)
  } finally {
    await a.query('rollback')
    await owner(b)
  }
  await signIn(a,invited,current)
  await race('Authorized write holds its Auth session against a concurrent downgrade',
    ()=>send(a,'administrator',null,thread,'Authorized before Auth session downgrade'),
    ()=>b.query("update auth.sessions set aal='aal1' where id=$1",[current]),
    outcome=>assert.equal(outcome.value?.rowCount,1))
  await signIn(a,invited,current)
  await assert.rejects(send(a,'administrator',null,thread,'Denied after Auth session downgrade'),denied)
  await owner(a)
  await a.query("update auth.sessions set aal='aal2' where id=$1",[current])
  await signIn(a,superUser,backup)
  await signIn(b,invited,current)
  await race('Phase 3 suspension before Official Message',
    ()=>a.query("select public.campuslink_admin_account_action($1,'suspend','Synthetic suspension')",[id]),
    ()=>send(b,'administrator',null,thread,'Denied during suspension'),result=>assert.equal(result.error?.code,'42501'))
  await signIn(a,superUser,backup)
  await a.query("select public.campuslink_admin_account_action($1,'reactivate','Synthetic reactivation')",[id])
  await signIn(a,invited,current)
  assert.equal((await context(a)).state,'mfa_required')
  await assert.rejects(send(a,'administrator',null,thread,'Denied stale session'),denied)
  await owner(a)
  const refreshed=await getSession(invited,factorId)
  await signIn(a,invited,refreshed)
  assert.equal((await context(a)).authority,'administrator')
  await send(a,'administrator',null,thread,'New session authorized')
  await signIn(a,superUser,backup)
  const history=(await a.query('select * from public.campuslink_admin_account_history($1)',[id])).rows
  assert.deepEqual(history.map(row=>row.action),['reactivated','suspended','activated','resent','delivery_sent','invited'])
  assert.equal((await a.query("select * from public.campuslink_admin_accounts('', 'revoked')")).rows[0].id,revokeId)
  await assert.rejects(a.query('select * from campuslink_private.administrator_account_audit'),denied)
  await owner(a)
  await assert.rejects(a.query('delete from campuslink_private.administrator_account_audit'),denied)
  await a.query('update campuslink_private.account_separation_rollout set strict_administrator_separation=true')
  await signIn(a,legacyAdmin,null,'aal1')
  assert.equal((await context(a)).authority,null)
  assert.equal((await context(a)).category,'student')
  await owner(a)
  console.log('PASS invitations, collision and replay denial, AAL2 activation, concurrent revocation and suspension, stale session and immutable audit')
  return {superUser, backup, invited, refreshed, signIn, prepare, confirmed, factor, getSession, activate}
}
