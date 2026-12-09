import './event-reviews.css'
import type {EventRevision} from './eventTypes'
import type {DisplayReview} from './eventReviewDisplayApi'
import {malaysiaDate} from './studentEventPresentation'
import {reviewDecision} from './eventReviewDisplayApi'
export function ReviewComparison({revision,review,originalVenue,suggestedVenue,reviewer,compact=false,showOriginal=true}:{revision:EventRevision;review:DisplayReview|null;originalVenue?:string|null;suggestedVenue?:string|null;reviewer?:string;compact?:boolean;showOriginal?:boolean}){
 return <div className={compact?'event-review-feedback compact':'event-review-feedback'}>
  {review?<><div className="event-review-decision"><strong>{reviewDecision(review.decision)}</strong><span>{reviewer||review.reviewer_name_snapshot?.trim()||'University Administrator'} · {malaysiaDate(review.reviewed_at)}</span></div>{review.reason?<p className="event-review-reason">{review.reason}</p>:<p>No review reason recorded.</p>}</>:<p>No university decision recorded.</p>}
  <div className="event-schedule-comparison">{showOriginal&&<section><h4>Original Event Schedule</h4><p>{originalVenue||revision.external_location||revision.requested_venue||'Venue name unavailable'}</p><p>{malaysiaDate(revision.starts_at)} – {malaysiaDate(revision.ends_at)}</p></section>}
  {review&&(review.alternative_venue_id||review.alternative_starts_at)&&<section><h4>University Administrator’s Suggested Schedule</h4><p>{review.alternative_venue_id?suggestedVenue||'Suggested venue name unavailable':'Venue unchanged'}</p>{review.alternative_starts_at&&<p>{malaysiaDate(review.alternative_starts_at)} – {review.alternative_ends_at?malaysiaDate(review.alternative_ends_at):'End not recorded'}</p>}<small>Suggestion only · not approved or reserved</small></section>}</div>
 </div>
}
