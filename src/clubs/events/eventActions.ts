import type { EventAction, EventCapabilities, EventId } from './eventTypes'

export function hasEventManagementAccess(caps: EventCapabilities) {
  return caps.is_current_leader || caps.is_current_organizer || caps.can_view_invitations || caps.can_view_participants
}

// UI hints only. Call the mutation RPC and handle a server denial every time.
// Invitation cancellation additionally needs its per-row can_cancel flag.
export function eventActionAvailable(capabilities: EventCapabilities | null | undefined, action: EventAction, expectedEvent: EventId) {
  return capabilities?.event_id === expectedEvent && capabilities[action] === true
}
export function invitationCancellationAvailable(capabilities: EventCapabilities | null | undefined, expectedEvent: EventId, invitation: { can_cancel: boolean }) {
  return eventActionAvailable(capabilities, 'can_cancel_invitations', expectedEvent) && invitation.can_cancel === true
}
