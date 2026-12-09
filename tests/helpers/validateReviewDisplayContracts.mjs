import assert from 'node:assert/strict'
import {frontendLoader} from './frontendLoader.mjs'

// Runs against actual local SQL JSON, including a null review and null snapshot.
export async function validateReviewDisplayContracts(rows){
 globalThis.__reviewDisplaySqlClient={rpc(name,args){
  assert.equal(name,'get_club_event_review_display')
  return{abortSignal(){return this},then(a,b){return Promise.resolve({data:rows.filter(r=>args.p_revision_ids.includes(r.revision.id)),error:null}).then(a,b)}}
 }}
 try{
  const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__reviewDisplaySqlClient'})
  const api=await import(await compile('src/clubs/events/eventReviewDisplayApi.ts'))
  const parsed=await api.getReviewDisplay(rows.map(r=>r.revision.id))
  assert.equal(parsed.length,rows.length)
  assert.ok(parsed.some(r=>r.review===null))
  assert.ok(parsed.some(r=>r.review&&r.review.reviewer_name_snapshot===null&&r.reviewer_name==='University Administrator'))
  assert.ok(parsed.some(r=>r.review?.reason==='Please revise'&&r.reviewer_name==='Admin'))
  for(const row of parsed){if(row.review){
   assert.ok(!Object.hasOwn(row.review,'availability_reference'))
   assert.ok(!Object.hasOwn(row.review,'availability_checked_at'))
  }}
 }finally{delete globalThis.__reviewDisplaySqlClient}
}
