import {array,invalid,nullable,object,text,timestamp} from './contracts'
import {eventRpc} from './eventRpc'
import {decisionSchema,revisionId,revisionSchema,venueId} from './eventTypes'
import {venueBuffersUnavailable} from './venueBuffersApi'


// This display-only contract deliberately excludes university verification data.
const displayReviewSchema=object({revision_id:revisionId,decision:decisionSchema,
 reviewer_name_snapshot:nullable(text),reason:nullable(text),reviewed_at:timestamp,
 alternative_venue_id:nullable(venueId),alternative_starts_at:nullable(timestamp),alternative_ends_at:nullable(timestamp)})
const schema=object({revision:revisionSchema,club_name:text,original_venue_name:nullable(text),alternative_venue_name:nullable(text),review:nullable(displayReviewSchema),reviewer_name:text})
export type ReviewDisplay=ReturnType<typeof schema>
export type DisplayReview=NonNullable<ReviewDisplay['review']>
export async function getReviewDisplay(ids:string[],signal?:AbortSignal){
 if(!ids.length)return []
 try{return await eventRpc('get_club_event_review_display',{p_revision_ids:[...new Set(ids.map(revisionId))]},value=>{
  const rows=array(schema)(value);if(rows.some(row=>!ids.includes(row.revision.id)||row.review&&row.review.revision_id!==row.revision.id))invalid();return rows
 },signal)}catch(error){if(venueBuffersUnavailable(error))return null;throw error}
}
export const reviewDecision=(value:string)=>value==='changes_requested'?'Changes Requested':value==='approved'?'Approved':value==='rejected'?'Rejected':'Historical Submission'
