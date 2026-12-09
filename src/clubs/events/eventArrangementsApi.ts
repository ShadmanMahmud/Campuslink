import { photoSaveFailure } from './eventPhotoErrors'
import { array, boolean, id, nullable, object, oneOf, text, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { conceptArgs } from './eventProposalsApi'
import { venueBuffersUnavailable } from './venueBuffersApi'
import { bookingSchema, draftSchema, eventId, initialReviewSchema, planId, planSchema, reviewSchema, revisionId, revisionSchema, venueId, venueSchema, type ArrangementsInput, type ConceptInput, type PlanId, type ReviewDecision, type RevisionId, type VenueId } from './eventTypes'

export const arrangementArgs = (input: ArrangementsInput) => ({ ...conceptArgs(input), p_starts_at: input.startsAt, p_ends_at: input.endsAt, p_venue_id: input.venueId, p_external_location: input.externalLocation, p_expected_attendance: input.expectedAttendance, p_capacity: input.capacity })
export const arrangementsSchema = object({ plan: planSchema, draft: nullable(draftSchema), event_id: nullable(eventId) })
export const submissionSchema = object({ revision: revisionSchema, review: nullable(reviewSchema), plan_id: planId, plan_version: version, origin: oneOf('officer', 'leader'), proposer_name: text, is_current_submission: boolean })

export const createLeaderPlan = (club: string, input: ConceptInput) => eventRpc('create_leader_event_plan', { p_club_id: id('club')(club), ...conceptArgs(input) }, planId)
export const getArrangements = (plan: PlanId, signal?: AbortSignal) => eventRpc('get_club_event_arrangements', { p_plan_id: plan }, arrangementsSchema, signal)
const saveVenueRequest = (args: Record<string, unknown>) => eventRpc('save_club_event_arrangements_request', args, version)
const saveWithMedia = async (args: Record<string, unknown>) => {
 try { return await eventRpc('save_club_event_arrangements_media', args, version) } catch (cause) { throw photoSaveFailure(cause) }
}
export const saveArrangements = (plan: PlanId, expectedVersion: number, input: ArrangementsInput) => {
 const args = { p_plan_id: plan, p_expected_version: version(expectedVersion), ...arrangementArgs(input) }
 if (input.imageIds) return saveWithMedia({ ...args, p_requested_venue: input.requestedVenue ?? null, p_image_ids: input.imageIds })
 if (input.requestedVenue !== undefined) return saveVenueRequest({ ...args, p_requested_venue: input.requestedVenue })
 return eventRpc('save_club_event_arrangements', args, version)
}
export const submitArrangements = (plan: PlanId, expectedVersion: number) => eventRpc('submit_club_event_arrangements', { p_plan_id: plan, p_expected_version: version(expectedVersion) }, revisionId)
export const publishOffCampus = (plan: PlanId, expectedVersion: number) => eventRpc('publish_off_campus_club_event', { p_plan_id: plan, p_expected_version: version(expectedVersion) }, eventId)
export const getSubmission = (revision: RevisionId, signal?: AbortSignal) => eventRpc('get_club_event_submission', { p_revision_id: revision }, submissionSchema, signal)
export const getSubmissions = (plan: PlanId, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_submissions', { p_plan_id: plan, ...pageArgs(page) }, array(submissionSchema), signal)
export async function getReviewVenueNames(plan:PlanId,revisions:RevisionId[],signal?:AbortSignal){
 if(!revisions.length)return []
 try{return await eventRpc('get_club_event_review_venue_names',{p_plan_id:plan,p_revision_ids:revisions},array(object({revision_id:revisionId,venue_name:text})),signal)}
 catch(error){if(venueBuffersUnavailable(error))return null;throw error}
}
export const getInitialReviewQueue = (page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_review_queue', pageArgs(page), array(initialReviewSchema), signal)
export type UniversityReview = { resolvedVenueId?: VenueId | null; decision: ReviewDecision; reason: string; availabilityReference?: string | null; availabilityConfirmed?: boolean; alternativeVenueId?: VenueId | null; alternativeStartsAt?: string | null; alternativeEndsAt?: string | null }
const reviewVenueRequest = (args: Record<string, unknown>) => eventRpc('review_club_event_venue_request', args, nullable(eventId))
export const reviewArrangements = (revision: RevisionId, expectedVersion: number, input: UniversityReview) => {
 const args = { p_revision_id: revision, p_expected_version: version(expectedVersion), p_decision: input.decision, p_reason: input.reason,
 p_availability_reference: input.availabilityReference ?? null, p_availability_confirmed: input.availabilityConfirmed ?? false,
 p_alternative_venue_id: input.alternativeVenueId ?? null, p_alternative_starts_at: input.alternativeStartsAt ?? null, p_alternative_ends_at: input.alternativeEndsAt ?? null }
 if (input.resolvedVenueId !== undefined) return reviewVenueRequest({ ...args, p_resolved_venue_id: input.resolvedVenueId })
 return eventRpc('review_club_event_arrangements', args, nullable(eventId))
}
export const getVenues = (includeDisabled = false, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_venues', { p_include_disabled: includeDisabled, ...pageArgs(page) }, array(venueSchema), signal)
export const saveVenue = (venue: VenueId | null, expectedVersion: number | null, input: { name: string; capacity: number | null; enabled: boolean; availabilityReference: string | null; reason: string }) => eventRpc('save_club_event_venue', {
  p_venue_id: venue, p_expected_version: expectedVersion === null ? null : version(expectedVersion), p_name: input.name, p_capacity: input.capacity, p_enabled: input.enabled, p_availability_reference: input.availabilityReference, p_reason: input.reason,
}, venueId)
export const getVenueBookings = (venue: VenueId, start: string, end: string, includeHistory = false, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_venue_bookings', { p_venue_id: venue, p_range_start: start, p_range_end: end, p_include_history: includeHistory, ...pageArgs(page) }, array(bookingSchema), signal)
