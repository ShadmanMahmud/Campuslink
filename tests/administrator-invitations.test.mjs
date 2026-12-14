import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { handleAdministratorInvitation } from '../supabase/functions/administrator-invitations/handler.mjs'

const config={origin:'http://localhost:5392',apiUrl:'http://localhost:55445',publicKey:'fixture-public',serviceKey:'fixture-service'}
const record='11111111-1111-4111-8111-111111111111'
const account='22222222-2222-4222-8222-222222222222'
const request=(action='invite',origin=config.origin)=>new Request(config.origin+'/invite',{
  method:'POST',headers:{Origin:origin,Authorization:'Bearer fixture-user','Content-Type':'application/json'},
  body:JSON.stringify({action,id:record,email:'synthetic@example.invalid',name:'Fixture Administrator'}),
})

test('administrator invitation transport checks the caller before any privileged Auth operation',async()=>{
  let calls=0
  const fake=async (url,options)=>{
    calls++
    assert.equal(url.pathname,'/rest/v1/rpc/campuslink_prepare_admin_invitation')
    assert.equal(options.headers.Authorization,'Bearer fixture-user')
    return Response.json({code:'42501'},{status:403})
  }
  assert.equal((await handleAdministratorInvitation(request('invite','https://example.invalid'),config,fake)).status,403)
  assert.equal(calls,0)
  assert.equal((await handleAdministratorInvitation(request(),config,fake)).status,403)
  assert.equal(calls,1)
})

test('administrator invitation binds trusted metadata and delivers a hashed generation secret through Auth mail',async()=>{
  const steps=[]
  let digest, proof
  const response=await handleAdministratorInvitation(request(),config,async(url,options)=>{
    const path=url.pathname.split('/').at(-1)
    const body=JSON.parse(options.body)
    steps.push(path)
    if(path==='campuslink_prepare_admin_invitation'){
      assert.equal(options.headers.Authorization,'Bearer fixture-user')
      digest=body.p_digest
      return Response.json({id:record,user_id:null,email:'synthetic@example.invalid',generation:1})
    }
    if(path==='users'){
      assert.equal(options.headers.Authorization,'Bearer fixture-service')
      assert.deepEqual(body,{id:record,email:'synthetic@example.invalid',email_confirm:false,app_metadata:{campuslink_admin_invitation:record}})
      return Response.json({id:account})
    }
    if(path==='campuslink_admin_delivery_target'){
      assert.equal(options.headers.Authorization,'Bearer fixture-user')
      return Response.json({user_id:account,email:'synthetic@example.invalid',confirmed:false})
    }
    if(path==='invite'){
      const redirect=new URL(url.searchParams.get('redirect_to'))
      assert.equal(redirect.origin,config.origin)
      assert.equal(redirect.pathname,'/admin/accept')
      assert.equal(redirect.searchParams.get('invitation'),record)
      proof=redirect.searchParams.get('proof')
      assert.equal(createHash('sha256').update(proof).digest('hex'),digest)
      return Response.json({})
    }
    assert.equal(path,'campuslink_record_admin_delivery')
    assert.equal(options.headers.Authorization,'Bearer fixture-service')
    assert.deepEqual(body,{p_id:record,p_generation:1,p_delivered:true})
    return Response.json(null)
  })
  assert.deepEqual(steps,['campuslink_prepare_admin_invitation','users','campuslink_admin_delivery_target','invite','campuslink_record_admin_delivery'])
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{id:record})
})

test('confirmed invitees receive a rotated recovery link and provider failures are recorded without secrets',async()=>{
  const response=await handleAdministratorInvitation(request('resend'),config,async(url,options)=>{
    const path=url.pathname.split('/').at(-1)
    if(path==='campuslink_prepare_admin_invitation')return Response.json({id:record,user_id:account,generation:2})
    if(path==='campuslink_admin_delivery_target')return Response.json({user_id:account,email:'synthetic@example.invalid',confirmed:true})
    if(path==='recover')return Response.json({error:'fixture confidential provider response'},{status:503})
    assert.equal(path,'campuslink_record_admin_delivery')
    assert.deepEqual(JSON.parse(options.body),{p_id:record,p_generation:2,p_delivered:false})
    return Response.json(null)
  })
  assert.equal(response.status,502)
  assert.doesNotMatch(await response.text(),/confidential/)
})
