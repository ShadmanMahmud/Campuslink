import type {CancellationRequest} from './eventCancellationRequestsApi'
import type {CancellationContext} from './cancellationRequestContext'
import {malaysiaDate,statusLabels} from './studentEventPresentation'
export default function CancellationRequestTiming({request,context,showCurrent=false}:{request:Pick<CancellationRequest,'requested_at'|'status'>;context:CancellationContext|null;showCurrent?:boolean}){
 if(!context)return null
 const predatesApproval=request.status==='pending' && context.approvedAt && new Date(context.approvedAt).getTime()>new Date(request.requested_at).getTime()
 return <div className="event-request-context">
  {predatesApproval && <p>This request was submitted before approval of the currently effective Event arrangements. It remains pending. This is the original request, not a new request for these arrangements.</p>}
  <p className="event-request-meta">{context.version!==null && `Current Event version ${context.version}`}{context.approvedAt && ` · Arrangements approved ${malaysiaDate(context.approvedAt)}`}</p>
  {showCurrent && <>{context.status && <p>Current Event status: {statusLabels[context.status]}</p>}{context.startsAt && context.endsAt && <p>Effective schedule: {malaysiaDate(context.startsAt)} – {malaysiaDate(context.endsAt)}</p>}</>}
 </div>
}
