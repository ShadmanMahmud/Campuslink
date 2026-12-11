import './event-reviews.css'
import type {EventRevision} from './eventTypes'
import type {DisplayReview} from './eventReviewDisplayApi'
import {malaysiaDate,malaysiaRangeEnd} from './studentEventPresentation'
import {reviewDecision} from './eventReviewDisplayApi'
export function ReviewComparison({revision,review,originalVenue,suggestedVenue,reviewer,compact=false,showOriginal=true}:{revision:EventRevision;review:DisplayReview|null;originalVenue?:string|null;suggestedVenue?:string|null;reviewer?:string;compact?:boolean;showOriginal?:boolean}){
 const venueChanged = !!review?.alternative_venue_id && (!compact || review.alternative_venue_id !== revision.venue_id || (!!suggestedVenue && suggestedVenue !== originalVenue))
 const timeChanged = !!review?.alternative_starts_at && (!compact || Date.parse(review.alternative_starts_at) !== Date.parse(revision.starts_at) || Date.parse(review.alternative_ends_at ?? '') !== Date.parse(revision.ends_at))
 return <div className={compact?'event-review-feedback compact':'event-review-feedback'}>
  {review?<><div className="event-review-decision"><strong>{reviewDecision(review.decision)}</strong><span>{reviewer||review.reviewer_name_snapshot?.trim()||'University Administrator'} · {malaysiaDate(review.reviewed_at)}</span></div>{review.reason?<p className="event-review-reason">{review.reason}</p>:<p>No review reason recorded.</p>}</>:<p>No university decision recorded.</p>}
  <div className="event-schedule-comparison">{showOriginal&&<section><h4>Original schedule</h4><p>{originalVenue||revision.external_location||revision.requested_venue||'Venue name unavailable'}</p><p>{malaysiaDate(revision.starts_at)} – {malaysiaRangeEnd(revision.starts_at,revision.ends_at)}</p></section>}
  {review&&(venueChanged||timeChanged)&&<section><h4>Suggested schedule</h4>{venueChanged&&<p>{suggestedVenue||'Suggested venue name unavailable'}</p>}{timeChanged&&review.alternative_starts_at&&<p>{malaysiaDate(review.alternative_starts_at)} – {review.alternative_ends_at?malaysiaRangeEnd(review.alternative_starts_at,review.alternative_ends_at):'End not recorded'}</p>}<small>Suggested arrangements are not approved or reserved.</small></section>}</div>
 </div>
}
