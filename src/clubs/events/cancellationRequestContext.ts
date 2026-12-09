import {getCancellationRequests} from './eventCancellationRequestsApi'
import {getEventLifecycle} from './eventLifecycleApi'
import {getReviewDisplay} from './eventReviewDisplayApi'
import {authorizationLost} from './eventErrors'
import type {EventId,LifecycleState} from './eventTypes'

export type CancellationContext={revisionId?:string|null;version:number|null;status:LifecycleState|null;startsAt:string|null;endsAt:string|null;approvedAt:string|null}
// An approval for the exact effective revision establishes chronology, never resolution.
export async function getCancellationNoticeData(event:EventId,club:string|null,signal:AbortSignal){
 const rows=await getCancellationRequests(event,club,false,undefined,signal)
 if(!rows.length)return {rows,context:null as CancellationContext|null,contextUnavailable:false}
 try{
  const lifecycle=await getEventLifecycle(event,signal)
  if(lifecycle.event_id!==event)throw {code:'EVENT_CONTRACT'}
  const revision=lifecycle.arrangements
  const display=revision?await getReviewDisplay([revision.id],signal):null
  const exact=display?.find(row=>row.revision.id===revision?.id)
  if(exact && exact.revision.plan_id!==revision?.plan_id)throw {code:'EVENT_CONTRACT'}
  return {rows,context:{revisionId:revision?.id??null,version:lifecycle.version,status:lifecycle.status,startsAt:revision?.starts_at??null,endsAt:revision?.ends_at??null,approvedAt:exact?.review?.decision==='approved'?exact.review.reviewed_at:null} satisfies CancellationContext,contextUnavailable:false}
 }catch(error){
  if(authorizationLost(error))throw error
  // An unavailable context must never erase or resolve a successfully authorized notice.
  return {rows,context:null as CancellationContext|null,contextUnavailable:true}
 }
}
