import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const roles = ['anon','authenticated','service_role','supabase_auth_admin']
const policyTables = [
  'public.profiles','public.clubs','public.club_event_revisions','public.club_event_reviews',
  'campuslink_private.account_identities','campuslink_private.administrator_profiles',
  'campuslink_private.account_separation_rollout','storage.objects',
]

export async function authorizationCatalog(db) {
  const sourceFiles = [
    '20261214000100_account_authority_foundation',
    '20261214000200_administrative_account_boundaries',
    '20261214000300_official_messaging_accounts',
    '20261214000400_account_authority_review',
  ]
  const names = new Set([
    'campuslink_private.is_verified_student','campuslink_private.student_profile_complete',
    'campuslink_private.require_university_moderator','campuslink_private.official_event_revision',
  ])
  for(const file of sourceFiles){
    const sql=await readFile('supabase/migrations/'+file+'.sql','utf8')
    for(const match of sql.matchAll(/^create (?:or replace )?function\s+([a-z_]+\.[a-z_]+)\s*\(/gim))names.add(match[1])
  }
  const routines=(await db.query("select n.nspname || '.' || p.proname as name,p.oid::regprocedure::text signature,pg_get_userbyid(p.proowner) owner,"+
    "p.prosecdef definer,p.proconfig settings,p.provolatile volatility,"+
    "array(select role from unnest($2::text[]) role where has_function_privilege(role,p.oid,'EXECUTE')) effective,"+
    "exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where x.grantee=0 and x.privilege_type='EXECUTE') public_execute "+
    "from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname || '.' || p.proname=any($1) order by 1,2",
    [[...names],roles])).rows
  const tables=(await db.query("select n.nspname || '.' || c.relname as name,c.relrowsecurity rls,"+
    "array(select role || ':' || operation from unnest($2::text[]) role cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) operation "+
    "where has_table_privilege(role,c.oid,operation) order by 1) effective,"+
    "array(select pg_get_expr(p.polqual,p.polrelid)::text || ':' || coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'') "+
    "from pg_policy p where p.polrelid=c.oid order by p.polname) policy_expressions "+
    "from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname || '.' || c.relname=any($1) order by 1",
    [policyTables,roles])).rows
  return {routines,tables}
}

export function verifyAuthorizationCatalog(before,after) {
  assert.deepEqual(after.tables,before.tables)
  assert.equal(after.tables.length,policyTables.length)
  assert.ok(after.tables.every(row=>row.rls))
  for(const row of after.tables.filter(row=>row.name.startsWith('campuslink_private.') || ['public.club_event_revisions','public.club_event_reviews'].includes(row.name))) {
    assert.deepEqual(row.effective,[],row.name)
  }
  const previous=new Map(before.routines.map(row=>[row.signature,row]))
  for(const row of after.routines){
    assert.equal(row.owner,'postgres',row.signature)
    assert.deepEqual(row.settings,['search_path=""'],row.signature)
    assert.equal(row.public_execute,false,row.signature)
    if(previous.has(row.signature))assert.deepEqual(row,previous.get(row.signature))
    if(row.name.startsWith('public.'))assert.deepEqual(row.effective,['authenticated'],row.signature)
    if(row.name.startsWith('campuslink_private.')){
      const policyHelper=['is_verified_student()','is_platform_administrator()'].some(helper=>row.signature.endsWith(helper))
      assert.deepEqual(row.effective,policyHelper?['authenticated']:[],row.signature)
    }
  }
  assert.equal(after.routines.length,before.routines.length+3)
  console.log('PASS affected routine ownership, security settings, effective EXECUTE, protected table grants and RLS')
}

export async function exercisePhase2Review({a,b,as,owner,race,independent,guest,club,pending,official,independentThread,legacyAdmin,send}) {
  const [unconfirmed,withoutProfile,missing,request,post,plan,privatePlan,officialRevision,privateRevision,privateOnly,topic]=Array.from({length:11},randomUUID)
  await owner(a)
  for(const [id,email,confirmed,profile] of [
    [unconfirmed,'pending-operator@sd.taylors.edu.my',false,true],
    [withoutProfile,'incomplete-operator@sd.taylors.edu.my',true,false],
  ]){
    await a.query('insert into auth.users values($1,$2,case when $3 then now() end)',[id,email,confirmed])
    await a.query("insert into campuslink_private.account_identities values($1,'administrative','administrator','active')",[id])
    if(profile)await a.query("insert into campuslink_private.administrator_profiles(user_id,full_name) values($1,'Incomplete fixture')",[id])
  }
  for(const id of [unconfirmed,withoutProfile,pending,missing]){
    await a.query("select set_config('request.jwt.claim.sub',$1,false)",[id])
    assert.deepEqual((await a.query('select campuslink_private.is_verified_student() student,campuslink_private.is_verified_student($1) by_id,campuslink_private.student_profile_complete($1) complete,campuslink_private.is_platform_administrator() administrator',[id])).rows[0],
      {student:false,by_id:false,complete:false,administrator:false})
    await as(a,id)
    await assert.rejects(a.query('select * from public.campuslink_admin_students()'),{code:'42501'})
    await owner(a)
  }
  await assert.rejects(a.query('update public.profiles set id=$1 where id=$2',[pending,guest]),{code:'42501'})
  await as(a,guest)
  await assert.rejects(a.query('update public.profiles set id=$1 where id=$2',[missing,guest]),{code:'42501'})
  await assert.rejects(a.query("insert into public.profiles(id,full_name) values($1,'Synthetic renamed owner') on conflict(id) do update set id=excluded.id",[guest]),{code:'42501'})
  await owner(a)
  await a.query("insert into public.club_applications(id,applicant_id,name,description) values($1,$2,'Review fixture','A synthetic pending club application')",[request,guest])
  await a.query("insert into public.club_posts(id,club_id,author_id,title,body,visibility) values($1,$2,$3,'Post fixture','Synthetic post body','club')",[post,club,guest])
  await as(a,guest)
  await a.query("select public.write_academic_forum('create',$1,p_title=>'Moderation fixture',p_module=>'CS100',p_course=>'Computing',p_body=>'Synthetic content')",[topic])
  await as(a,independent)
  const venue=(await a.query("select public.save_club_event_venue(null,null,'Review fixture venue',60,true,null,'Synthetic setup') venue")).rows[0].venue
  await owner(a)
  const {leader_id:leader,leadership_revision:leaderVersion}=(await a.query('select leader_id,leadership_revision from public.clubs where id=$1',[club])).rows[0]
  for(const id of [plan,privatePlan])await a.query("insert into public.club_event_plans(id,club_id,proposer_id,title,description,audience,campus_kind,registration_mode,status) values($1,$2,$3,'Private plan','Synthetic plan description','club','on_campus','open','arrangements')",[id,club,leader])
  // Add hypothetical future columns, then ensure the existing RPCs never expose them.
  await a.query("alter table public.club_event_revisions add column private_fixture text default 'hidden revision'; alter table public.club_event_reviews add column private_fixture text default 'hidden review'")
  for(const [id,planId,number] of [[privateRevision,plan,1],[officialRevision,plan,2],[privateOnly,privatePlan,1]]){
    await a.query("insert into public.club_event_revisions(id,plan_id,revision_number,title,description,audience,campus_kind,venue_id,starts_at,ends_at,expected_attendance,capacity,registration_mode,submitted_by,leader_id_snapshot,leadership_revision) values($1,$2,$3,'Review fixture','Synthetic description','club','on_campus',$4,now()+interval '1 day',now()+interval '1 day 1 hour',30,40,'open',$5,$5,$6)",[id,planId,number,venue,leader,leaderVersion])
  }
  await a.query("insert into public.club_event_audit(plan_id,actor_id,action,after_data) values($1,$2,'submitted',jsonb_build_object('revision',jsonb_build_object('id',$3::text)))",[plan,leader,officialRevision])
  assert.deepEqual((await a.query('select campuslink_private.official_event_revision($1) official,campuslink_private.official_event_revision($2) hidden',[officialRevision,privateRevision])).rows[0],{official:true,hidden:false})
  await as(a,independent)
  await assert.rejects(a.query('select public.get_club_event_submission($1)',[privateRevision]),{code:'42501'})
  await assert.rejects(a.query('select public.get_club_event_submissions($1)',[privatePlan]),{code:'42501'})
  await assert.rejects(a.query('select public.get_club_event_review_display(array[$1,$2]::uuid[])',[officialRevision,privateRevision]),{code:'42501'})
  await assert.rejects(a.query('select campuslink_private.official_event_revision($1)',[officialRevision]),{code:'42501'})
  await assert.rejects(a.query('select * from public.club_event_revisions'),{code:'42501'})
  const visible=(await a.query('select public.get_club_event_submissions($1) submission',[plan])).rows.map(row=>row.submission)
  assert.deepEqual(visible.map(row=>row.revision.id),[officialRevision])
  assert.equal(visible[0].review,null)
  assert.ok(!('private_fixture' in visible[0].revision))
  assert.ok(!('submitted_by' in visible[0].revision))
  await a.query('select public.get_club_event_review_display(array[$1]::uuid[])',[officialRevision])
  await owner(a)
  await a.query("insert into public.club_event_reviews(revision_id,decision,reviewer_id,reason) values($1,'rejected',$2,'Synthetic reason')",[officialRevision,independent])
  await as(a,independent)
  const reviewed=(await a.query('select public.get_club_event_submission($1) submission',[officialRevision])).rows[0].submission
  assert.ok(reviewed.review)
  assert.ok(Object.hasOwn(reviewed.review,'availability_reference'))
  assert.ok(!('private_fixture' in reviewed.review))
  assert.ok(!('reviewer_id' in reviewed.review))
  await as(a,leader)
  assert.equal((await a.query('select public.get_club_event_submission($1) submission',[privateRevision])).rows[0].submission.revision.id,privateRevision)
  await as(a,guest)
  await assert.rejects(a.query('select public.get_club_event_submission($1)',[officialRevision]),{code:'42501'})
  await assert.rejects(a.query("select public.review_club_application($1,'rejected','Synthetic reason')",[request]),{code:'42501'})
  await owner(a)
  console.log('PASS current eligibility, immutable profile ownership, and official Event revision allowlists across roles')

  const writeCalls=[
    ['venue create', "select public.save_club_event_venue(null,null,'Denied venue',60,true,null,'Synthetic reason')",[]],
    ['venue update', "select public.save_club_event_venue($1,1,'Denied venue edit',60,true,null,'Synthetic reason')",[venue]],
    ['venue buffers', "select public.set_club_event_venue_buffers($1,1,0,0,'Synthetic reason')",[venue]],
    ['Club application decision',"select public.review_club_application($1,'rejected','Synthetic reason')",[request]],
    ['Club status change',"select public.change_club_status($1,'active','suspended','Synthetic reason','Synthetic notice')",[club]],
    ['Club post moderation',"select public.moderate_club_post($1,1,true,'Synthetic reason')",[post]],
    ['Forum archive',"select public.write_academic_forum('archive',$1,p_expected_version=>1,p_body=>'Synthetic reason')",[topic]],
    ['University announcement',"select public.save_university_announcement($1,0,'draft','Denied draft','Synthetic content')",[randomUUID()]],
  ]
  const rejected=outcome=>assert.equal(outcome.error?.code,'42501',outcome.error?.message)
  const suspend=()=>a.query("update campuslink_private.account_identities set state='suspended' where user_id=$1",[independent])
  for(const [label,statement,parameters] of writeCalls){
    await as(b,independent)
    await race('suspension before '+label,suspend,()=>b.query(statement,parameters),rejected)
    await a.query("update campuslink_private.account_identities set state='active' where user_id=$1",[independent])
  }
  await as(b,independent)
  await race('suspension before Official Message',suspend,
    ()=>send(b,'administrator',null,independentThread,'Denied independent administrator send'),rejected)
  await a.query("update campuslink_private.account_identities set state='active' where user_id=$1",[independent])
  await as(b,independent)
  await race('administrator profile removal before an authorized write',
    ()=>a.query('delete from campuslink_private.administrator_profiles where user_id=$1',[independent]),
    ()=>b.query(writeCalls[0][1]),rejected)
  await a.query("insert into campuslink_private.administrator_profiles(user_id,full_name) values($1,'Synthetic administrator')",[independent])
  const denialState=await a.query(`select
    (select status from public.club_applications where id=$1) application,
    (select status from public.clubs where id=$2) club,
    (select is_archived from public.club_posts where id=$3) post,
    (select archived_at from campuslink_private.academic_questions where id=$4) question,
    (select count(*) from public.club_event_venues where name in ('Denied venue','Denied venue edit')) venues,
    (select count(*) from campuslink_private.university_announcements where id=$5) announcements`,
  [request,club,post,topic,writeCalls.at(-1)[2][0]])
  assert.deepEqual(denialState.rows[0],{application:'pending',club:'active',post:false,question:null,venues:'0',announcements:'0'})
  await as(a,independent)
  await a.query('begin')
  try {
    for(const [,statement,parameters] of writeCalls.slice(3,7))await a.query(statement,parameters)
    await owner(a)
    const snapshot=(await a.query('select administrator_name_snapshot from public.club_post_moderation_history where post_id=$1',[post])).rows[0]
    assert.equal(snapshot.administrator_name_snapshot,'Synthetic administrator')
  } finally {
    await a.query('rollback')
    await owner(a)
  }
  // A write that already holds the shared authority lock can finish first.
  await as(a,independent)
  await race('venue save holds authority until commit',
    ()=>a.query("select public.save_club_event_venue($1,1,'Authorized venue edit',60,true,null,'Synthetic reason')",[venue]),
    ()=>b.query("update campuslink_private.account_identities set state='suspended' where user_id=$1",[independent]),
    result=>assert.equal(result.value?.rowCount,1))
  assert.equal((await a.query('select version from public.club_event_venues where id=$1',[venue])).rows[0].version,'2')
  await a.query("update campuslink_private.account_identities set state='active' where user_id=$1",[independent])
  // Preserve the registry row for the parent suite's strict-cutover comparison.
  await as(b,legacyAdmin)
  await race('legacy revocation before Official Message',
    ()=>a.query('delete from campuslink_private.platform_administrators where user_id=$1',[legacyAdmin]),
    ()=>send(b,'administrator',null,official,'Denied legacy send'),rejected)
  await a.query('insert into campuslink_private.platform_administrators(user_id) values($1)',[legacyAdmin])
}
