import { photoSaveFailure } from './eventPhotoErrors'
import { array, integer, object, version } from './contracts'
import { arrangementArgs } from './eventArrangementsApi'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { cancellationSchema, lifecycleResultSchema, lifecycleSchema, notificationSchema, pendingRevisionSchema, revisionHistorySchema, revisionResultSchema, statusNoticeSchema, type ApprovalRequestId, type ArrangementsInput, type EventId, type ReviewDecision } from './eventTypes'

export const getEventLifecycle = (event: EventId, signal?: AbortSignal) => eventRpc('get_club_event_lifecycle', { p_event_id: event }, lifecycleSchema, signal)
export const getRevisionHistory = (event: EventId | null, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_revision_requests', { p_event_id: event, ...pageArgs(page) }, array(revisionHistorySchema), signal)
export const getPendingRevisions = (club: string | null = null, page?: Page, signal?: AbortSignal) => eventRpc('get_pending_club_event_revisions', { p_club_id: club, ...pageArgs(page) }, array(pendingRevisionSchema), signal)
export const getEventStatusHistory = (event: EventId, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_status_history', { p_event_id: event, ...pageArgs(page) }, array(statusNoticeSchema), signal)
export const getEventNotifications = (page?: Page, signal?: AbortSignal) => eventRpc('get_my_club_event_notifications', pageArgs(page), array(notificationSchema), signal)

type EventNotification = Awaited<ReturnType<typeof getEventNotifications>>[number]

function compareNotification(a: EventNotification, b: EventNotification) {
  const fraction = (value: string) => value.match(/\.(\d+)/)?.[1].padEnd(6, '0') ?? '000000'
  return Date.parse(b.effective_at) - Date.parse(a.effective_at) ||
    fraction(b.effective_at).localeCompare(fraction(a.effective_at)) ||
    b.notification_id.localeCompare(a.notification_id)
}

export async function getLatestEventNotifications(signal: AbortSignal) {
  const limit = 50
  // The recipient RPC orders deliveries, not effective times. Group only after
  // reading the history, and detect shifted offset boundaries before using it.
  for (let attempt = 0; attempt < 2; attempt++) {
    const latest = new Map<string, EventNotification>()
    let anchor: string | undefined
    for (let offset = 0; offset <= 1_000_000; offset += limit - 1) {
      const rows = await getEventNotifications({ limit, offset }, signal)
      if (anchor && rows[0]?.notification_id !== anchor) break
      for (const row of rows) {
        const previous = latest.get(row.event_id)
        if (!previous || compareNotification(row, previous) < 0) latest.set(row.event_id, row)
      }
      if (rows.length < limit) return [...latest.values()].sort(compareNotification)
      anchor = rows.at(-1)?.notification_id
    }
  }
  throw Error('The Event update history could not be read consistently. Refresh to try again.')
}
export const getCancellationSnapshot = (event: EventId, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_cancellation_snapshot', { p_event_id: event, ...pageArgs(page) }, array(cancellationSchema), signal)
const reviseWithMedia = async (args: Record<string, unknown>) => {
 try { return await eventRpc('revise_published_club_event_media', args, revisionResultSchema) } catch (cause) { throw photoSaveFailure(cause) }
}
export const reviseEvent = (event: EventId, expectedVersion: number, input: ArrangementsInput, reason: string) => {
 const args = { p_event_id: event, p_expected_version: version(expectedVersion), ...arrangementArgs(input), p_reason: reason }
 if (input.imageIds) return reviseWithMedia({ ...args, p_image_ids: input.imageIds })
 return eventRpc('revise_published_club_event', args, revisionResultSchema)
}
export const reviewEventRevision = (request: ApprovalRequestId, expectedVersion: number, input: { decision: ReviewDecision; reason: string; availabilityReference?: string | null; availabilityConfirmed?: boolean; authorizeFrozenReschedule?: boolean }) => eventRpc('review_club_event_revision', {
  p_request_id: request, p_expected_version: version(expectedVersion), p_decision: input.decision, p_reason: input.reason, p_availability_reference: input.availabilityReference ?? null, p_availability_confirmed: input.availabilityConfirmed ?? false, p_authorize_frozen_reschedule: input.authorizeFrozenReschedule ?? false,
}, revisionResultSchema)
export const freezeEvent = (event: EventId, expectedVersion: number, reason: string, notice: string) => eventRpc('freeze_club_event', { p_event_id: event, p_expected_version: version(expectedVersion), p_reason: reason, p_student_notice: notice }, lifecycleResultSchema)
export const unfreezeEvent = (event: EventId, expectedVersion: number, reason: string, notice: string) => eventRpc('unfreeze_club_event', { p_event_id: event, p_expected_version: version(expectedVersion), p_reason: reason, p_student_notice: notice }, lifecycleResultSchema)
export const cancelPublishedEvent = (event: EventId, expectedVersion: number, reason: string, notice: string) => eventRpc('cancel_published_club_event', { p_event_id: event, p_expected_version: version(expectedVersion), p_reason: reason, p_student_notice: notice }, lifecycleResultSchema)
// Explicit maintenance API only. Route shells never invoke it or schedule work.
export const reconcileEventLifecycles = (limit = 20) => eventRpc('reconcile_club_event_lifecycles', { p_limit: limit }, object({ processed: integer }))

export const reclaimEventVenue = (event: EventId, expectedVersion: number, reason: string) => eventRpc('reclaim_club_event_venue', {
  p_event_id: event, p_expected_version: version(expectedVersion), p_reason: reason.trim(),
}, lifecycleResultSchema)
export const adminCancelPublishedEvent = (event: EventId, expectedVersion: number, reason: string) => eventRpc('admin_cancel_published_club_event', {
  p_event_id: event, p_expected_version: version(expectedVersion), p_reason: reason.trim(),
}, lifecycleResultSchema)
