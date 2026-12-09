import { array, boolean, id, integer, nullable, object, oneOf, text, timestamp, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { audienceSchema, clubStatus, draftSchema, eventId, imagesSchema, lifecycleState, planId, planSchema, planStatus, publishedEventSchema, reviewSchema, revisionSchema, storedEventState, type PlanId } from './eventTypes'

const postFields = { post_id: id('post'), club_id: id('club'), club_name: text, club_status: clubStatus, title: text, author_name: text, visibility: audienceSchema, is_archived: boolean, is_deleted: boolean, version, created_at: timestamp, updated_at: timestamp }
export const adminPostSchema = object(postFields)
export const adminPostDetailSchema = object({ ...postFields, body: text, like_count: integer, comment_count: integer, images: imagesSchema })
const commentSchema = object({ comment_id: id('comment'), author_name: text, body: text, created_at: timestamp, is_deleted: boolean, deleted_at: nullable(timestamp) })
const moderationHistorySchema = object({ action: oneOf('archived', 'unarchived'), reason: text, administrator_name: text, previous_version: version, new_version: version, recorded_at: timestamp })
const adminEventSchema = object({ plan_id: planId, event_id: nullable(eventId), club_id: id('club'), club_name: text, club_status: clubStatus, title: text, audience: audienceSchema, origin: oneOf('officer', 'leader'), proposer_name: text, plan_status: planStatus, event_status: nullable(storedEventState), effective_status: nullable(lifecycleState), plan_version: version, event_version: nullable(version), created_at: timestamp })
export const adminPlanSchema = object({ plan: planSchema, club_name: text, club_status: clubStatus, draft: nullable(draftSchema), event: nullable(publishedEventSchema), effective_status: nullable(lifecycleState) })
const adminRevisionSchema = object({ revision: revisionSchema, review: nullable(reviewSchema), is_effective: boolean, booking: nullable(object({ state: oneOf('active', 'superseded', 'released'), starts_at: timestamp, ends_at: timestamp, closed_at: nullable(timestamp) })) })
const adminAuditSchema = object({ action: text, actor_name: text, actor_is_system: boolean, reason: nullable(text), recorded_at: timestamp })

export const getModerationPosts = (filters: { clubId?: string | null; state?: 'all' | 'archived' | 'unarchived' | 'deleted'; search?: string } = {}, page?: Page, signal?: AbortSignal) => eventRpc('get_admin_club_posts', { p_club_id: filters.clubId ?? null, p_state: filters.state ?? 'all', p_search: filters.search?.trim() ?? '', ...pageArgs(page) }, array(adminPostSchema), signal)
export const getModerationPost = (post: string, signal?: AbortSignal) => eventRpc('get_admin_club_post', { p_post_id: id('post')(post) }, adminPostDetailSchema, signal)
export const getModerationComments = (post: string, page?: Page, signal?: AbortSignal) => eventRpc('get_admin_club_post_comments', { p_post_id: id('post')(post), ...pageArgs(page) }, array(commentSchema), signal)
export const getPostModerationHistory = (post: string, page?: Page, signal?: AbortSignal) => eventRpc('get_club_post_moderation_history', { p_post_id: id('post')(post), ...pageArgs(page) }, array(moderationHistorySchema), signal)
export const moderatePost = (post: string, expectedVersion: number, archive: boolean, reason: string) => eventRpc('moderate_club_post', { p_post_id: id('post')(post), p_expected_version: version(expectedVersion), p_archive: archive, p_reason: reason }, object({ post_id: id('post'), is_archived: boolean, version }))
export const getModerationEvents = (filters: { clubId?: string | null; status?: 'pending_concept' | 'arrangements' | 'rejected' | 'cancelled' | 'published' | 'active' | 'frozen' | 'started' | 'completed' | null; search?: string } = {}, page?: Page, signal?: AbortSignal) => eventRpc('get_admin_club_events', { p_club_id: filters.clubId ?? null, p_status: filters.status ?? null, p_search: filters.search?.trim() ?? '', ...pageArgs(page) }, array(adminEventSchema), signal)
export const getModerationPlan = (plan: PlanId, signal?: AbortSignal) => eventRpc('get_admin_club_event_plan', { p_plan_id: plan }, adminPlanSchema, signal)
export const getModerationRevisions = (plan: PlanId, page?: Page, signal?: AbortSignal) => eventRpc('get_admin_club_event_revisions', { p_plan_id: plan, ...pageArgs(page) }, array(adminRevisionSchema), signal)
export const getModerationEventAudit = (plan: PlanId, page?: Page, signal?: AbortSignal) => eventRpc('get_admin_club_event_audit', { p_plan_id: plan, ...pageArgs(page) }, array(adminAuditSchema), signal)
// Existing administrator lifecycle read stays in eventLifecycleApi; moderation
// inspection must never be interpreted as club membership or publishing authority.
