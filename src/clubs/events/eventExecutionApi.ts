import { array, boolean, id, integer, nullable, number, object, oneOf, optional, text, timestamp, version } from './contracts'
import { eventRpc } from './eventRpc'
import type { EventId } from './eventTypes'
import { eventErrorCode } from './eventErrors'

const settings = object({ registration_open: boolean, attendance_open: boolean })
export const executionSchema = object({
  version, pending_revision: optional(boolean), started_at: nullable(timestamp), completed_at: nullable(timestamp), start_available_at: timestamp,
  registration_open: boolean, attendance_open: boolean, attendance_tracked: nullable(boolean),
  can_start: boolean, can_control: boolean, can_check_in: boolean, can_correct: boolean,
  can_search_attendance: boolean, can_walk_in: boolean, invitation_only: boolean, fee_myr: number,
  confirmed: integer, occupied: integer, walk_ins: nullable(integer), checked_in: nullable(integer), historical_attendees: nullable(integer),
})
export const getExecution = (event: EventId, signal: AbortSignal) => eventRpc('get_club_event_execution', { p_event_id: event }, executionSchema, signal)
export type AttendanceFilter = 'all' | 'checked_in' | 'no_check_in'
export const attendancePageSize = 20
export async function getAttendanceRoster(event: EventId, search: string, exact: boolean, filter: AttendanceFilter, after: string | null, signal: AbortSignal) {
  try {
    return await eventRpc('get_club_event_attendance_roster',
      { p_event_id: event, p_search: search, p_exact: exact, p_filter: filter, p_after: after, p_limit: attendancePageSize + 1 },
      array(object({ registration_id: id('registration'), display_name: text, checked_in: boolean, checked_in_at: nullable(timestamp), walk_in: boolean })), signal)
  } catch (error) {
    if (['PGRST202', '42883'].includes(eventErrorCode(error))) return null
    throw error
  }
}
export const getExecutionHistory = (event: EventId, offset: number, signal: AbortSignal) => eventRpc('get_club_event_execution_history',
  { p_event_id: event, p_offset: offset }, array(object({ action: oneOf('started','settings','completed','walk_in','check_in','check_in_corrected'),
    recorded_at: timestamp, participant: nullable(text), actor: text, reason: nullable(text), settings: nullable(settings) })), signal)
export const controlExecution = (event: EventId, expected: number, action: 'start' | 'settings' | 'completed', registration: boolean | null, attendance: boolean | null) =>
  eventRpc('control_club_event_execution', { p_event_id: event, p_expected_version: version(expected), p_action: action,
    p_registration_open: registration, p_attendance_open: attendance }, () => undefined)
export const searchExecutionPeople = (event: EventId, search: string, exact: boolean, walkIn: boolean, signal: AbortSignal) =>
  eventRpc('search_club_event_execution_people', { p_event_id: event, p_search: search, p_exact: exact, p_walk_in: walkIn },
    array(object({ person_id: id('execution-person'), display_name: text, checked_in: boolean })), signal)
export const checkInParticipant = (event: EventId, registration: string, reason: string | null) =>
  eventRpc('record_club_event_attendance', { p_event_id: event, p_registration_id: id('registration')(registration), p_correction_reason: reason }, () => undefined)
export const registerWalkIn = (event: EventId, student: string, consent: boolean, checkIn: boolean) =>
  eventRpc('register_club_event_walk_in', { p_event_id: event, p_student_id: id('student')(student), p_consent: consent, p_check_in: checkIn }, () => undefined)
export const getExecutionOfficerPermissions = (club: string, appointment: string, signal: AbortSignal) =>
  eventRpc('get_club_event_officer_permissions', { p_club_id: id('club')(club), p_appointment_id: id('appointment')(appointment) },
    nullable(object({ attendance: boolean, walk_ins: boolean, proposal: optional(boolean), invitations: optional(boolean), withdrawal: optional(boolean), removal: optional(boolean) })), signal)
export const setExecutionOfficerPermissions = (club: string, appointment: string, attendance: boolean, walkIns: boolean) =>
  eventRpc('set_club_event_officer_permissions', { p_club_id: id('club')(club), p_appointment_id: id('appointment')(appointment),
    p_attendance: attendance, p_walk_ins: walkIns }, () => undefined)

export const setEventPermissionFlags = (club: string, appointment: string, values: {
  attendance: boolean; walk_ins: boolean; proposal: boolean; invitations: boolean; withdrawal: boolean; removal: boolean
}) => eventRpc('set_club_event_permission_flags', { p_club_id: id('club')(club), p_appointment_id: id('appointment')(appointment),
  p_attendance: values.attendance, p_walk_ins: values.walk_ins, p_proposal: values.proposal, p_invitations: values.invitations,
  p_withdrawal: values.withdrawal, p_removal: values.removal }, () => undefined)
