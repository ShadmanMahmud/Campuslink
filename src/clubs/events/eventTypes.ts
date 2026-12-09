import { array, boolean, id, integer, nullable, number, object, oneOf, optional, record, text, timestamp, version, invalid, type Parsed } from './contracts'

export const planId = id('plan'), eventId = id('event'), revisionId = id('revision'), venueId = id('venue')
export const invitationId = id('invitation'), registrationId = id('registration'), requestId = id('request'), studentId = id('student')
export type PlanId = Parsed<typeof planId>
export type EventId = Parsed<typeof eventId>
export type RevisionId = Parsed<typeof revisionId>
export type VenueId = Parsed<typeof venueId>
export type InvitationId = Parsed<typeof invitationId>
export type RegistrationId = Parsed<typeof registrationId>
export type ApprovalRequestId = Parsed<typeof requestId>
export type StudentId = Parsed<typeof studentId>
export const audienceSchema = oneOf('public', 'club', 'officers')
export const campusSchema = oneOf('on_campus', 'off_campus')
export const admissionSchema = oneOf('open', 'invitation_only')
export const planStatus = oneOf('pending_concept', 'arrangements', 'published', 'rejected', 'cancelled')
export const lifecycleState = oneOf('active', 'frozen', 'started', 'completed', 'cancelled')
export const storedEventState = oneOf('published', 'completed', 'cancelled')
export const clubStatus = oneOf('active', 'suspended', 'archived')
export const invitationStatus = oneOf('pending', 'accepted', 'declined', 'cancelled', 'expired', 'invalidated')
export const registrationStatus = oneOf('confirmed', 'cancelled', 'removed')
export const decisionSchema = oneOf('approved', 'rejected', 'changes_requested')
export type Audience = Parsed<typeof audienceSchema>
export type LifecycleState = Parsed<typeof lifecycleState>
export type PlanStatus = Parsed<typeof planStatus>
export type ReviewDecision = Parsed<typeof decisionSchema>
export type ConceptInput = { title: string; description: string; audience: Audience; campusKind: Parsed<typeof campusSchema>; registrationMode: Parsed<typeof admissionSchema>; feeMyr: number }
export type ArrangementsInput = ConceptInput & { startsAt: string; endsAt: string; venueId: VenueId | null; externalLocation: string | null; expectedAttendance: number; capacity: number; requestedVenue?: string | null; imageIds?: string[] }

const concept = { title: text, description: text, audience: audienceSchema, campus_kind: campusSchema, registration_mode: admissionSchema, fee_myr: number }
const schedule = { requested_venue: optional(nullable(text)), starts_at: timestamp, ends_at: timestamp, venue_id: nullable(venueId), external_location: nullable(text), expected_attendance: version, capacity: version }
export const planSchema = object({ id: planId, club_id: id('club'), ...concept, status: planStatus, origin: oneOf('officer', 'leader'), version, created_at: timestamp, updated_at: timestamp, closed_at: nullable(timestamp), proposer_name_snapshot: nullable(text), concept_decision: nullable(oneOf('accepted', 'rejected')), concept_leader_name_snapshot: nullable(text), concept_decided_at: nullable(timestamp), concept_rejection_reason: nullable(text) })
export type EventPlan = Parsed<typeof planSchema>
export const publishedEventSchema = object({ id: eventId, plan_id: planId, club_id: id('club'), effective_revision_id: revisionId, version, status: storedEventState, published_at: timestamp, frozen_at: nullable(timestamp), freeze_cancellation_at: nullable(timestamp), cancelled_at: nullable(timestamp), cancelled_by_system: boolean, cancellation_reason: nullable(text), inactive_club_deadline: nullable(timestamp) })
export type PublishedEvent = Parsed<typeof publishedEventSchema>
export const revisionSchema = object({ id: revisionId, plan_id: planId, revision_number: version, base_revision_id: nullable(revisionId), ...concept, ...schedule, submitted_at: timestamp })
export type EventRevision = Parsed<typeof revisionSchema>
export const draftSchema = object({ plan_id: planId, ...concept, ...schedule, submitted_revision_id: nullable(revisionId), submitted_plan_version: nullable(version), updated_at: timestamp })
export const venueSchema = object({ venue_id: venueId, name: text, capacity: nullable(version), enabled: boolean, version, availability_source: oneOf('manual', 'external_inventory'), availability_reference: nullable(text) })
export type EventVenue = Parsed<typeof venueSchema>
export const reviewSchema = object({ revision_id: revisionId, decision: decisionSchema, reason: nullable(text), reviewer_name_snapshot: nullable(text), reviewed_at: timestamp, availability_checked_at: nullable(timestamp), availability_reference: nullable(text), alternative_venue_id: nullable(venueId), alternative_starts_at: nullable(timestamp), alternative_ends_at: nullable(timestamp) })
export type EventReview = Parsed<typeof reviewSchema>
export const proposalSchema = object({ proposal_id: planId, club_id: id('club'), proposer_name: text, ...concept, status: planStatus, version, created_at: timestamp, updated_at: timestamp, closed_at: nullable(timestamp), concept_decision: nullable(oneOf('accepted', 'rejected')), deciding_leader_name: nullable(text), decided_at: nullable(timestamp), rejection_reason: nullable(text), can_edit: boolean, can_cancel: boolean, can_review: boolean })
export type EventProposal = Parsed<typeof proposalSchema>
export const discoverySchema = object({ event_id: eventId, club_id: id('club'), club_name: text, title: text, starts_at: timestamp, ends_at: timestamp, campus_kind: campusSchema, location: text, audience: audienceSchema, registration_mode: admissionSchema, fee_myr: number, capacity: version, occupied: integer, available_places: integer, effective_status: oneOf('active', 'started', 'completed'), server_now: timestamp })
export type DiscoveredEvent = Parsed<typeof discoverySchema>

