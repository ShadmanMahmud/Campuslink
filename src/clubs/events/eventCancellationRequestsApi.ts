import { array, boolean, optional, nullable, integer, id, invalid, object, oneOf, text, timestamp, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { eventId, type EventId } from './eventTypes'

export const cancellationRequestSchema = object({
  request_id: id('cancellation-request'), event_id: eventId, club_id: id('club'), event_title: text,
  administrator_name: text, reason: text, requested_at: timestamp,
  status: oneOf('pending', 'event_cancelled', 'event_completed', 'withdrawn', 'resolved_by_reschedule', 'fulfilled_by_cancellation', 'closed_after_completion'),
  can_withdraw: optional(boolean), current_event_version: optional(version),
  resolution_at: optional(nullable(timestamp)), resolution_reason: optional(nullable(text)), resolution_actor: optional(nullable(text)),
  resolution_revision_id: optional(nullable(id('event-revision'))), resolution_revision_number: optional(nullable(integer)),
})
export type CancellationRequest = ReturnType<typeof cancellationRequestSchema>
export const getCancellationRequests = (event: EventId | null, club: string | null = null, pendingOnly = false, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_cancellation_requests', {
  p_event_id: event, p_club_id: club === null ? null : id('club')(club), p_pending_only: pendingOnly, ...pageArgs(page),
}, value => {
  const rows = array(cancellationRequestSchema)(value)
  if (rows.some(row => (event !== null && row.event_id !== event) || (club !== null && row.club_id !== club) || (pendingOnly && row.status !== 'pending'))
    || new Set(rows.map(row => row.request_id)).size !== rows.length) invalid()
  return rows
}, signal)
export const requestEventCancellation = (event: EventId, expectedVersion: number, reason: string) => eventRpc('request_club_event_cancellation', {
  p_event_id: event, p_expected_version: version(expectedVersion), p_reason: reason.trim(),
}, id('cancellation-request'))

export const withdrawCancellationRequest = (request: string, expectedVersion: number, reason: string) => eventRpc('withdraw_club_event_cancellation_request', {
  p_request_id: id('cancellation-request')(request), p_expected_event_version: version(expectedVersion), p_reason: reason.trim(),
}, object({ request_id: id('cancellation-request'), event_id: eventId, status: oneOf('withdrawn') }))
