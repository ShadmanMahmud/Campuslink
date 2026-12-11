import { useConfirmation } from '../../ui/useConfirmation'
import { RefreshCw } from 'lucide-react'
import { IconButton } from '../../ui/CompactControls'
import CancellationRequestTiming from './CancellationRequestTiming'
import {getCancellationNoticeData} from './cancellationRequestContext'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { EventId } from './eventTypes'
import { withdrawCancellationRequest, requestEventCancellation, type CancellationRequest } from './eventCancellationRequestsApi'
import { useAdminEventRead, useAdminEventWrite } from './useAdminEvent'
import useEventRead from './useEventRead'
import { useStudentEventRefresh } from './useStudentEvents'
import { malaysiaDate } from './studentEventPresentation'

function RequestNotice({ request, effectiveRevision }: { request: CancellationRequest; effectiveRevision?: string | null }) {
  return <><p className="proposal-body">{request.reason}</p><p className="event-request-meta">{request.administrator_name} · {malaysiaDate(request.requested_at)}</p>
    {['event_cancelled','fulfilled_by_cancellation'].includes(request.status) && <p>Event cancelled. A replacement date or venue requires a new Event request.</p>}
    {['event_completed','closed_after_completion'].includes(request.status) && <p>Event completed. This request is historical.</p>}{request.status === 'withdrawn' && <p>Request withdrawn.</p>}
    {request.status === 'resolved_by_reschedule' && <p>Resolved after an effective schedule change{request.resolution_revision_number ? ` · Revision ${request.resolution_revision_number}` : ''}.</p>}
    {request.status === 'resolved_by_reschedule' && request.resolution_revision_id === effectiveRevision && <a href="#effective-event-arrangements">View effective arrangements</a>}
    {request.resolution_reason && <p>{request.resolution_reason}</p>}
    {request.resolution_at && <p className="event-request-meta">{request.resolution_actor || 'System'} · {malaysiaDate(request.resolution_at)}</p>}</>
}

