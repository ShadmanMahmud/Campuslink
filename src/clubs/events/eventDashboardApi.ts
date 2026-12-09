import { reclamationSchema } from './eventTypes'
import { array, boolean, id, invalid, nullable, object, optional, oneOf, text, timestamp, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { planId, eventId, revisionId } from './eventTypes'

export const dashboardTabs = ['drafts', 'pending_approval', 'published', 'needs_attention', 'history'] as const
export const dashboardTab = oneOf(...dashboardTabs)
export type DashboardTab = typeof dashboardTabs[number]
const pendingSchema = object({ request_id: id('request'), revision_id: revisionId, requested_at: timestamp,
  title: text, starts_at: timestamp, ends_at: timestamp, campus_kind: oneOf('on_campus', 'off_campus'), location: nullable(text) })
const rowSchema = object({
  plan_id: planId, event_id: nullable(eventId), origin: oneOf('leader', 'officer'), proposer_name: text,
  category: dashboardTab, plan_status: oneOf('pending_concept', 'arrangements', 'published', 'cancelled', 'rejected'),
  effective_status: nullable(oneOf('active', 'started', 'frozen', 'cancelled', 'completed')),
  plan_version: version, event_version: nullable(version), title: text, starts_at: nullable(timestamp), ends_at: nullable(timestamp),
  campus_kind: oneOf('on_campus', 'off_campus'), location: nullable(text), created_at: timestamp, updated_at: timestamp, server_now: timestamp,
  submitted_revision_id: nullable(revisionId), submitted_at: nullable(timestamp),
  initial_decision: nullable(oneOf('approved', 'rejected', 'changes_requested')), initial_reason: nullable(text), submission_current: boolean,
  revision_request_id: nullable(id('request')), requested_revision_id: nullable(revisionId), revision_requested_at: nullable(timestamp),
  revision_decision: nullable(oneOf('approved', 'rejected', 'changes_requested')), revision_reason: nullable(text),
  revision_pending: boolean, revision_attention_current: boolean,
  revision_state: oneOf('none', 'pending_approval', 'rejected', 'changes_requested', 'applied', 'historical'),
  venue_reclaimed: optional(boolean), reclamation_stage: optional(nullable(oneOf('replacement_required', 'awaiting_approval', 'awaiting_resumption'))), reclamation: optional(nullable(reclamationSchema)),
  cancellation_request_pending: optional(boolean),
  cancellation_request: optional(nullable(object({ request_id: id('cancellation-request'), reason: text, requested_at: timestamp, administrator_name: text }))),
  pending_revision: nullable(pendingSchema), effective_revision_id: nullable(revisionId),
})
export type DashboardEvent = ReturnType<typeof rowSchema>
export const dashboardPath = (club: string, tab: DashboardTab = 'drafts') => `/clubs/${club}/my-events?tab=${tab}`
export function getLeaderEventDashboard(club: string, tab: DashboardTab, search = '', page?: Page, signal?: AbortSignal) {
  return eventRpc('get_club_leader_event_dashboard', { p_club_id: id('club')(club), p_tab: dashboardTab(tab), p_search: search, ...pageArgs(page) }, value => {
    const rows = array(rowSchema)(value)
    if (rows.some(row => row.category !== tab) || new Set(rows.map(row => row.plan_id)).size !== rows.length) invalid()
    if (rows.some(row => row.revision_pending !== (row.revision_state === 'pending_approval') || (row.revision_pending && !row.pending_revision))) invalid()
    return rows
  }, signal)
}
