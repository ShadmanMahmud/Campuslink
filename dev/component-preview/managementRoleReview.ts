export const eventFlags = ['proposal', 'invitations', 'withdrawal', 'removal', 'walk_ins', 'attendance'] as const
export type EventFlag = typeof eventFlags[number]
export type FixtureRole = 'visitor' | 'member' | 'officer' | 'leader'
export type MembershipState = 'none' | 'active' | 'expired' | 'removed' | 'suspended'
type Appointment = 'pending' | 'accepted' | 'declined' | 'dismissed'
type Access = { role: FixtureRole; membership: MembershipState; invitations?: boolean; members?: boolean; events?: readonly EventFlag[]; appointment?: Appointment }
const visitor: Access = { role: 'visitor', membership: 'none' }
const member: Access = { role: 'member', membership: 'active' }
const officer: Access = { ...member, role: 'officer', appointment: 'accepted' }
const leader: Access = { ...member, role: 'leader' }

export const roleReviewScenarios: Record<string, Record<number, Access>> = {
  'role-non-member': {},
  'role-prospective-open': {},
  'role-prospective-restricted': {},
  'role-member': { 12: member, 11: member },
  'role-posting': { 12: officer },
  'role-club-invitations': { 12: { ...officer, invitations: true } },
  'role-club-members': { 12: { ...officer, members: true } },
  ...Object.fromEntries(eventFlags.map(flag => ['role-' + flag, { 11: { ...officer, events: [flag] } }])),
  'role-multiple-flags': { 11: { ...officer, events: ['attendance', 'walk_ins'] } },
  'role-all-flags': { 11: { ...officer, invitations: true, members: true, events: eventFlags } },
  'role-leader': { 12: leader, 11: leader },
  'role-pending': { 12: { ...member, appointment: 'pending' } },
  'role-declined': { 12: { ...member, appointment: 'declined' } },
  'role-dismissed': { 12: { ...member, appointment: 'dismissed' } },
  'role-expired': { 12: { ...officer, membership: 'expired' } },
  'role-removed': { 12: { ...officer, membership: 'removed' } },
  'role-suspended': { 12: { ...officer, membership: 'suspended' } },
  'role-multi-club': { 12: leader, 11: { ...officer, members: true }, 13: { ...officer, events: ['attendance'] }, 14: member },
}

export function createRoleReview(scenario: string) {
  if (!Object.hasOwn(roleReviewScenarios, scenario)) return null
  const clubs = new Map(Object.entries(roleReviewScenarios[scenario]).map(([key, value]) => [Number(key), { ...value }]))
  let alternate = false
  const raw = (club: unknown) => alternate ? visitor : clubs.get(Number(String(club).slice(-4))) ?? visitor
  const set = (club: unknown, updates: Partial<Access>) => clubs.set(Number(String(club).slice(-4)), { ...raw(club), ...updates })
  const active = (club: unknown) => raw(club).membership !== 'suspended'
  const current = (club: unknown) => active(club) && raw(club).membership === 'active'
  const isLeader = (club: unknown) => current(club) && raw(club).role === 'leader'
  const isOfficer = (club: unknown) => current(club) && raw(club).role === 'officer' && raw(club).appointment === 'accepted'
  const event = (club: unknown, action: EventFlag) => isLeader(club) || (isOfficer(club) && Boolean(raw(club).events?.includes(action)))
  return { raw, set, active, current, isLeader, isOfficer, event, switchAccount: () => { alternate = !alternate },
    members: (club: unknown) => isLeader(club) || (isOfficer(club) && !!raw(club).members),
    invitations: (club: unknown) => isLeader(club) || (isOfficer(club) && !!(raw(club).invitations || raw(club).members)),
  }
}