type AdminActionsProps = { userId: string; event: EventId; version: number; title: string; status: string; lifecyclePath?: string; statusControls?: ReactNode }
export function AdminCancellationRequests(props: AdminActionsProps) {
  return <AdminRequests key={`${props.userId}:${props.event}`} {...props} />
}
function AdminRequests({ userId, event, version, title, status, lifecyclePath, statusControls }: AdminActionsProps) {
  const focus = useStudentEventRefresh(userId)
  const { hash } = useLocation()
  const section = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (hash === '#administrative-actions') {
      section.current?.focus()
      section.current?.scrollIntoView?.({ block: 'start' })
    }
  }, [hash])
  const confirmation = useConfirmation()
  const dismissConfirmation = confirmation.dismiss
  const [withdraw, setWithdraw] = useState<string | null>(null), [withdrawReason, setWithdrawReason] = useState('')
  const [open, setOpen] = useState(false), [reason, setReason] = useState(''), [validation, setValidation] = useState('')
  const load = useCallback((signal: AbortSignal) => getCancellationNoticeData(event,null,signal), [event])
  const read = useAdminEventRead(userId, load, focus.revision)
  const refresh = () => { focus.refresh(); window.dispatchEvent(new CustomEvent('campuslink:student-event-change', { detail: { userId } })) }
  const write = useAdminEventWrite(refresh)
  const pending = read?.data?.rows.some(row => row.status === 'pending')
  const canRequest = ['active', 'started', 'frozen'].includes(status) && !!read?.data && !pending && !write.revoked
  // Confirmed access loss must discard private form state too.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error || write.revoked) { setOpen(false); setReason(''); setValidation(''); setWithdraw(null); setWithdrawReason(''); dismissConfirmation() } }, [read?.error, write.revoked, dismissConfirmation])
  return <section ref={section} id="administrative-actions" tabIndex={-1} className="clubs-card admin-event-actions" aria-labelledby="administrative-actions-heading">
    <h3 id="administrative-actions-heading">Administrative Actions</h3>
    <div className="admin-event-actions-grid">
    {(lifecyclePath || statusControls) && <div className="admin-event-action"><h4>Event Status</h4><p>{({ active: 'Upcoming', started: 'Ongoing', frozen: 'Frozen', completed: 'Completed', cancelled: 'Cancelled' } as Record<string, string>)[status] ?? status}</p>
      {statusControls ?? (lifecyclePath && <Link to={lifecyclePath}>Manage Freeze/Unfreeze</Link>)}
      {['cancelled', 'completed'].includes(status) && <small>Status changes are unavailable for this Event.</small>}
    </div>}
    <div className="admin-event-action"><div className="clubs-card-heading"><h4>Cancellation Request</h4><IconButton label="Refresh requests" disabled={write.busy} onClick={() => { write.acknowledge(); focus.refresh() }}><RefreshCw size={16} aria-hidden="true" /></IconButton></div>
    {!read && <p role="status">Loading cancellation requests…</p>}
    {(write.error || read?.error) && <p role="alert">{write.error || read?.error}</p>}{write.notice && <p role="status">{write.notice}</p>}
    {read?.data?.rows.map(row => <article key={row.request_id}><strong>{row.status === 'pending' ? 'University cancellation request pending' : 'Cancellation request history'}</strong><RequestNotice request={row} effectiveRevision={read?.data?.context?.revisionId} /><CancellationRequestTiming request={row} context={read?.data?.context??null}/>
      {row.status === 'pending' && row.can_withdraw === true && row.current_event_version && <>
        {withdraw !== row.request_id ? <button disabled={write.busy || write.blocked} onClick={() => { setWithdraw(row.request_id); setWithdrawReason(''); setValidation('') }}>Withdraw Request</button> : <form className="auth-form" noValidate onSubmit={e => {
          e.preventDefault()
          if (!withdrawReason.trim() || withdrawReason.trim().length > 2000) { setValidation('Enter a withdrawal reason (1–2000 characters).'); return }
          setValidation('')
          void confirmation.confirm({ title: 'Withdraw this cancellation request?', description: 'The Event will remain published. The Club Leader will no longer be asked to cancel it because of this request. This action will be recorded.', confirmLabel: 'Confirm Withdrawal' }, async () => {
            await write.run(() => withdrawCancellationRequest(row.request_id, row.current_event_version!, withdrawReason), () => { setWithdraw(null); setWithdrawReason(''); write.setNotice('Request withdrawn. The Event and booking remain unchanged.'); refresh() })
          })
        }}><label>Reason for withdrawal (required)<textarea maxLength={2000} value={withdrawReason} aria-invalid={!!validation} onChange={e => { setWithdrawReason(e.target.value); setValidation('') }}/></label>
          {validation && <p role="alert">{validation}</p>}
          <div className="clubs-actions"><button type="button" disabled={write.busy} onClick={() => { setWithdraw(null); setWithdrawReason(''); setValidation('') }}>Cancel withdrawal</button><button disabled={write.busy || write.blocked}>Review Withdrawal</button></div>
        </form>}
      </>}
    </article>)}
    {read?.data?.rows.length === 0 && !open && <p>No cancellation request has been sent.</p>}
    {read?.data?.rows.length === 0 && !canRequest && <p className="event-request-meta">Cancellation requests are unavailable for this Event.</p>}
    {canRequest && !open && <button disabled={write.busy || write.blocked} onClick={() => { setOpen(true); setReason(''); setValidation(''); write.setNotice('') }}>Request Cancellation</button>}
    {open && canRequest && <form className="auth-form" noValidate onSubmit={e => {
      e.preventDefault()
      if (!reason.trim() || reason.trim().length > 2000) { setValidation('Enter a reason (1–2000 characters).'); return }
      setValidation('')
      void write.run(() => requestEventCancellation(event, version, reason), () => { setOpen(false); setReason(''); write.setNotice('Cancellation requested. The Event and booking remain unchanged.'); refresh() })
    }}><p><strong>{title}</strong></p><label>Cancellation reason (required)<textarea required maxLength={2000} value={reason} aria-invalid={!!validation} aria-describedby={validation ? 'cancellation-request-error' : undefined} onChange={e => { setReason(e.target.value); setValidation('') }} /></label>
      {validation && <p id="cancellation-request-error" role="alert">{validation}</p>}
      <p className="event-request-meta">This sends a private notice to the Club Leader. It does not cancel the Event.</p>
      <div className="clubs-actions"><button type="button" disabled={write.busy} onClick={() => { setOpen(false); setReason(''); setValidation('') }}>Cancel</button><button disabled={write.busy || write.blocked}>{write.busy ? 'Sending…' : 'Send Request'}</button></div>
    </form>}
    {read?.data?.contextUnavailable && <p className="event-request-meta">Current arrangement context is unavailable. The recorded request is unchanged.</p>}
    {pending && <p className="event-request-meta">Awaiting the Club Leader’s decision. The existing booking remains effective.</p>}
    </div></div>
    {confirmation.dialog}
  </section>
}

export function LeaderCancellationNotice({ userId, event, club, canCancel, filter }: { userId: string; event: EventId; club: string; canCancel: boolean; filter?: 'pending' | 'history' }) {
  const focus = useStudentEventRefresh(userId)
  const load = useCallback((signal: AbortSignal) => getCancellationNoticeData(event,club,signal), [event, club])
  const read = useEventRead(userId, load, focus.revision)
  if (!read) return <p role="status">Checking administrative notices…</p>
  if (read.error) return <p role="alert">{read.error}</p>
  const rows = read.data?.rows.filter(row => filter !== 'pending' || row.status === 'pending') ?? []
  if (!rows.length) return null
  return <aside className="clubs-card event-administrative-notice" aria-label="University cancellation request">
    <h3>{filter === 'history' ? 'Cancellation Request History' : rows[0].status === 'pending' ? 'University cancellation request pending' : 'Cancellation request history'}</h3>
    {rows.map(row => <div key={row.request_id}><RequestNotice request={row} effectiveRevision={read.data?.context?.revisionId} /><CancellationRequestTiming request={row} context={read.data?.context??null} showCurrent/></div>)}
    {rows.some(row => row.status === 'pending') && <><p>You can review this notice without cancelling. It remains pending until an authorized resolution takes effect.</p>
      {canCancel && <Link className="clubs-secondary" to={`/clubs/${club}/events/${event}/manage`}>Cancel Event</Link>}</>}
  </aside>
}
