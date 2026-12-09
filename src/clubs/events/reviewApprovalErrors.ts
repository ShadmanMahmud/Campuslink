import {eventError,eventErrorCode} from './eventErrors'

// Do not echo arbitrary backend messages, SQL details, or submitted references.
export function reviewApprovalError(cause:unknown){
 const code=eventErrorCode(cause)
 const reference=code?` (reference ${code})`:''
 switch(code){
  case 'REVIEW_STALE':return 'This submission was reviewed, replaced, or changed. Reload the latest revision before deciding.'
  case 'PT409':return 'The submission, venue booking, or availability changed. Reload and check the latest revision and CampusLink conflicts before retrying. (reference PT409)'
  case 'PT422':return 'Approval is blocked by the current schedule, venue capacity, club state, or occupancy rules. Reload and review the Event Overview. (reference PT422)'
  case '22023':return 'The server rejected a decision requirement. Check the review reason, registered venue and genuine external verification reference. (reference 22023)'
  case 'ADMIN_RECORD_UNAVAILABLE':return eventError(cause)
  case 'NETWORK':return 'The network response was uncertain. Reload the review to confirm its current state before submitting again. (reference NETWORK)'
  default:return eventError(cause)+reference
 }
}
