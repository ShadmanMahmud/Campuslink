import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function verifyMarketplaceReview({a,b,as,owner,signIn,race,send,denied,conflict,leader,guest,officer,other,otherSession,superUser,backup,item,saleThread}) {
  const current=async (db,id)=>(await db.query('select listing_revision from public.marketplace_listings where id=$1',[id])).rows[0].listing_revision
  const holdRevision=async (db,id)=>(await db.query('select hold_revision from public.marketplace_listing_availability(array[$1]::uuid[])',[id])).rows[0].hold_revision
  const action=async (db,id,revision,value,hold)=>db.query('select public.marketplace_listing_action($1,$2,$3,$4,$5)',
    [id,value,revision,value==='Sold',value==='restore' && hold===undefined?await holdRevision(db,id):hold??null])
  const edit=(db,id,revision,patch)=>db.query('select public.edit_marketplace_listing($1,$2,$3)',[id,revision,patch])
  const moderate=(db,id,revision,value)=>db.query("select public.moderate_marketplace_listing($1,$2,$3,'Synthetic moderation')",[id,revision,value])
  const catalog=(db,id,version,enabled)=>db.query(
    "select public.save_marketplace_meetup_location($1,$2,'Synthetic reviewed entrance',$3,'Synthetic catalog decision')",[id,version,enabled])
  const create=async (location=null,paths=[],declared=true)=>(await a.query(`
    insert into public.marketplace_listings(seller_id,title,description,price,category,item_condition,
      image_paths,meetup_location_id,meetup_other,meetup_acknowledged,meetup_custom_declared)
    values($1,'Synthetic listing','Synthetic product description',10,'Other','Good',$3,$2,
      case when $2::uuid is null then 'Synthetic public entrance' end,true,$4) returning id,listing_revision
  `,[leader,location,paths,declared])).rows[0]
  const photos=[leader+'/'+randomUUID()+'.jpg',leader+'/'+randomUUID()+'.jpg']
  for (const path of photos) {
    await a.query("insert into storage.objects(bucket_id,name,owner_id) values('marketplace-images',$1,$2)",[path,leader])
  }
  const storageRead=async (path,operation='object.get_authenticated')=>{
    await a.query("select set_config('storage.operation',$1,false)",[operation])
    return (await a.query("select name from storage.objects where bucket_id='marketplace-images' and name=$1",[path])).rowCount
  }
  assert.deepEqual((await a.query(`select has_any_column_privilege('authenticated','public.marketplace_listings','update') as direct,
    has_function_privilege('anon','public.edit_marketplace_listing(uuid,uuid,jsonb)','execute') as anonymous,
    to_regprocedure('public.marketplace_listing_action(uuid,text,text,boolean)') as obsolete`)).rows[0],
    {direct:false,anonymous:false,obsolete:null})

  await as(a,guest)
  const legacy=(await a.query("select public.campuslink_message_history('student',null,$1) history",[saleThread])).rows[0].history
  assert.equal(legacy.thread.cover_path,null)
  assert.equal(legacy.meetup,null)
  assert.equal((await a.query('select public.marketplace_participant_listing($1) entry',[item])).rows[0].entry,null)
  await assert.rejects(a.query('select public.marketplace_admin_seller_state($1)',[leader]),{code:'42501'})

  await as(a,leader)
  await assert.rejects(create(null,[],false),{code:'22023'})
  const first=await create(null,[photos[0]])
  const id=first.id
  await assert.rejects(a.query("update public.marketplace_listings set title='Synthetic bypass' where id=$1",[id]),{code:'42501'})
  await as(a,guest)
  await assert.rejects(edit(a,id,first.listing_revision,{title:'Unauthorized synthetic edit'}),{code:'42501'})
  const thread=(await a.query("select public.open_campuslink_message('marketplace',$1) id",[id])).rows[0].id
  await as(a,leader)
  await as(b,leader)
  await race('Marketplace concurrent edits share an authoritative revision',
    ()=>edit(a,id,first.listing_revision,{title:'Synthetic updated title',image_paths:[photos[1]]}),
    ()=>edit(b,id,first.listing_revision,{title:'Synthetic stale title'}),conflict)
  await as(a,leader)
  await action(a,id,await current(a,id),'Reserved')
  await action(a,id,await current(a,id),'Available')
  await assert.rejects(action(a,id,first.listing_revision,'archive'),{code:'PT409'})
  const beforeArchive=await current(a,id)
  await as(b,leader)
  await race('Marketplace archive wins stale restoration',()=>action(a,id,beforeArchive,'archive'),
    ()=>action(b,id,beforeArchive,'restore'),conflict)
  await as(a,guest)
  assert.equal((await a.query('select id from public.marketplace_listings where id=$1',[id])).rowCount,0)
  const saved=(await a.query('select public.marketplace_participant_listing($1) entry',[id])).rows[0].entry
  assert.equal(saved.title,'Synthetic listing')
  assert.deepEqual(saved.image_paths,[photos[0]])
  assert.equal((await a.query('select * from public.marketplace_listing_history($1)',[id])).rowCount,1)
  assert.equal(await storageRead(photos[0]),1)
  assert.equal(await storageRead(photos[0],'object.get_authenticated_info'),1)
  assert.equal(await storageRead(photos[1]),0)
  assert.equal(await storageRead(photos[0],'object.list'),0)
  assert.equal(await storageRead(photos[0],'object.sign'),0)
  const history=(await a.query("select public.campuslink_message_history('student',null,$1) history",[thread])).rows[0].history
  assert.equal(history.thread.context,'Synthetic listing')
  assert.equal(history.thread.cover_path,photos[0])
  await as(a,officer)
  assert.equal(await storageRead(photos[0]),0)
  await as(a,leader)
  assert.equal(await storageRead(photos[1]),1)
  await assert.rejects(edit(a,id,await current(a,id),{price:25}),{code:'PT422'})
  await edit(a,id,await current(a,id),{meetup_instructions:'Synthetic updated meetup instructions'})
  const afterArchive=await current(a,id)
  await action(a,id,afterArchive,'restore')
  await assert.rejects(action(a,id,afterArchive,'archive'),{code:'PT409'})

  const sendFirst=await create()
  await as(a,guest)
  const sendFirstThread=(await a.query("select public.open_campuslink_message('marketplace',$1) id",[sendFirst.id])).rows[0].id
  await as(b,leader)
  await race('Marketplace send commits before Sold',
    ()=>send(a,'student',null,sendFirstThread,'Synthetic message committed before Sold'),
    ()=>action(b,sendFirst.id,sendFirst.listing_revision,'Sold'),outcome=>assert.equal(outcome.error,undefined))
  await as(a,leader)
  const soldRevision=await current(a,sendFirst.id)
  await assert.rejects(edit(a,sendFirst.id,soldRevision,{title:'Synthetic misrepresentation'}),{code:'PT422'})
  await assert.rejects(edit(a,sendFirst.id,soldRevision,{image_paths:[]}),{code:'PT422'})
  await as(a,guest)
  assert.equal((await a.query("select public.campuslink_message_history('student',null,$1) history",[sendFirstThread])).rows[0].history.messages.length,1)

  await as(a,leader)
  const saleRevision=await current(a,id)
  await as(b,guest)
  await race('Marketplace Sold commits before send',()=>action(a,id,saleRevision,'Sold'),
    ()=>send(b,'student',null,thread,'Synthetic message rejected after Sold'),denied)

  await as(a,leader)
  await as(b,leader)
  const doubleSale=await create()
  await race('Marketplace rejects a second concurrent Sold declaration',
    ()=>action(a,doubleSale.id,doubleSale.listing_revision,'Sold'),
    ()=>action(b,doubleSale.id,doubleSale.listing_revision,'Sold'),conflict)

  await as(a,leader)
  const moderationRoundTrip=await create()
  await signIn(a,other,otherSession)
  await moderate(a,moderationRoundTrip.id,moderationRoundTrip.listing_revision,'blocked')
  const blockedState=(await a.query('select public.marketplace_admin_listing_state($1) entry',[moderationRoundTrip.id])).rows[0].entry
  await moderate(a,moderationRoundTrip.id,blockedState.revision,'clear')
  await assert.rejects(moderate(a,moderationRoundTrip.id,moderationRoundTrip.listing_revision,'blocked'),{code:'PT409'})

  const place=randomUUID()
  await signIn(a,other,otherSession)
  await catalog(a,place,0,true)
  await as(a,leader)
  const venueListing=await create(place)
  await action(a,venueListing.id,venueListing.listing_revision,'archive')
  const restoring=await current(a,venueListing.id)
  await as(b,leader)
  await signIn(a,other,otherSession)
  await race('Marketplace catalog deactivation precedes restoration',()=>catalog(a,place,1,false),
    ()=>action(b,venueListing.id,restoring,'restore'),outcome=>assert.equal(outcome.error?.code,'PT422'))
  await signIn(a,superUser,backup)
  await catalog(a,place,2,true)
  await signIn(a,other,otherSession)
  await assert.rejects(catalog(a,place,3,false),{code:'42501'})
  await as(a,leader)
  await signIn(b,superUser,backup)
  await race('Marketplace restoration precedes catalog deactivation',()=>action(a,venueListing.id,restoring,'restore'),
    ()=>catalog(b,place,3,false),outcome=>assert.equal(outcome.error,undefined))
  await as(a,leader)
  const snapshot=(await a.query('select details from public.marketplace_listing_history($1)',[venueListing.id])).rows[0].details
  assert.equal(snapshot.meetup_location_name,'Synthetic reviewed entrance')
  assert.equal(snapshot.meetup_location_version,1)
  assert.equal(snapshot.policy_version,2)
  assert.ok(snapshot.acknowledged_at)
  const moderationRevision=await current(a,venueListing.id)
  await signIn(a,other,otherSession)
  await signIn(b,superUser,backup)
  await race('Marketplace moderation serializes with another moderator',
    ()=>moderate(a,venueListing.id,moderationRevision,'blocked'),
    ()=>moderate(b,venueListing.id,moderationRevision,'archived'),conflict)
  await as(a,leader)
  await assert.rejects(edit(a,venueListing.id,await current(a,venueListing.id),{meetup_other:'Synthetic attempted rewrite'}),{code:'PT422'})

  await signIn(a,superUser,backup)
  const seller=await a.query('select public.marketplace_admin_seller_state($1) entry',[officer])
  assert.deepEqual(seller.rows[0].entry.history,[])
  const restricted=(await a.query("select public.marketplace_selling_decision($1,true,null,'Synthetic student with no inventory') id",[officer])).rows[0].id
  const restrictedState=(await a.query('select public.marketplace_admin_seller_state($1) entry',[officer])).rows[0].entry
  assert.equal(restrictedState.protected,true)
  assert.equal(restrictedState.history[0].id,restricted)
  await as(a,officer)
  await assert.rejects(a.query(`insert into public.marketplace_listings(seller_id,title,price,
    meetup_other,meetup_acknowledged,meetup_custom_declared)
    values($1,'Synthetic restricted seller',10,'Synthetic entrance',true,true)`,[officer]),{code:'42501'})
  await signIn(a,other,otherSession)
  await assert.rejects(a.query("select public.marketplace_selling_decision($1,true,now()+interval '1 hour','Synthetic substitute',$2)",[officer,restricted]),{code:'42501'})
  await assert.rejects(a.query("select public.marketplace_selling_decision($1,false,null,'Synthetic lift',$2)",[officer,restricted]),{code:'42501'})
  const leaderRead=(await a.query('select public.marketplace_admin_seller_state($1) entry',[leader])).rows[0].entry
  await as(a,leader)
  const heldListing=await create()
  await action(a,heldListing.id,heldListing.listing_revision,'archive')
  const heldRowRevision=await current(a,heldListing.id)
  const oldHoldRevision=await holdRevision(a,heldListing.id)
  await signIn(a,superUser,backup)
  const hold=(await a.query("select public.marketplace_selling_decision($1,true,null,'Synthetic active inventory hold',$2) id",[leader,leaderRead.decision])).rows[0].id
  const timeline=(await a.query('select * from public.marketplace_listing_decisions($1)',[venueListing.id])).rows
  assert.equal(timeline.filter(row=>row.id===hold).length,1)
  assert.ok(timeline.some(row=>row.action==='availability_restored'))
  assert.ok(timeline.some(row=>row.action==='moderation_changed'))
  const lift=(await a.query("select public.marketplace_selling_decision($1,false,null,'Synthetic lift after remediation',$2) id",[leader,hold])).rows[0].id
  await as(a,leader)
  const linked=(await a.query('select * from public.marketplace_listing_decisions($1)',[heldListing.id])).rows
  assert.equal(linked.find(row=>row.id===lift).reverses_id,hold)
  assert.equal(linked.find(row=>row.id===hold).reason,null)
  await assert.rejects(action(a,heldListing.id,heldRowRevision,'restore',oldHoldRevision),{code:'PT409'})
  await action(a,heldListing.id,heldRowRevision,'restore',lift)
  await as(a,guest)
  assert.equal((await a.query('select * from public.marketplace_listing_decisions($1)',[venueListing.id])).rowCount,0)
  await owner(a)
  console.log('PASS Phase 5 review listing revisions, participant evidence, Storage RLS, catalog locking and seller inspection')
}
