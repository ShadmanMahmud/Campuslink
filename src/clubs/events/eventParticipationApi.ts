import { array, id, invalid } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { capabilitiesSchema, candidateSchema, discoverySchema, eventId, invitationId, invitationSchema, organizerInvitationSchema, parseEventDetails, participantSchema, participationResultSchema, registrationSchema, type EventId, type InvitationId, type RegistrationId, type StudentId } from './eventTypes'

export type DiscoveryFilters = { clubId?: string | null; search?: string; period?: 'upcoming' | 'started' | 'completed'; sort?: 'soonest' | 'latest' }
export const discoverEvents = (filters: DiscoveryFilters = {}, page?: Page, signal?: AbortSignal) => eventRpc('discover_club_events', {
  p_club_id: filters.clubId ? id('club')(filters.clubId) : null, p_search: filters.search?.trim() ?? '', p_period: filters.period ?? 'upcoming', p_sort: filters.sort ?? 'soonest', ...pageArgs(page),
}, value => {
  const rows = array(discoverySchema)(value)
  const club = filters.clubId ? id('club')(filters.clubId) : null
  if (rows.some(row => {
    if (club && row.club_id !== club) return true
    if (filters.period === 'completed') return row.effective_status !== 'completed'
    // Discovery includes Events awaiting commencement in the started period.
    // The scheduled time alone never makes an Event operational.
    if (filters.period === 'started') return row.effective_status !== 'started' &&
      !(row.effective_status === 'active' && Date.parse(row.starts_at) <= Date.parse(row.server_now))
    return row.effective_status !== 'active'
  })) return invalid()
  return rows
}, signal)
export const getEventDetails = (event: EventId, signal?: AbortSignal) => eventRpc('get_club_event_participation_details', { p_event_id: event }, value => {
  const result = parseEventDetails(value)
  return result.event_id === eventId(event) ? result : invalid()
}, signal)
export const getEventCapabilities = (event: EventId, signal?: AbortSignal) => eventRpc('get_club_event_capabilities', { p_event_id: event }, value => {
  const result = capabilitiesSchema(value)
  return result.event_id === eventId(event) ? result : invalid()
}, signal)
export const searchEventCandidates = (event: EventId, search: string, mode: 'name' | 'student_id', limit = 10, signal?: AbortSignal) => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw { code: 'EVENT_INPUT' }
  return eventRpc('search_club_event_invite_candidates', { p_event_id: event, p_search: search.trim(), p_mode: mode, p_limit: limit }, array(candidateSchema), signal)
}
export const getMyEventInvitations = (page?: Page, signal?: AbortSignal) => eventRpc('get_my_club_event_invitations', pageArgs(page), array(invitationSchema), signal)
export const getMyEvents = (page?: Page, signal?: AbortSignal) => eventRpc('get_my_club_events', pageArgs(page), array(registrationSchema), signal)
export const getEventInvitations = (event: EventId, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_invitations', { p_event_id: event, ...pageArgs(page) }, array(organizerInvitationSchema), signal)
export const getEventParticipants = (event: EventId, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_participants', { p_event_id: event, ...pageArgs(page) }, array(participantSchema), signal)
export const searchEventParticipants = (event: EventId, search: string, page?: Page, signal?: AbortSignal) =>
  eventRpc('search_club_event_participants', { p_event_id: event, p_search: search.trim(), ...pageArgs(page) }, array(participantSchema), signal)
export const invitationExpiryOptions = { '12h': '12 hours', '24h': '24 hours', '48h': '48 hours', start: 'Until Event start', end: 'Until Event end', custom: 'Custom date and time' } as const
export type InvitationExpiry = keyof typeof invitationExpiryOptions
export const issueEventInvitation = (event: EventId, recipient: StudentId, expiry: InvitationExpiry = '12h', custom: string | null = null) =>
  expiry === '12h' ? eventRpc('issue_club_event_invitation', { p_event_id: event, p_recipient_id: recipient }, invitationId)
    : eventRpc('issue_club_event_invitation_with_expiry', { p_event_id: event, p_recipient_id: recipient, p_expiry: expiry, p_custom_expires_at: custom }, invitationId)
export const respondToEventInvitation = (invitation: InvitationId, response: 'accept' | 'decline') => eventRpc('respond_to_club_event_invitation', { p_invitation_id: invitation, p_response: response }, participationResultSchema)
export const cancelEventInvitation = (invitation: InvitationId, reason: string) => eventRpc('cancel_club_event_invitation', { p_invitation_id: invitation, p_reason: reason }, participationResultSchema)
export const registerForEvent = (event: EventId) => eventRpc('register_for_club_event', { p_event_id: event }, participationResultSchema)
export const withdrawFromEvent = (registration: RegistrationId) => eventRpc('cancel_club_event_registration', { p_registration_id: registration }, participationResultSchema)
export const removeEventParticipant = (registration: RegistrationId, reason: string) => eventRpc('remove_club_event_participant', { p_registration_id: registration, p_reason: reason }, participationResultSchema)
