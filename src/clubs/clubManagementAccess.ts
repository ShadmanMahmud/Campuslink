import { clubsPageSize, getClub, getLedClubs, type Club } from './clubsApi'
import { getProposals } from './events/eventProposalsApi'
import { getMembership } from './membershipApi'
import { getOfficerAppointments, getOfficerPermissions } from './officersApi'

export type ManagementAccess = {
  club: Club
  role: 'Leader' | 'Officer'
  members: boolean
  invitationTools: boolean
  posts: boolean
  proposals: boolean
}

export async function readManagementAccess(clubId: string, userId: string, signal: AbortSignal): Promise<ManagementAccess | null> {
  const club = await getClub(clubId, signal)
  if (!club || club.id !== clubId || club.status !== 'active') return null
  const leader = club.leader_id === userId
  const [permissions, membership] = await Promise.all([
    getOfficerPermissions(clubId, signal).catch(error => { if (!leader) throw error; return null }),
    getMembership(clubId, userId, signal).catch(() => null),
  ])
  if (!leader && !permissions?.can_post && !permissions?.manage_members && !permissions?.manage_invitations) return null
  const proposals = leader || Boolean(club.leader_id && await getProposals(clubId, 'pending_concept', { limit: 1, offset: 0 }, signal)
    .then(() => true, () => false))
  return {
    club, role: leader ? 'Leader' : 'Officer',
    members: leader || permissions?.manage_members === true,
    invitationTools: permissions?.manage_invitations === true && membership?.settings?.mode === 'restricted',
    posts: leader || permissions?.can_post === true, proposals,
  }
}

async function allPages<T>(read: (page: number) => Promise<T[]>, signal: AbortSignal) {
  const collected: T[] = []
  for (let page = 0; !signal.aborted; page++) {
    const rows = await read(page)
    collected.push(...rows.slice(0, clubsPageSize))
    if (rows.length <= clubsPageSize) break
  }
  return collected
}

export async function readManagementClubs(userId: string, signal: AbortSignal) {
  const [leadership, appointments] = await Promise.allSettled([
    allPages(page => getLedClubs(userId, page, signal), signal),
    allPages(page => getOfficerAppointments(page, signal), signal),
  ])
  if (leadership.status === 'rejected' && appointments.status === 'rejected') throw leadership.reason
  const result = new Map<string, { id: string; name: string; role: ManagementAccess['role'] }>()
  if (leadership.status === 'fulfilled') for (const club of leadership.value) {
    if (club.status === 'active') result.set(club.id, { id: club.id, name: club.name, role: 'Leader' })
  }
  const officerIds = appointments.status === 'fulfilled'
    ? [...new Set(appointments.value.filter(row => row.status === 'accepted').map(row => row.club_id))].filter(id => !result.has(id)) : []
  for (let start = 0; !signal.aborted && start < officerIds.length; start += 6) {
    const candidates = await Promise.allSettled(officerIds.slice(start, start + 6).map(async id => {
      const [club, permissions] = await Promise.all([getClub(id, signal), getOfficerPermissions(id, signal)])
      if (club?.status === 'active' && (permissions.can_post || permissions.manage_invitations || permissions.manage_members)) {
        return { id, name: club.name, role: 'Officer' as const }
      }
    }))
    for (const candidate of candidates) if (candidate.status === 'fulfilled' && candidate.value) result.set(candidate.value.id, candidate.value)
  }
  return [...result.values()].sort((left, right) => left.name.localeCompare(right.name))
}
