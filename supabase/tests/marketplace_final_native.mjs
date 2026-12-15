import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

export async function verifyMarketplaceFinal({a,b,observer,as,owner,signIn,race,leader,guest,other,otherSession,superUser,backup}) {
  const seller=async(db)=>(await db.query('select public.marketplace_admin_seller_state($1) s',[leader])).rows[0].s
  const restriction=async(db,enabled,expected)=>(await db.query(
    "select public.marketplace_selling_decision($1,$2,null,'Synthetic concurrency review',$3) id",
    [leader,enabled,expected])).rows[0].id
  const read=async(db,id)=>(await db.query('select * from public.marketplace_listings where id=$1',[id])).rows[0]
  const version=async(db,id)=>(await read(db,id)).listing_revision
  const moderation=(db,id,revision,value)=>db.query(
    "select public.moderate_marketplace_listing($1,$2,$3,'Synthetic review')",[id,revision,value])
  const moderationState=async(db,id)=>(await db.query('select public.marketplace_admin_listing_state($1) s',[id])).rows[0].s
  const edit=(db,id,revision,patch)=>db.query('select public.edit_marketplace_listing($1,$2,$3)',[id,revision,patch])
  const action=(db,id,revision,name,hold=null)=>db.query(
    'select public.marketplace_listing_action($1,$2,$3,$4,$5)',[id,name,revision,name==='Sold',hold])
  const availability=async(db,id)=>(await db.query(
    'select * from public.marketplace_listing_availability(array[$1]::uuid[])',[id])).rows[0]
  const visible=async(db,id)=>(await db.query('select id from public.browse_marketplace_listings() where id=$1',[id])).rowCount
  const snapshot=async(db,id)=>(await db.query('select details from public.marketplace_listing_history($1)',[id])).rows.map(row=>row.details)
  const create=async(place=null)=>(await a.query(`
    insert into public.marketplace_listings(seller_id,title,description,price,category,item_condition,meetup_location_id,
      meetup_other,meetup_acknowledged,meetup_custom_declared)
    values($1,'Synthetic concurrency listing','Synthetic description',10,'Other','Good',$2,
      case when $2::uuid is null then 'Synthetic campus entrance' end,true,$2 is null) returning id,listing_revision`,
  [leader,place])).rows[0]
  const repaired={meetup_location_id:null,meetup_other:'Synthetic replacement campus entrance',
    meetup_acknowledged:true,meetup_custom_declared:true}
  const successes=outcome=>assert.equal(outcome.error,undefined)

  // Start the restriction's locking path, then make the listing writer wait on
  // that same advisory lock before the restriction inserts its FK references.
  // With FOR UPDATE this exact interleaving creates the circular dependency.
  await as(a,leader)
  const inversion=await create()
  await signIn(a,superUser,backup)
  const original=(await seller(a)).decision
  await as(b,leader)
  await a.query('begin')
  let contender
  try {
    await a.query("select pg_advisory_xact_lock(hashtextextended($1::text,519218))",[leader])
    await a.query("set local lock_timeout='3s'")
    contender=edit(b,inversion.id,inversion.listing_revision,{title:'Synthetic blocked edit'})
      .then(()=>null,error=>error.code)
    let blocked=false
    for(let i=0;i<100&&!blocked;i++) {
      blocked=(await observer.query(`select exists(select from pg_locks where pid=$1
        and locktype='advisory' and not granted) blocked`,[b.processID])).rows[0].blocked
      if(!blocked) await sleep(20)
    }
    assert.equal(blocked,true)
    const decision=await restriction(a,true,original)
    await a.query('commit')
    assert.equal(await contender,'PT422')
    await restriction(a,false,decision)
  } catch(error) {
    await a.query('rollback')
    if(contender) await contender
    throw error
  }
  console.log('PASS inventory hold FK stays compatible with a listing writer waiting for the seller lock')

  for (const name of ['edit','moderation','archive','restore','Sold']) for (const restrictionFirst of [true,false]) {
    await as(a,leader)
    const fresh=await create()
    if(name==='restore') await action(a,fresh.id,fresh.listing_revision,'archive')
    const revision=await version(a,fresh.id)
    const held=(await availability(a,fresh.id)).hold_revision
    const mutation=(db)=>name==='edit'?edit(db,fresh.id,revision,{title:'Synthetic edit before restriction'})
      :name==='moderation'?moderation(db,fresh.id,revision,'blocked')
      :action(db,fresh.id,revision,name,held)
    const authenticateMutation=db=>name==='moderation'?signIn(db,other,otherSession):as(db,leader)
    let decision
    if(restrictionFirst) {
      await signIn(a,superUser,backup)
      await authenticateMutation(b)
      const expected={edit:'PT422',restore:'PT409',Sold:'PT422'}[name]
      await race('Marketplace restriction before '+name,async()=>{decision=await restriction(a,true,held)},()=>mutation(b),
        expected ? outcome=>assert.equal(outcome.error?.code,expected) : successes)
    } else {
      await authenticateMutation(a)
      await signIn(b,superUser,backup)
      await race('Marketplace '+name+' before restriction',()=>mutation(a),()=>restriction(b,true,held),
        outcome=>{successes(outcome);decision=outcome.value})
    }
    await as(a,guest)
    assert.equal(await visible(a,fresh.id),0)
    await signIn(a,superUser,backup)
    const links=(await a.query('select id from public.marketplace_listing_decisions($1) where id=$2',[fresh.id,decision])).rowCount
    assert.equal(links,name==='Sold'&&!restrictionFirst?0:1)
    await restriction(a,false,decision)
  }

  // Create historical fixture rows through the trusted local bootstrap role.
  // The normal evidence trigger still writes their original snapshots.
  await owner(a)
  let legacy,oldPolicy
  await a.query('alter table public.marketplace_listings disable trigger validate_marketplace_meetup')
  try {
    for(const v1 of [false,true]) {
      const row=(await a.query(`
        insert into public.marketplace_listings(seller_id,title,price,meetup_other,meetup_location_name,
          meetup_acknowledged,meetup_policy_version,meetup_acknowledged_at)
        values($1,'Synthetic historical listing',10,case when $2 then 'Original campus entrance' end,
          case when $2 then 'Original campus entrance' end,$2,case when $2 then 1 end,
          case when $2 then now()-interval '1 day' end) returning id,listing_revision`,[leader,v1])).rows[0]
      if(v1) oldPolicy=row
      else legacy=row
    }
  } finally {
    await a.query('alter table public.marketplace_listings enable trigger validate_marketplace_meetup')
  }

  const location=randomUUID()
  const catalog=(version,enabled)=>a.query(
    "select public.save_marketplace_meetup_location($1,$2,'Synthetic original venue',$3,'Synthetic decision')",[location,version,enabled])
  await signIn(a,superUser,backup)
  await catalog(0,true)
  await as(a,leader)
  const disabled=await create(location)
  await signIn(a,superUser,backup)
  await catalog(1,false)

  for(const [fixture,oldVersion] of [[legacy,null],[oldPolicy,1],[disabled,2]]) {
    const id=fixture.id
    await signIn(a,superUser,backup)
    await moderation(a,id,fixture.listing_revision,'blocked')
    const blocked=await moderationState(a,id)
    assert.equal(blocked.protected,true)
    assert.equal(blocked.meetup_ready,false)
    await assert.rejects(moderation(a,id,blocked.revision,'clear'),{code:'PT422'})
    const sellerHold=oldVersion===2 ? await restriction(a,true,(await seller(a)).decision) : null
    await as(a,leader)
    assert.equal((await availability(a,id)).can_fix_moderated_meetup,true)
    await assert.rejects(edit(a,id,blocked.revision,{...repaired,price:99}),{code:'PT422'})
    if(oldVersion!==2) {
      const {meetup_acknowledged:ack,...withoutAck}=repaired
      assert.equal(ack,true)
      await assert.rejects(edit(a,id,blocked.revision,withoutAck),{code:'PT422'})
    }
    await edit(a,id,blocked.revision,repaired)
    assert.equal((await availability(a,id)).can_fix_moderated_meetup,false)
    const updated=await read(a,id)
    assert.equal(updated.moderation_state,'blocked')
    assert.equal(updated.meetup_policy_version,2)
    assert.equal(updated.meetup_location_name,repaired.meetup_other)
    await assert.rejects(edit(a,id,updated.listing_revision,{meetup_instructions:'Synthetic unnecessary edit'}),{code:'PT422'})
    await assert.rejects(action(a,id,updated.listing_revision,'restore',(await availability(a,id)).hold_revision),{code:'42501'})
    const history=await snapshot(a,id)
    assert.equal(history.at(-1).policy_version,oldVersion)
    assert.equal(history.at(-1).meetup_location_name,oldVersion===null?null:
      oldVersion===1?'Original campus entrance':'Synthetic original venue')
    if(oldVersion===2) assert.equal(history.at(-1).meetup_location_version,1)
    await as(a,guest)
    assert.equal(await visible(a,id),0)
    await signIn(a,other,otherSession)
    await assert.rejects(moderation(a,id,updated.listing_revision,'clear'),{code:'42501'})
    await signIn(a,superUser,backup)
    assert.equal((await moderationState(a,id)).meetup_ready,true)
    await assert.rejects(moderation(a,id,blocked.revision,'clear'),{code:'PT409'})
    let lift
    if(sellerHold) {
      await assert.rejects(moderation(a,id,updated.listing_revision,'clear'),{code:'PT422'})
      lift=await restriction(a,false,sellerHold)
    }
    await moderation(a,id,updated.listing_revision,'clear')
    await as(a,guest)
    if(lift) {
      assert.equal(await visible(a,id),0)
      await as(a,leader)
      await action(a,id,await version(a,id),'restore',lift)
      await as(a,guest)
    }
    assert.equal(await visible(a,id),1)
  }
  await owner(a)
  console.log('PASS moderated legacy, outdated acknowledgement and deactivated meetup remediation preserve evidence and protection')
}
