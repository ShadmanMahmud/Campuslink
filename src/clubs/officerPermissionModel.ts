import { getExecutionOfficerPermissions } from './events/eventExecutionApi'
import { eventErrorCode } from './events/eventErrors'
import type { ManagedOfficer } from './officersApi'

export const eventLabels = {
  proposal: 'Propose Events', invitations: 'Invite Event Participants', withdrawal: 'Withdraw Issued Invitations',
  removal: 'Remove Event Participants', walk_ins: 'Register Walk-in Participants', attendance: 'Manage Attendance',
} as const
type EventFlag = keyof typeof eventLabels
export type EventFlags = Record<EventFlag, boolean>
type EventPermissions = { flags: EventFlags; legacy: boolean }
export const eventPermissionGroups: { label: string; flags: EventFlag[] }[] = [
  { label: 'Event planning', flags: ['proposal'] },
  { label: 'Event participation', flags: ['invitations', 'withdrawal', 'removal'] },
  { label: 'Event operations', flags: ['walk_ins', 'attendance'] },
]
const eventKeys = eventPermissionGroups.flatMap(group => group.flags)

export async function readOfficerEventPermissions(club: string, appointment: string, signal: AbortSignal): Promise<EventPermissions | null> {
  let current
  try { current = await getExecutionOfficerPermissions(club, appointment, signal) }
  catch (error) {
    if (['PGRST202', '42883'].includes(eventErrorCode(error))) return null
    throw error
  }
  if (!current) throw { code: 'PT409' }
  const { attendance, walk_ins, proposal, invitations, withdrawal, removal } = current
  const extended = [proposal, invitations, withdrawal, removal]
  const legacy = extended.every(flag => flag === undefined)
  if (!legacy && extended.some(flag => flag === undefined)) throw { code: 'EVENT_CONTRACT' }
  return { legacy, flags: { attendance, walk_ins, proposal: proposal ?? false, invitations: invitations ?? false,
    withdrawal: withdrawal ?? false, removal: removal ?? false } }
}

export function officerPermissionSummary(officer: ManagedOfficer, events: EventPermissions | null | undefined) {
  const enabled = [
    ...(officer.manage_members ? ['Manage Members'] : []),
    ...(officer.manage_members || officer.manage_invitations ? ['Manage Invitations'] : []),
    ...eventKeys.filter(key => events?.flags[key]).map(key => eventLabels[key]),
  ]
  if (officer.status === 'accepted' && !events) enabled.push('Event permissions unavailable')
  return enabled.join(' · ') || (officer.status === 'pending' ? 'Posting after acceptance' : 'Posting only')
}

export const sameEventFlags = (a: EventFlags, b: EventFlags) => eventKeys.every(key => a[key] === b[key])