// Essential historical reads intentionally omit current private body/audience.
const detailBase = { event_id: eventId, club_id: id('club'), club_name: text, title: text, status: lifecycleState, essential_only: boolean, venue_reclaimed: optional(boolean) }
export function parseEventDetails(value: unknown) {
  const source = record(value)
  const base = object(detailBase)(source)
  if (source.historical_details_unavailable === true) {
    if (!base.essential_only) return invalid()
    return { ...base, historical_details_unavailable: true as const }
  }
  const essentials = object({ starts_at: timestamp, ends_at: timestamp, location: text, fee_myr: number, club_status: clubStatus, frozen_at: nullable(timestamp), effective_cancelled_at: nullable(timestamp) })(source)
  const full = !base.essential_only ? object({ description: text, audience: audienceSchema, registration_mode: admissionSchema, capacity: version, occupied: integer })(source) : undefined
  return { ...base, ...essentials, ...full, historical_details_unavailable: false as const }
}
export type EventDetails = ReturnType<typeof parseEventDetails>
export const personalAttendanceSchema = optional(nullable(oneOf('attended','corrected','not_checked_in','not_tracked')))
const actionFlags = { can_register: boolean, can_respond: boolean, can_withdraw: boolean, can_invite: boolean, can_view_participants: boolean, can_view_invitations: boolean, can_manage_participants: boolean, can_cancel_invitations: boolean, can_edit_arrangements: boolean, can_cancel_event: boolean }
export const capabilitiesSchema = object({ event_id: eventId, effective_status: lifecycleState, server_now: timestamp, registration_id: nullable(registrationId), registration_status: nullable(registrationStatus), confirmed_registration_id: nullable(registrationId), pending_invitation_id: nullable(invitationId), pending_invitation_expires_at: nullable(timestamp), invitation_milliseconds_remaining: nullable(integer), is_current_leader: boolean, is_current_organizer: boolean, registration_open: optional(boolean), attendance: personalAttendanceSchema, waiting_to_start: optional(boolean), assisted_registration: optional(boolean), can_accept_invitation: optional(boolean), ...actionFlags })
export type EventCapabilities = Parsed<typeof capabilitiesSchema>
export type EventAction = keyof typeof actionFlags
export const candidateSchema = object({ student_uuid: studentId, display_name: text, ambiguous_name: boolean, has_confirmed_registration: boolean, has_pending_invitation: boolean, can_invite: boolean })
export const invitationSchema = object({ invitation_id: invitationId, event: parseEventDetails, issuer_name: text, issued_at: timestamp, expires_at: timestamp, offered_fee_myr: number, status: invitationStatus, can_respond: boolean, can_accept: optional(boolean) })
export type EventInvitation = Parsed<typeof invitationSchema>
export const registrationSchema = object({ registration_id: registrationId, registration_status: registrationStatus, confirmed_at: timestamp, ended_at: nullable(timestamp), event: parseEventDetails, attendance: personalAttendanceSchema, can_withdraw: boolean })
export type EventRegistration = Parsed<typeof registrationSchema>
export const organizerInvitationSchema = object({ invitation_id: invitationId, recipient_name: text, issuer_name: text, issued_at: timestamp, expires_at: timestamp, offered_fee_myr: number, status: invitationStatus, can_cancel: boolean })
export const participantSchema = object({ registration_id: registrationId, name: text, confirmed_at: timestamp, can_remove: boolean })
export const pendingRevisionSchema = object({ request_id: requestId, event_id: eventId, plan_id: planId, club_id: id('club'), club_name: text, event_title: text, revision_id: revisionId, base_revision_id: revisionId, expected_event_version: version, event_version: version, requested_at: timestamp, reason: text, effective_status: lifecycleState, requires_external_availability_verification: boolean, requires_frozen_reschedule_authorization: boolean, revision: revisionSchema, venue_name: nullable(text), venue_capacity: nullable(version), occupied: integer, venue_enabled: nullable(boolean), has_booking_conflict: boolean, server_now: timestamp })
export type ApprovalRequest = Parsed<typeof pendingRevisionSchema>
export const initialReviewSchema = object({ revision_id: revisionId, plan_id: planId, plan_version: version, club_id: id('club'), club_name: text, title: text, submitted_at: timestamp, requested_venue: optional(nullable(text)), venue_id: nullable(venueId), venue_name: text, venue_capacity: nullable(version), starts_at: timestamp, ends_at: timestamp, expected_attendance: version, capacity: version, can_review: boolean })
export const reclamationSchema = object({ reason: text, reclaimed_at: timestamp, venue_name: text, freeze_deadline: timestamp, freeze_reason: nullable(text) })
export const lifecycleSchema = object({ event_id: eventId, version, club_status: clubStatus, status: lifecycleState, frozen_at: nullable(timestamp), freeze_deadline: nullable(timestamp), inactive_club_deadline: nullable(timestamp), effective_cancelled_at: nullable(timestamp), arrangements: nullable(revisionSchema), venue_reclaimed: optional(boolean), can_reclaim_venue: optional(boolean), operational_freeze: optional(boolean), actual_start: optional(nullable(timestamp)), booking_active: optional(boolean), can_admin_cancel: optional(boolean), can_resume: optional(boolean), reclamation_active_episode: optional(boolean), freeze_reason: optional(nullable(text)), reclamation: optional(nullable(reclamationSchema)) })
export const statusNoticeSchema = object({ status: oneOf('active', 'frozen', 'resumed', 'cancelled', 'completed', 'arrangements_changed', 'club_paused', 'club_resumed', 'venue_reclaimed'), effective_at: timestamp, notice: text })
export const notificationSchema = object({ notification_id: id('notification'), event_id: eventId, status: statusNoticeSchemaValue, notice: text, effective_at: timestamp, event: parseNotificationEvent })
function parseNotificationEvent(value: unknown) {
  if (record(value).current_status_unavailable === true)
    return { ...object({ title: text, club_name: text })(value), current_status_unavailable: true as const }
  return { ...parseEventDetails(value), current_status_unavailable: false as const }
}
function statusNoticeSchemaValue(value: unknown) { return oneOf('active', 'frozen', 'resumed', 'cancelled', 'completed', 'arrangements_changed', 'club_paused', 'club_resumed', 'venue_reclaimed')(value) }
export const participationResultSchema = object({ status: oneOf('confirmed', 'already_confirmed', 'already_accepted', 'accepted', 'declined', 'cancelled', 'expired', 'invalidated', 'pending', 'removed'), registration_id: optional(nullable(registrationId)), registration_status: optional(nullable(registrationStatus)) })
export const lifecycleResultSchema = object({ event_id: eventId, status: lifecycleState })
export const revisionResultSchema = object({ status: oneOf('applied', 'awaiting_administrator', 'rejected', 'changes_requested'), request_id: optional(requestId), version })
export const proposalHistorySchema = object({ action: text, actor_name: text, reason: nullable(text), recorded_at: timestamp, previous_version: nullable(version), resulting_version: nullable(version) })
export const revisionHistorySchema = object({ request_id: requestId, event_id: eventId, expected_event_version: version, current_event_version: version, reason: text, requires_administrator: boolean, revision: revisionSchema, review: nullable(reviewSchema), applied: boolean, current: boolean, superseded_by_commencement: optional(boolean) })
export const bookingSchema = object({ reservation_id: id('reservation'), event_id: eventId, event_title: text, club_id: id('club'), club_name: text, venue_id: venueId, venue_name: text, starts_at: timestamp, ends_at: timestamp, expected_attendance: version, participant_capacity: version, venue_capacity: nullable(version), reservation_state: oneOf('active', 'superseded', 'released'), event_status: storedEventState })
export const cancellationSchema = object({ category: oneOf('confirmed_participant', 'pending_invitee'), effective_at: timestamp, name: text, issuer_name: nullable(text), invitation_issued_at: nullable(timestamp), invitation_expires_at: nullable(timestamp) })
export const imagesSchema = array(object({ image_id: id('image'), path: text, mime_type: oneOf('image/jpeg', 'image/png', 'image/webp') }))
