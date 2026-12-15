import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function verifyModerationNative({a,b,as,owner,signIn,race,send,leader,guest,officer,other,otherSession,invited,refreshed,superUser,backup}) {
  const scalar=async(db,sql,args=[])=>(await db.query(sql,args)).rows[0]?.value
  const report=(db,kind,scope,item,reason,revision=null,support=[],explanation='Synthetic report explanation')=>scalar(db,
    'select public.submit_moderation_report($1,$2,$3,$4,$5,$6,$7) value',[kind,scope,item,reason,explanation,revision,support])
  const caseFor=async(db,key)=>scalar(db,'select id value from campuslink_private.moderation_cases where target_key=$1',[String(key)])
  const readCase=(db,id)=>scalar(db,'select public.read_moderation_case($1) value',[id])
  const evidence=(db,id,entry)=>scalar(db,'select public.read_moderation_evidence($1,$2) value',[id,entry])
  const forum=(db,kind,q,reply=null,version=null,body='Synthetic Forum content')=>scalar(db,
    "select public.write_academic_forum($1,$2,$3,null,$4,'Synthetic calculus discussion','MATH-101','Calculus',$5) value",
    [kind,q,reply,version,body])
  const readForum=(db,id)=>scalar(db,'select public.read_academic_question($1) value',[id])
  const moderate=(db,q,action,version,reply=null,caseId=null)=>scalar(db,
    "select public.moderate_forum_content($1,$2,$3,'Synthetic decision',$4,$5) value",[q,action,version,reply,caseId])
  const decide=(db,id,revision,action)=>scalar(db,
    "select public.decide_moderation_case($1,$2,$3,'Synthetic case decision') value",[id,revision,action])
  const participation=(db,student,action,revision=null,expires=null,caseId=null)=>scalar(db,
    "select public.decide_forum_participation($1,$2,'Synthetic participation decision',$3,$4,$5) value",[student,action,revision,expires,caseId])
  const unavailable={code:'42501'},stale={code:'PT409'}
  const q=randomUUID(),r=randomUUID(),future=randomUUID()
  await as(a,leader)
  await forum(a,'create',q)
  await forum(a,'reply',q,r,null,'Synthetic original reply')
  await as(a,guest)
  await assert.rejects(report(a,'question',q,null,'Spam',null,[],'x'.repeat(2001)),{code:'22023'})
  await assert.rejects(report(a,'question',q,null,'Other',null,[],'   '),{code:'22023'})
  await assert.rejects(report(a,'question',q,null,'Prohibited items'),{code:'22023'})
  await assert.rejects(report(a,'question',q,null,'Spam','5'),stale)
  await as(b,leader)
  let threadReport
  await race('Phase 6 capture before Forum edit',async()=>{threadReport=await report(a,'question',q,null,'Spam','1')},
    ()=>forum(b,'edit',q,null,1,'Synthetic changed opening post'),result=>assert.equal(result.error,undefined))
  await as(a,guest)
  await assert.rejects(report(a,'question',q,null,'Spam'),stale)
  const replyReport=await report(a,'reply',q,r,'Suspected academic misconduct','1')
  await as(a,officer)
  const second=await report(a,'question',q,null,'Harassment or bullying','2')
  assert.ok(second)
  await as(a,leader)
  await assert.rejects(report(a,'question',q,null,'Spam'),unavailable)
  await owner(a)
  const threadCase=await caseFor(a,q)
  const replyCase=await caseFor(a,r)
  await as(a,leader)
  for(const dbRole of [leader,guest,officer]) {
    await as(a,dbRole)
    await assert.rejects(readCase(a,threadCase),unavailable)
    await assert.rejects(evidence(a,threadCase,threadReport),unavailable)
    await assert.rejects(a.query('select reporter,confidential from campuslink_private.moderation_reports'),unavailable)
  }
  await signIn(a,other,otherSession)
  const read=await readCase(a,threadCase)
  assert.equal(read.reports.length,2)
  assert.equal(read.current.body,'Synthetic changed opening post')
  assert.equal(Object.hasOwn(read.reports[0],'reporter'),false)
  await assert.rejects(evidence(a,threadCase,replyReport),unavailable)
  const historical=await evidence(a,threadCase,threadReport)
  assert.equal(historical.captured.body,'Synthetic Forum content')
  assert.equal(historical.captured.version,1)
  assert.equal(Object.hasOwn(historical,'reporter'),false)
  const replyHistory=await evidence(a,replyCase,replyReport)
  assert.equal(replyHistory.captured.body,'Synthetic original reply')
  await owner(a)
  assert.equal(await scalar(a,`select count(*)::int value from campuslink_private.administrative_decisions
    where entity_id=$1 and action='confidential_evidence_viewed'`,[threadCase]),1)

  // Equal authority permits finishing another administrator's case and
  // prevents a second stale outcome in either UI or the direct RPC.
  await signIn(a,other,otherSession)
  await signIn(b,superUser,backup)
  await race('Phase 6 concurrent case decisions',
    ()=>decide(a,threadCase,read.revision,'review'),
    ()=>decide(b,threadCase,read.revision,'resolve'),result=>assert.equal(result.error?.code,'PT409'))
  await signIn(a,other,otherSession)
  const reviewing=await readCase(a,threadCase)
  await signIn(a,invited,refreshed)
  await decide(a,threadCase,reviewing.revision,'dismiss')
  const dismissed=await readCase(a,threadCase)
  await signIn(a,superUser,backup)
  await as(b,officer)
  await race('Phase 6 case reopening against a duplicate report',
    ()=>decide(a,threadCase,dismissed.revision,'reopen'),
    ()=>report(b,'question',q,null,'Spam','2'),result=>assert.equal(result.error?.code,'PT409'))
  await signIn(a,superUser,backup)
  const reopened=await readCase(a,threadCase)
  assert.equal(reopened.status,'under_review')
  assert.ok(reopened.decisions.some(row=>row.action==='case_reopened'&&row.reverses_id))
  await decide(a,threadCase,reopened.revision,'resolve')
  await signIn(a,other,otherSession)
  const protectedCase=await readCase(a,threadCase)
  await assert.rejects(decide(a,threadCase,protectedCase.revision,'reopen'),unavailable)
  await assert.rejects(moderate(a,q,'archive',2),unavailable)
  await assert.rejects(forum(a,'archive',q,null,2,'Synthetic former entry point'),unavailable)
  const queue=await scalar(a,`select public.list_moderation_cases(
    p_module=>'forums',p_reason=>'Spam',p_status=>'resolved',p_target=>'question',p_search=>'calculus') value`)
  assert.equal(queue.cases.length,1)
  assert.equal(queue.counts.pending,1)
  assert.equal(queue.counts.resolved,1)
  await signIn(a,superUser,backup)
  await decide(a,threadCase,protectedCase.revision,'reopen')
  await moderate(a,q,'lock',2,null,threadCase)
  await as(a,guest)
  assert.equal((await readForum(a,q)).question.canReply,false)
  await assert.rejects(forum(a,'reply',q,randomUUID()),stale)
  await signIn(a,other,otherSession)
  await assert.rejects(moderate(a,q,'unlock',3),unavailable)
  await signIn(a,superUser,backup)
  await moderate(a,q,'unlock',3,null,threadCase)
  await signIn(a,other,otherSession)
  await moderate(a,q,'hide_reply',1,r,replyCase)
  await as(a,guest)
  assert.equal((await readForum(a,q)).replies.length,0)
  assert.equal((await scalar(a,'select public.read_academic_question($1,false,0,41,$2) value',[q,r])).focused,null)
  await signIn(a,other,otherSession)
  await moderate(a,q,'restore_reply',2,r,replyCase)
  await as(a,leader)
  await forum(a,'remove_reply',q,r,3)
  await as(a,guest)
  assert.equal((await readForum(a,q)).replies.length,0)
  await signIn(a,other,otherSession)
  await assert.rejects(moderate(a,q,'restore_reply',4,r,replyCase),unavailable)
  assert.equal((await evidence(a,replyCase,replyReport)).captured.body,'Synthetic original reply')
  await moderate(a,q,'archive',7,null,threadCase)
  await moderate(a,q,'restore_thread',8,null,threadCase)
  await moderate(a,q,'archive',9,null,threadCase)
  await as(a,guest)
  assert.ok((await readForum(a,q)).question.archivedAt)

  await signIn(a,other,otherSession)
  await as(b,leader)
  let restricted
  await race('Phase 6 Forum restriction before student write',
    async()=>{restricted=await participation(a,leader,'restrict',null,new Date(Date.now()+3600000).toISOString(),threadCase)},
    ()=>forum(b,'create',future),result=>assert.equal(result.error?.code,'42501'))
  await as(a,leader)
  assert.ok(await readForum(a,q))
  assert.equal((await scalar(a,'select public.forum_safety_status() value')).restricted,true)
  await assert.rejects(forum(a,'create',future),unavailable)
  await signIn(a,superUser,backup)
  const lift=await participation(a,leader,'lift',restricted,null,threadCase)
  await as(a,leader)
  await signIn(b,superUser,backup)
  let secondRestriction
  await race('Phase 6 student write before Forum restriction',()=>forum(a,'create',future),
    ()=>participation(b,leader,'restrict',lift,null,threadCase),result=>{assert.equal(result.error,undefined);secondRestriction=result.value})
  await signIn(a,other,otherSession)
  await assert.rejects(participation(a,leader,'lift',secondRestriction),unavailable)
  await signIn(a,superUser,backup)
  const lifted=await participation(a,leader,'lift',secondRestriction,null,threadCase)
  await participation(a,leader,'warn',lifted,null,threadCase)
  await as(a,leader)
  await forum(a,'remove_thread',future,null,1)
  await as(a,guest)
  assert.equal(await readForum(a,future),null)
  await owner(a)
  assert.equal(await scalar(a,"select count(*)::int value from campuslink_private.forum_versions where content_id=$1",[future]),2)

  await as(a,leader)
  const listing=(await a.query(`insert into public.marketplace_listings(seller_id,title,description,price,category,item_condition,
    meetup_other,meetup_acknowledged,meetup_custom_declared) values($1,'Synthetic listing','Synthetic original description',
      10,'Other','Good','Synthetic public entrance',true,true) returning id,listing_revision`,[leader])).rows[0]
  await as(a,guest)
  const conversation=await scalar(a,"select public.open_campuslink_message('marketplace',$1) value",[listing.id])
  const support=(await send(a,'student',null,conversation,'Synthetic supporting message')).rows[0].id
  await as(a,leader)
  const message=(await send(a,'student',null,conversation,'Synthetic original message')).rows[0].id
  await as(a,guest)
  await assert.rejects(report(a,'message',conversation,message,'Spam','1',[support+':2']),unavailable)
  const messageReport=await report(a,'message',conversation,message,'Suspicious Payment Request','1',[support+':1'])
  await as(a,leader)
  await a.query("select public.campuslink_message_mutation('student',null,$1,'edit',p_id=>$2,p_version=>1,p_body=>'Synthetic edited message')",[conversation,message])
  await a.query("select public.campuslink_message_mutation('student',null,$1,'delete',p_id=>$2,p_version=>2)",[conversation,message])
  await a.query("select public.edit_marketplace_listing($1,$2,'{\"description\":\"Synthetic edited description\"}')",[listing.id,listing.listing_revision])
  const listingRevision=await scalar(a,'select listing_revision value from public.marketplace_listings where id=$1',[listing.id])
  await a.query("select public.marketplace_listing_action($1,'Sold',$2,true)",[listing.id,listingRevision])
  await as(a,guest)
  const conversationReport=await report(a,'conversation',conversation,null,'Unsafe Meetup Arrangement')
  const listingReport=await report(a,'listing',listing.id,null,'Scam or fraud')
  assert.ok(conversationReport&&listingReport)
  await assert.rejects(report(a,'conversation',conversation,null,'Spam'),{code:'PT429'})
  await as(a,officer)
  await assert.rejects(report(a,'listing',listing.id,null,'Spam'),unavailable)
  await assert.rejects(report(a,'conversation',conversation,null,'Spam'),unavailable)
  await owner(a)
  const messageCase=await caseFor(a,message)
  const listingCase=await caseFor(a,listing.id)
  await signIn(a,other,otherSession)
  const capturedConversation=(await evidence(a,messageCase,messageReport)).conversation
  assert.deepEqual(capturedConversation.support.map(e=>e.body),['Synthetic supporting message'])
  assert.equal(capturedConversation.message.body,'Synthetic original message')
  assert.ok([capturedConversation.message,...capturedConversation.support].every(version=>!Object.hasOwn(version,'author')))
  assert.equal((await readCase(a,messageCase)).current.removed,'deleted')
  assert.equal((await evidence(a,listingCase,listingReport)).listing.description,'Synthetic original description')
  assert.equal((await readCase(a,listingCase)).current.body,'Synthetic edited description')
  assert.equal((await a.query("select * from public.campuslink_message_reports() where kind='marketplace'")).rowCount,0)
  await assert.rejects(scalar(a,"select public.campuslink_message_history('student',null,$1) value",[conversation]),unavailable)
  await as(a,leader)
  const protectedListing=(await a.query(`insert into public.marketplace_listings(seller_id,title,price,meetup_other,
    meetup_acknowledged,meetup_custom_declared) values($1,'Synthetic protected listing',10,'Synthetic campus entrance',true,true)
    returning id,listing_revision`,[leader])).rows[0]
  await as(a,officer)
  await report(a,'listing',protectedListing.id,null,'Misleading information',protectedListing.listing_revision)
  await owner(a)
  const protectedListingCase=await caseFor(a,protectedListing.id)
  await signIn(a,superUser,backup)
  await decide(a,protectedListingCase,(await readCase(a,protectedListingCase)).revision,'dismiss')
  await signIn(a,other,otherSession)
  await assert.rejects(a.query("select public.moderate_marketplace_listing($1,$2,'blocked','Synthetic bypass')",
    [protectedListing.id,protectedListing.listing_revision]),unavailable)
  const selling=(await scalar(a,'select public.marketplace_admin_seller_state($1) value',[leader])).decision
  await assert.rejects(a.query("select public.marketplace_selling_decision($1,true,null,'Synthetic bypass',$2)",
    [leader,selling]),unavailable)
  await signIn(a,superUser,backup)
  await signIn(b,other,otherSession)
  await race('Phase 6 administrator suspension before confidential evidence',
    ()=>a.query("select public.campuslink_admin_account_action($1,'suspend','Synthetic final perspective')",[other]),
    ()=>evidence(b,messageCase,messageReport),result=>assert.equal(result.error?.code,'42501'))
  await signIn(a,other,otherSession)
  await assert.rejects(evidence(a,messageCase,messageReport),unavailable)
  await assert.rejects(readCase(a,messageCase),unavailable)
  await owner(a)
  console.log('PASS Phase 6 scoped reports, moderation, immutable evidence, direct authorization and suspended administrator')
}
