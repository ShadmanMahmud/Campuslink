import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

export async function verifyStudentGovernance({a,b,as,owner,signIn,race,send,club,leader,guest,officer,other,otherSession,
  invited,refreshed,superUser,backup}) {
  const scalar=async(db,sql,args=[])=>(await db.query(sql,args)).rows[0]?.value
  const guard=async(db,path)=>{
    await db.query("select set_config('request.path',$1,false)",[path])
    return db.query('select public.campuslink_student_request_guard()')
  }
  const request=async(db,path,operation)=>{await guard(db,path);return operation()}
  const administer=(db,user,action,expected=null,expires=null,caseId=null)=>scalar(db,
    "select public.decide_student_account($1,$2,$3,'Confidential synthetic administrator note','Synthetic explanation for the student',$4,$5) value",
    [user,action,expected,expires,caseId])
  const me=db=>scalar(db,'select public.read_my_student_governance() value')
  const context=db=>scalar(db,'select public.campuslink_account_context() value')
  const myAppeals=db=>db.query('select * from public.list_my_student_appeals()')
  const submit=(db,decision,report=null)=>scalar(db,
    "select public.submit_student_appeal($1,'Synthetic appeal explanation','Synthetic supporting note',$2) value",[decision,report])
  const decide=(db,id,version,action)=>scalar(db,
    "select public.decide_student_appeal($1,$2,$3,'Confidential synthetic review',$4) value",
    [id,version,action,action==='review'?null:'Synthetic appeal update for the student'])
  const appealRow=(db,id)=>scalar(db,
    "select entry value from public.campuslink_admin_student_appeals() entry where entry->>'id'=$1",[id])
  const state=(db,user)=>scalar(db,'select public.campuslink_admin_student_governance($1) value',[user])
  const forum=(db,action,id,version=null)=>scalar(db,
    "select public.write_academic_forum($1,$2,p_expected_version=>$3,p_title=>'Synthetic question',p_module=>'MATH-1',p_course=>'Synthetic module',p_body=>'Synthetic body') value",
    [action,id,version])
  const report=(db,id)=>scalar(db,
    "select public.submit_moderation_report('question',$1,null,'Spam','Synthetic report') value",[id])
  const denied={code:'42501'}, stale={code:'PT409'}
  const aMember=()=>a.query(`select jsonb_build_object(
    'profile',(select to_jsonb(p) from public.profiles p where p.id=$1),
    'terms',(select jsonb_agg(to_jsonb(t) order by t.id) from public.club_membership_terms t where t.student_id=$1),
    'offices',(select jsonb_agg(to_jsonb(o) order by o.id) from public.club_officer_appointments o where o.student_id=$1),
    'leadership',(select jsonb_agg(c.id order by c.id) from public.clubs c where c.leader_id=$1)) value`,[leader])
  const status=(db,key)=>scalar(db,'select campuslink_private.student_suspended($1) value',[key])

  const hook=(await a.query(`select s.setconfig from pg_db_role_setting s
    join pg_roles r on r.oid=s.setrole join pg_database db on db.oid=s.setdatabase
    where r.rolname='authenticator' and db.datname=current_database()`)).rows[0].setconfig
  assert.ok(hook.includes('pgrst.db_pre_request=public.campuslink_student_request_guard'))
  assert.equal(await scalar(a,"select has_function_privilege('anon','public.read_my_student_governance(integer)','execute') value"),false)
  assert.equal(await scalar(a,"select has_table_privilege('authenticated','campuslink_private.student_notices','select') value"),false)
  assert.equal(await scalar(a,"select has_function_privilege('authenticated','campuslink_private.student_notice_content(campuslink_private.administrative_decisions,uuid)','execute') value"),false)
  const unverified=randomUUID()
  await a.query('insert into auth.users(id,email) values($1,$2)',[unverified,unverified+'@sd.taylors.edu.my'])
  await as(a,unverified)
  assert.deepEqual(await context(a),{category:'unavailable',state:'unavailable',authority:null,name:null})
  await assert.rejects(me(a),denied)
  await owner(a)

  const question=randomUUID(), committed=randomUUID()
  const beforeMembership=(await aMember()).rows[0].value
  const photo=leader+'/'+randomUUID()+'.jpg'
  await a.query("insert into storage.objects(bucket_id,name,owner_id) values('marketplace-images',$1,$2)",[photo,leader])
  await as(a,leader)
  await forum(a,'create',question)
  const listing=(await a.query(`insert into public.marketplace_listings(seller_id,title,description,price,image_paths,
    meetup_other,meetup_acknowledged,meetup_custom_declared)
    values($1,'Synthetic seller listing','Synthetic item',10,$2,'Synthetic campus entrance',true,true)
    returning id,listing_revision`,[leader,[photo]])).rows[0]
  await as(a,guest)
  const thread=await scalar(a,"select public.open_campuslink_message('marketplace',$1) value",[listing.id])
  await send(a,'student',null,thread,'Synthetic existing conversation')
  const reportId=await report(a,question)
  const ownReports=(await a.query('select * from public.list_my_governance_reports()')).rows
  assert.ok(ownReports.some(r=>r.id===reportId&&r.status==='pending'))
  assert.ok(ownReports.every(r=>!Object.hasOwn(r,'case_id')&&!Object.hasOwn(r,'reporter')))
  await as(a,leader)
  assert.equal((await a.query('select * from public.list_my_governance_reports() where id=$1',[reportId])).rowCount,0)
  await a.query("select set_config('storage.operation','object.get_authenticated',false)")
  assert.equal((await a.query('select name from storage.objects where name=$1',[photo])).rowCount,1)

  await signIn(a,other,otherSession)
  await as(b,leader)
  let suspension
  await race('Phase 7A suspension before student Data API write',
    async()=>{suspension=await administer(a,leader,'suspend')},
    ()=>request(b,'/rpc/write_academic_forum',()=>forum(b,'create',committed)),
    outcome=>assert.equal(outcome.error?.code,'42501'))
  await owner(a)
  assert.deepEqual((await aMember()).rows[0].value,beforeMembership)
  assert.equal((await a.query('select id from campuslink_private.academic_questions where id=$1',[committed])).rowCount,0)
  await as(a,leader)
  await assert.rejects(request(a,'/profiles',()=>a.query('select * from public.profiles')),denied)
  await assert.rejects(guard(a,'/rpc/read_my_student_governance_extra'),denied)
  assert.equal((await a.query('select * from public.profiles where id=$1',[leader])).rowCount,0)
  assert.equal((await a.query('select name from storage.objects where name=$1',[photo])).rowCount,0)
  await assert.rejects(guard(a,'/rpc/get_my_club_officer_permissions'),denied)
  assert.equal((await a.query('select * from public.get_my_club_officer_permissions($1)',[club])).rows
    .some(row=>Object.values(row).includes(true)),false)
  await a.query("select set_config('storage.operation','object.upload',false)")
  await assert.rejects(a.query("insert into storage.objects(bucket_id,name,owner_id) values('marketplace-images',$1,$2)",
    [leader+'/'+randomUUID()+'.jpg',leader]),denied)
  await assert.rejects(forum(a,'create',committed),denied)
  await assert.rejects(send(a,'student',null,thread,'Cannot send while suspended'),denied)
  await assert.rejects(a.query('select * from public.list_my_governance_reports()'),denied)
  await assert.rejects(state(a,guest),denied)
  await assert.rejects(a.query('select * from campuslink_private.student_appeals'),denied)
  await a.query('begin read only')
  const own=await request(a,'/rpc/read_my_student_governance',()=>me(a))
  await a.query('commit')
  assert.equal(own.suspended,true)
  assert.deepEqual(await request(a,'/rpc/campuslink_account_context',()=>context(a)),
    {category:'student',state:'suspended',authority:null,name:null})
  assert.equal(own.suspension.decision,suspension)
  assert.equal(own.notifications.filter(n=>n.decision_id===suspension).length,1)
  assert.equal(own.suspension.explanation,'Synthetic explanation for the student')
  assert.doesNotMatch(JSON.stringify(own),/Confidential|reporter|actor_id/)
  await assert.rejects(submit(a,suspension,reportId),denied)
  const appeal=await request(a,'/rpc/submit_student_appeal',()=>submit(a,suspension))
  await assert.rejects(submit(a,suspension),stale)
  assert.equal((await request(a,'/rpc/list_my_student_appeals',()=>myAppeals(a))).rows[0].id,appeal)
  await as(a,guest)
  await assert.rejects(submit(a,suspension),denied)
  assert.equal((await myAppeals(a)).rows.length,0)
  assert.equal((await a.query('select id from public.browse_marketplace_listings() where id=$1',[listing.id])).rowCount,0)
  const history=await scalar(a,"select public.campuslink_message_history('student',null,$1) value",[thread])
  assert.equal(history.can_write,false)
  assert.ok(history.messages.some(m=>m.body==='Synthetic existing conversation'))
  await signIn(a,other,otherSession)
  const adminView=await state(a,leader)
  assert.equal(adminView.account.account_state,'suspended')
  assert.equal(adminView.permissions.campuslink,false)
  assert.equal(adminView.cases[0].finding,'allegation')
  const submitted=await appealRow(a,appeal)
  await assert.rejects(decide(a,appeal,submitted.revision,'accept'),denied)
  await signIn(a,invited,refreshed)
  await signIn(b,superUser,backup)
  await race('Phase 7A conflicting appeal reviews',
    ()=>decide(a,appeal,submitted.revision,'review'),()=>decide(b,appeal,submitted.revision,'deny'),
    outcome=>assert.equal(outcome.error?.code,'PT409'))
  await signIn(a,invited,refreshed)
  const underReview=await appealRow(a,appeal)
  const accepted=await decide(a,appeal,underReview.revision,'accept')
  await owner(a)
  const reinstated=await scalar(a,`select id value from campuslink_private.administrative_decisions
    where reverses_id=$1 and action='student_reinstated'`,[suspension])
  assert.ok(reinstated)
  assert.equal(await status(a,leader),false)
  assert.deepEqual((await aMember()).rows[0].value,beforeMembership)
  assert.equal(await scalar(a,`select count(*)::int value from campuslink_private.student_notices
    where student_id=$1 and decision_id in ($2,$3,$4)`,[leader,suspension,reinstated,accepted]),3)
  await as(a,leader)
  assert.equal((await myAppeals(a)).rows[0].outcome,'Synthetic appeal update for the student')
  assert.equal((await context(a)).state,'active')
  assert.equal((await a.query('select * from public.list_my_governance_reports() where id=$1',[reportId])).rowCount,0)

  await signIn(a,superUser,backup)
  const protectedSuspension=await administer(a,leader,'suspend',reinstated)
  await as(a,leader)
  const protectedAppeal=await submit(a,protectedSuspension)
  await signIn(a,other,otherSession)
  await assert.rejects(administer(a,leader,'reinstate',protectedSuspension),denied)
  const protectedRow=await appealRow(a,protectedAppeal)
  for (const action of ['accept','deny','supersede']) {
    await assert.rejects(decide(a,protectedAppeal,protectedRow.revision,action),denied)
  }
  assert.equal((await appealRow(a,protectedAppeal)).revision,protectedRow.revision)
  await signIn(b,superUser,backup)
  await race('Phase 7A protected appeal preliminary review versus terminal decision',
    ()=>decide(a,protectedAppeal,protectedRow.revision,'review'),
    ()=>decide(b,protectedAppeal,protectedRow.revision,'deny'),outcome=>assert.equal(outcome.error?.code,'PT409'))
  await signIn(a,superUser,backup)
  await decide(a,protectedAppeal,(await appealRow(a,protectedAppeal)).revision,'accept')

  // The opposite order allows an already authorized transaction to finish.
  await as(a,guest)
  await signIn(b,invited,refreshed)
  const temporary=new Date(Date.now()+4000).toISOString()
  await race('Phase 7A student Data API write before suspension',
    ()=>request(a,'/rpc/write_academic_forum',()=>forum(a,'create',committed)),
    ()=>administer(b,guest,'suspend',null,temporary),outcome=>assert.equal(outcome.error,undefined))
  await as(a,guest)
  assert.equal((await me(a)).suspended,true)
  for(let i=0;i<40;i++) { if (!(await me(a)).suspended) break; await sleep(150) }
  assert.equal((await me(a)).suspended,false)
  assert.equal((await request(a,'/rpc/list_my_governance_reports',()=>a.query('select id from public.list_my_governance_reports()'))).rows[0].id,reportId)
  await owner(a)
  assert.equal((await a.query('select id from campuslink_private.academic_questions where id=$1',[committed])).rowCount,1)

  await signIn(a,other,otherSession)
  const restrict=(expected)=>scalar(a,`select public.decide_forum_participation($1,'restrict','Confidential Forum reason',$2,
    null,null,'Synthetic public Forum reason') value`,[leader,expected])
  const forumDecision=await restrict(null)
  await as(a,leader)
  const forumAppeal=await submit(a,forumDecision)
  assert.ok((await scalar(a,'select public.read_academic_question($1) value',[question])).question)
  await assert.rejects(forum(a,'create',randomUUID()),denied)
  await signIn(a,other,otherSession)
  const superseding=await restrict(forumDecision)
  await signIn(a,invited,refreshed)
  const staleAppeal=await appealRow(a,forumAppeal)
  await assert.rejects(decide(a,forumAppeal,staleAppeal.revision,'accept'),stale)
  await decide(a,forumAppeal,staleAppeal.revision,'supersede')
  assert.equal((await state(a,leader)).restrictions.forum.decision,superseding)
  await as(a,leader)
  const activeForumAppeal=await submit(a,superseding)
  await signIn(a,invited,refreshed)
  await decide(a,activeForumAppeal,(await appealRow(a,activeForumAppeal)).revision,'accept')
  assert.equal((await state(a,leader)).permissions.forum_participation,true)

  await signIn(a,other,otherSession)
  const sellingDecision=await scalar(a,`select public.marketplace_selling_decision($1,true,null,
    'Confidential Marketplace reason',null,null,'Synthetic public Marketplace reason') value`,[guest])
  await as(a,guest)
  const sellingAppeal=await submit(a,sellingDecision)
  await signIn(a,invited,refreshed)
  await decide(a,sellingAppeal,(await appealRow(a,sellingAppeal)).revision,'accept')
  assert.equal((await state(a,guest)).permissions.marketplace_selling,true)

  await signIn(a,other,otherSession)
  const currentAccount=(await state(a,leader)).restrictions.account.decision
  const warning=await administer(a,leader,'warn',currentAccount)
  await as(a,leader)
  const warningAppeal=await submit(a,warning)
  await signIn(a,invited,refreshed)
  await decide(a,warningAppeal,(await appealRow(a,warningAppeal)).revision,'accept')
  assert.ok((await state(a,leader)).decisions.some(row=>row.reverses_id===warning && row.action==='warning_withdrawn'))

  // The normal marketplace and Forum moderation RPCs remain the way back
  // from an accepted appeal, with the original decisions linked.
  await signIn(a,other,otherSession)
  const blocked=await scalar(a,`select public.moderate_marketplace_listing($1,$2,'blocked','Confidential listing review') value`,
    [listing.id,listing.listing_revision])
  await scalar(a,"select public.moderate_forum_content($1,'archive',1,'Confidential Forum archive') value",[question])
  await owner(a)
  const archived=await scalar(a,`select id value from campuslink_private.administrative_decisions
    where entity_type='academic_question' and entity_id=$1 and action='archived'`,[question])
  await as(a,leader)
  const listingAppeal=await submit(a,blocked)
  const archiveAppeal=await submit(a,archived)
  const noticeFor=async(id)=>(await me(a)).notifications.find(n=>n.decision_id===id)?.affected_content
  assert.deepEqual(await noticeFor(blocked),{kind:'listing',id:listing.id,label:'Synthetic seller listing'})
  assert.deepEqual(await noticeFor(archived),{kind:'thread',id:question,label:'Synthetic question'})
  await as(a,guest)
  assert.equal(await noticeFor(blocked),undefined)
  assert.equal(await noticeFor(archived),undefined)
  await signIn(a,invited,refreshed)
  const listingContext=(await appealRow(a,listingAppeal)).original
  assert.equal(listingContext.listing,listing.id)
  assert.equal(typeof listingContext.recorded_at,'string')
  assert.doesNotMatch(JSON.stringify(listingContext),/Confidential listing review/)
  assert.equal((await appealRow(a,archiveAppeal)).original.question,question)
  await decide(a,listingAppeal,(await appealRow(a,listingAppeal)).revision,'accept')
  await decide(a,archiveAppeal,(await appealRow(a,archiveAppeal)).revision,'accept')
  await owner(a)
  const inverseEntries=(await a.query('select action from campuslink_private.administrative_decisions where reverses_id in ($1,$2)',[blocked,archived])).rows
  assert.deepEqual(inverseEntries.map(row=>row.action).sort(),['moderation_changed','thread_restored'])

  // Cases remain allegations until a separate confirmed finding is recorded.
  const caseId=await scalar(a,'select case_id value from campuslink_private.moderation_reports where id=$1',[reportId])
  await signIn(a,other,otherSession)
  await a.query('select public.read_moderation_evidence($1,$2)',[caseId,reportId])
  const caseVersion=async()=>scalar(a,"select public.read_moderation_case($1)->>'revision' value",[caseId])
  await a.query("select public.decide_moderation_case($1,$2,'resolve','Confidential investigation')",[caseId,await caseVersion()])
  assert.equal((await state(a,leader)).cases.find(c=>c.id===caseId).finding,'allegation')
  const finding=await scalar(a,"select public.confirm_student_case_violation($1,$2,'Confidential finding','Synthetic explanation for confirmed finding') value",[caseId,await caseVersion()])
  assert.equal((await state(a,leader)).cases.find(c=>c.id===caseId).finding,'confirmed_violation')
  await as(a,officer)
  const lateReport=await report(a,question)
  const ownReport=async(id)=>scalar(a,'select to_jsonb(r) value from public.list_my_governance_reports() r where r.id=$1',[id])
  const late=await ownReport(lateReport)
  assert.equal(late.status,'awaiting_review')
  assert.deepEqual(Object.keys(late).sort(),['content_type','id','reason','status','submitted_at'])
  assert.equal(await ownReport(reportId),undefined)
  await as(a,guest)
  assert.equal((await ownReport(reportId)).status,'resolved')
  await signIn(a,other,otherSession)
  await a.query('select public.read_moderation_evidence($1,$2)',[caseId,lateReport])
  await a.query("select public.decide_moderation_case($1,$2,'acknowledge_evidence','Reviewed synthetic late report')",[caseId,await caseVersion()])
  await as(a,officer)
  assert.equal((await ownReport(lateReport)).status,'resolved')
  await as(a,leader)
  const findingAppeal=await submit(a,finding)
  await signIn(a,invited,refreshed)
  await decide(a,findingAppeal,(await appealRow(a,findingAppeal)).revision,'accept')
  assert.equal((await state(a,leader)).cases.find(c=>c.id===caseId).finding,'allegation')

  const reply=randomUUID()
  await as(a,leader)
  await a.query("select public.write_academic_forum('reply',$1,$2,p_body=>'Synthetic reply text')",[committed,reply])
  await signIn(a,other,otherSession)
  await a.query("select public.moderate_forum_content($1,'hide_reply',1,'Confidential reply decision',$2)",[committed,reply])
  await owner(a)
  const replyDecision=await scalar(a,`select id value from campuslink_private.administrative_decisions
    where entity_type='academic_reply' and entity_id=$1 and action='reply_hidden'`,[reply])
  await as(a,leader)
  assert.deepEqual(await noticeFor(replyDecision),{kind:'reply',id:reply,label:'Reply: Synthetic reply text'})
  await as(a,guest)
  assert.equal(await noticeFor(replyDecision),undefined)
  await assert.rejects(decide(a,protectedAppeal,protectedRow.revision,'deny'),denied)

  const newQuestion=async(author=leader,reporter=guest)=>{
    const id=randomUUID()
    await as(a,author)
    await forum(a,'create',id)
    await as(a,reporter)
    const received=await report(a,id)
    await owner(a)
    return [await scalar(a,'select case_id value from campuslink_private.moderation_reports where id=$1',[received]),received,id]
  }
  const revisionFor=(db,id)=>scalar(db,"select public.read_moderation_case($1)->>'revision' value",[id])
  const closeCase=(db,id,revision,action)=>db.query('select public.decide_moderation_case($1,$2,$3,$4)',
    [id,revision,action,'Confidential investigation'])
  const confirm=(db,id,revision)=>scalar(db,`select public.confirm_student_case_violation($1,$2,
    'Confidential finding','Synthetic student-facing finding') value`,[id,revision])
  const [findingCase,findingReport,findingQuestion]=await newQuestion()
  const [alternativeCase]=await newQuestion()
  const [dismissedCase,dismissedReport]=await newQuestion(guest,leader)
  await signIn(a,other,otherSession)
  await a.query('select public.read_moderation_evidence($1,$2)',[findingCase,findingReport])
  await closeCase(a,findingCase,await revisionFor(a,findingCase),'resolve')
  const linkedWarning=await administer(a,leader,'warn',currentAccount,null,findingCase)
  await as(a,leader)
  const linkedAppeal=await submit(a,linkedWarning)
  await signIn(a,superUser,backup)
  await signIn(b,other,otherSession)
  const findingRevision=await revisionFor(a,findingCase)
  const protectedCaseDenial={code:'42501',message:'A protected case requires Super Administrator review.'}
  let protectedFinding
  await race('Phase 7A protected finding before unlinked account suspension',
    async()=>{protectedFinding=await confirm(a,findingCase,findingRevision)},
    ()=>administer(b,leader,'suspend',currentAccount),outcome=>assert.match(outcome.error?.message??'',/protected case/))
  await signIn(a,other,otherSession)
  await assert.rejects(administer(a,leader,'suspend',currentAccount,null,alternativeCase),protectedCaseDenial)
  await assert.rejects(administer(a,leader,'suspend',currentAccount,null,findingCase),protectedCaseDenial)
  assert.ok(await administer(a,leader,'warn',currentAccount,null,alternativeCase))
  await signIn(a,invited,refreshed)
  assert.equal((await appealRow(a,linkedAppeal)).protected,true)
  await assert.rejects(decide(a,linkedAppeal,(await appealRow(a,linkedAppeal)).revision,'deny'),denied)
  await as(a,leader)
  assert.deepEqual(await noticeFor(protectedFinding),{kind:'thread',id:findingQuestion,label:'Synthetic question'})
  assert.doesNotMatch(JSON.stringify(await me(a)),/Confidential|reporter|actor_id|evidence_report/)
  const findingWithdrawal=await submit(a,protectedFinding)
  await signIn(a,superUser,backup)
  await decide(a,findingWithdrawal,(await appealRow(a,findingWithdrawal)).revision,'accept')
  await signIn(a,invited,refreshed)
  assert.equal((await appealRow(a,linkedAppeal)).protected,false)
  await decide(a,linkedAppeal,(await appealRow(a,linkedAppeal)).revision,'deny')

  // A later protected outcome can follow a legitimately serialized sanction.
  await signIn(a,other,otherSession)
  const guestAccount=(await state(a,guest)).restrictions.account.decision
  await signIn(b,superUser,backup)
  await b.query('select public.read_moderation_evidence($1,$2)',[dismissedCase,dismissedReport])
  const dismissedRevision=await revisionFor(b,dismissedCase)
  let independentSuspension
  await race('Phase 7A account suspension before protected case outcome',
    async()=>{independentSuspension=await administer(a,guest,'suspend',guestAccount)},
    ()=>closeCase(b,dismissedCase,dismissedRevision,'dismiss'),outcome=>assert.equal(outcome.error,undefined))
  await signIn(a,other,otherSession)
  const lifted=await administer(a,guest,'reinstate',independentSuspension)
  await assert.rejects(administer(a,guest,'suspend',lifted,null,dismissedCase),protectedCaseDenial)
  await assert.rejects(administer(a,guest,'suspend',lifted),protectedCaseDenial)
  await owner(a)
  console.log('PASS Phase 7A stale sessions, Storage and direct access, durable notices, findings, protected and stale appeals, reinstatement and preservation')
}
