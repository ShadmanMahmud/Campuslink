import { getEventCapabilities, getEventDetails, registerForEvent, respondToEventInvitation, withdrawFromEvent } from './eventParticipationApi'
import { eventActionAvailable } from './eventActions'
import type { EventId, InvitationId, RegistrationId } from './eventTypes'
import { malaysiaDate, eventFee } from './studentEventPresentation'

export type ParticipationResult = Awaited<ReturnType<typeof registerForEvent>>
export type StudentAction = { kind: 'register' } | { kind: 'accept' | 'decline'; invitation: InvitationId } | { kind: 'withdraw'; registration: RegistrationId }
export function checkActive(signal: AbortSignal) { if (signal.aborted) throw new DOMException('Aborted', 'AbortError') }

// Always re-read server authority and offered/current arrangements before consent.
// No client clock grants permission, no automatic retries, no payment assertions.
export async function performStudentEventAction(event: EventId, action: StudentAction, signal: AbortSignal, confirm: (message: string) => boolean): Promise<ParticipationResult | null> {
  const [details, caps] = await Promise.all([getEventDetails(event, signal), getEventCapabilities(event, signal)])
  checkActive(signal)
  if (details.status !== caps.effective_status) throw { code: 'PT409' }
  if (action.kind === 'register' && !eventActionAvailable(caps, 'can_register', event)) throw { code: 'PT409' }
  if ((action.kind === 'accept' || action.kind === 'decline') && (!eventActionAvailable(caps, 'can_respond', event) || caps.pending_invitation_id !== action.invitation)) throw { code: 'PT409' }
  if (action.kind === 'withdraw' && (!eventActionAvailable(caps, 'can_withdraw', event) || caps.confirmed_registration_id !== action.registration)) throw { code: 'PT409' }
  if (action.kind === 'accept' && caps.can_accept_invitation === false) throw { code: 'PT422' }
  const schedule = details.historical_details_unavailable ? '' : `\nStarts ${malaysiaDate(details.starts_at)} (Malaysia time).`
  const fee = details.historical_details_unavailable ? '' : `\nAdmission: ${eventFee(details.fee_myr)}. Any payments and refunds are arranged outside CampusLink; this action does not verify payment.`
  const expiry = caps.pending_invitation_expires_at ? `\nInvitation expires ${malaysiaDate(caps.pending_invitation_expires_at)} (Malaysia time).` : ''
  const question = action.kind === 'withdraw' ? `Withdraw your registration for “${details.title}”?`
    : action.kind === 'decline' ? `Decline the Event invitation for “${details.title}”?`
      : action.kind === 'accept' ? `Accept your account-bound invitation for “${details.title}”?` : `Register for “${details.title}”?`
  if (!confirm(question + schedule + fee + (action.kind === 'accept' || action.kind === 'decline' ? expiry : ''))) return null
  checkActive(signal) // account/navigation may have changed during preflight/consent
  if (action.kind === 'register') return registerForEvent(event)
  if (action.kind === 'withdraw') return withdrawFromEvent(action.registration)
  return respondToEventInvitation(action.invitation, action.kind)
}
export function participationMessage(result: ParticipationResult, action?: StudentAction['kind']) {
  switch (result.status) {
    case 'confirmed': case 'already_confirmed': return 'Registration confirmed. Any payment arrangements remain outside CampusLink.'
    case 'already_accepted': return result.registration_status === 'confirmed' ? 'This invitation was already accepted. The current registration is shown below.' : 'This invitation was already used. Its previous registration is no longer active; a new registration or invitation is required.'
    case 'declined': return 'Event invitation declined.'
    case 'cancelled': return action === 'withdraw' ? 'Registration cancelled. Any refund arrangements are handled outside CampusLink.' : 'This Event invitation was cancelled. No new registration was created.'
    case 'expired': return 'This Event invitation has expired. No new registration was created.'
    case 'invalidated': return 'This Event invitation is no longer eligible for acceptance. No new registration was created.'
    case 'removed': return 'This registration has been removed. Review the refreshed Event information.'
    default: return 'The server returned an updated participation state. Review the refreshed information.'
  }
}
