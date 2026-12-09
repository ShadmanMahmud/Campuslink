import type { EventAction, EventCapabilities, EventId } from './eventTypes'

// UI hints only. Call the mutation RPC and handle a server denial every time.
// Invitation cancellation additionally needs its per-row can_cancel flag.
export function eventActionAvailable(capabilities: EventCapabilities | null | undefined, action: EventAction, expectedEvent: EventId) {
  return capabilities?.event_id === expectedEvent && capabilities[action] === true
}
export function invitationCancellationAvailable(capabilities: EventCapabilities | null | undefined, expectedEvent: EventId, invitation: { can_cancel: boolean }) {
  return eventActionAvailable(capabilities, 'can_cancel_invitations', expectedEvent) && invitation.can_cancel === true
}
