import assert from 'node:assert/strict'

export async function verifyModerationReview({a,b,as,owner,signIn,send,race,leader,guest,officer,other,otherSession,superUser,backup,saleThread}) {
  const scalar=async(db,sql,args=[])=>(await db.query(sql,args)).rows[0]?.value
  const report=(db,kind,scope,item=null,support=[])=>scalar(db,
    "select public.submit_moderation_report($1,$2,$3,'Spam','Synthetic report',null,$4) value",[kind,scope,item,support])
  const byTarget=(key)=>scalar(a,'select id value from campuslink_private.moderation_cases where target_key=$1',[key])
  const read=(db,id)=>scalar(db,'select public.read_moderation_case($1) value',[id])
  const evidence=(db,id,entry)=>scalar(db,'select public.read_moderation_evidence($1,$2) value',[id,entry])
  const decide=(db,id,rev,kind)=>scalar(db,
    "select public.decide_moderation_case($1,$2,$3,'Synthetic decision') value",[id,rev,kind])
  const moderate=(db,id,rev,pCase,action='blocked')=>scalar(db,pCase?
    "select public.moderate_marketplace_listing($1,$2,$3,'Synthetic moderation',$4) value":
    "select public.moderate_marketplace_listing($1,$2,$3,'Synthetic moderation') value",pCase?[id,rev,action,pCase]:[id,rev,action])
  const selling=(db,restrict,expected,pCase)=>scalar(db,pCase?
    "select public.marketplace_selling_decision($1,$2,null,'Synthetic seller action',$3,$4) value":
    "select public.marketplace_selling_decision($1,$2,null,'Synthetic seller action',$3) value",pCase?[leader,restrict,expected,pCase]:[leader,restrict,expected])
  const saleState=()=>scalar(a,'select public.marketplace_admin_seller_state($1) value',[leader])
  const open=(db,id)=>scalar(db,"select public.open_campuslink_message('marketplace',$1) value",[id])
  const revision=(db,id)=>scalar(db,'select listing_revision value from public.marketplace_listings where id=$1',[id])
  const create=async()=> (await a.query(`insert into public.marketplace_listings(seller_id,title,description,price,
    meetup_other,meetup_acknowledged,meetup_custom_declared)
    values($1,'Synthetic listing','Synthetic opening description',10,'Synthetic campus location',true,true)
    returning id,listing_revision`,[leader])).rows[0]
  const denied={code:'42501'}

  await as(a,leader)
  const main=await create()
  const independent=await create()
  await as(a,guest)
  const t=await open(a,main.id)
  const support=(await send(a,'student',null,t,'Synthetic supporting message')).rows[0].id
  await as(a,officer)
  const pinned=await open(a,main.id)
  await as(a,leader)
  const msg=(await send(a,'student',null,t,'Synthetic reported message')).rows[0].id
  const older=(await send(a,'student',null,pinned,'Synthetic pinned message')).rows[0].id
  await a.query(`select public.edit_marketplace_listing($1,$2,'{"description":"Synthetic current description"}')`,[main.id,main.listing_revision])
  const current=await revision(a,main.id)
  await as(a,guest)
  const rMsg=await report(a,'message',t,msg,[support+':1'])
  const rConversation=await report(a,'conversation',t,null,[msg+':1'])
  const rListing=await report(a,'listing',main.id)
  const rLegacy=await report(a,'conversation',saleThread)
  await owner(a)
  const messageCase=await byTarget(msg)
  const conversationCase=await byTarget(t)
  const listingCase=await byTarget(main.id)
  const legacyCase=await byTarget(saleThread)
  await signIn(a,superUser,backup)
  const msgProof=await evidence(a,messageCase,rMsg)
  assert.equal(msgProof.listing_evidence_source,'current_listing')
  assert.equal(msgProof.listing.description,'Synthetic current description')
  assert.equal(msgProof.conversation.message.participant_role,'reported_participant')
  assert.equal(msgProof.conversation.support[0].participant_role,'reporting_participant')
  assert.equal(Object.hasOwn(msgProof,'reporter'),false)
  assert.equal(Object.hasOwn(msgProof.conversation.support[0],'author'),false)
  const conversationProof=await evidence(a,conversationCase,rConversation)
  assert.equal(conversationProof.listing_evidence_source,'current_listing')
  assert.equal(conversationProof.listing.description,'Synthetic current description')
  assert.equal(conversationProof.conversation.support[0].participant_role,'reported_participant')
  const legacyProof=await evidence(a,legacyCase,rLegacy)
  assert.equal(legacyProof.listing_evidence_source,'unavailable')
  assert.equal(legacyProof.listing,null)
  assert.equal((await evidence(a,listingCase,rListing)).listing_evidence_source,'current_listing')

  const protectedOutcome=await decide(a,messageCase,(await read(a,messageCase)).revision,'dismiss')
  await signIn(a,other,otherSession)
  await assert.rejects(moderate(a,main.id,current),denied)
  await assert.rejects(moderate(a,main.id,current,conversationCase),denied)
  const sellingRevision=(await saleState()).decision
  await assert.rejects(selling(a,true,sellingRevision),denied)
  await assert.rejects(selling(a,true,sellingRevision,listingCase),denied)
  assert.ok(await moderate(a,independent.id,independent.listing_revision))
  const original=await read(a,messageCase)
  assert.equal(original.status,'dismissed')
  assert.equal(original.protected,true)

  await signIn(a,superUser,backup)
  const independentRevision=await scalar(a,"select public.marketplace_admin_listing_state($1)->>'revision' value",[independent.id])
  await assert.rejects(moderate(a,independent.id,independentRevision,conversationCase,'archived'),denied)
  const linkedSale=await selling(a,true,sellingRevision,conversationCase)
  const linkedListing=await moderate(a,main.id,current,conversationCase)
  const caseHistory=(await read(a,conversationCase)).decisions
  assert.equal(caseHistory.find(x=>x.id===linkedSale).investigation_id,conversationCase)
  assert.equal(caseHistory.find(x=>x.id===linkedListing).investigation_id,conversationCase)
  await as(a,officer)
  const oldMessageReport=await report(a,'message',pinned,older)
  await owner(a)
  const oldMessageCase=await byTarget(older)
  await signIn(a,other,otherSession)
  const olderProof=await evidence(a,oldMessageCase,oldMessageReport)
  assert.equal(olderProof.listing_evidence_source,'conversation_opening')
  assert.equal(olderProof.listing.description,'Synthetic opening description')

  // The original dismissal remains protected while a separate late report is
  // pending. An administrator can acknowledge reviewed evidence independently.
  await signIn(a,superUser,backup)
  await decide(a,listingCase,(await read(a,listingCase)).revision,'dismiss')
  const closed=await read(a,listingCase)
  assert.equal(closed.awaiting_evidence,0)
  await as(a,officer)
  await signIn(b,other,otherSession)
  let lateReport
  await race('Phase 6 late report before stale case action',
    async()=>{lateReport=await report(a,'listing',main.id)},
    ()=>decide(b,listingCase,closed.revision,'acknowledge_evidence'),result=>assert.equal(result.error?.code,'PT409'))
  await signIn(a,other,otherSession)
  const waiting=await read(a,listingCase)
  assert.notEqual(waiting.revision,closed.revision)
  assert.equal(waiting.status,'dismissed')
  assert.equal(waiting.protected,true)
  assert.equal(waiting.awaiting_evidence,1)
  assert.equal(waiting.reports[0].id,lateReport)
  assert.equal(waiting.reports[0].awaiting_review,true)
  const queue=await scalar(a,"select public.list_moderation_cases(p_status=>'dismissed',p_awaiting=>true) value")
  assert.deepEqual(queue.cases.map(row=>row.id),[listingCase])
  await assert.rejects(decide(a,listingCase,waiting.revision,'acknowledge_evidence'),{code:'PT422'})
  assert.equal((await evidence(a,listingCase,lateReport)).listing_evidence_source,'conversation_opening')
  const acknowledgement=await decide(a,listingCase,waiting.revision,'acknowledge_evidence')
  const marked=await read(a,listingCase)
  assert.equal(marked.awaiting_evidence,0)
  assert.equal(marked.protected,true)
  assert.equal(marked.status,'dismissed')
  assert.ok(marked.decisions.some(d=>d.id===acknowledgement&&d.action==='case_evidence_reviewed'))
  await assert.rejects(decide(a,listingCase,marked.revision,'reopen'),denied)
  assert.ok((await read(a,messageCase)).decisions.some(d=>d.id===protectedOutcome&&d.protected))
  await as(a,guest)
  await assert.rejects(evidence(a,listingCase,lateReport),denied)
  await owner(a)
  console.log('PASS Phase 6 review late evidence, exact snapshot provenance, participant roles and related-case protection')
}
