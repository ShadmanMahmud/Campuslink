import { supabase } from '../lib/supabase'

export type ClubApplication = {
  id: string
  name: string
  description: string
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn'
  submitted_at: string
  reviewed_at: string | null
  withdrawn_at: string | null
  rejection_reason: string | null
}

export type Club = {
  id: string
  name: string
  description: string
  status: 'active' | 'suspended' | 'archived'
}

export type ManagedClub = Pick<Club, 'id' | 'name' | 'status'> & {
  leader_id: string | null
  leaderName: string | null
  leadership_revision: string | null
  status_revision?: string | null
}

type ClubStatusChange = {
  id: string
  previous_status: Club['status']
  new_status: Club['status']
  administrator_id: string
  reason: string
  changed_at: string
}

export type ClubLeaderCandidate = {
  student_uuid: string
  display_name: string | null
}

type ClubLeadershipChange = {
  id: string
  previous_leader_name: string | null
  new_leader_name: string | null
  administrator_name: string | null
  reason: string
  external_authorization: string
  changed_at: string
}

type ClubInactiveNotice = {
  status: 'suspended' | 'archived'
  student_notice: string | null
  effective_at: string | null
}

export const clubsPageSize = 20
const clubFields = 'id, name, description, status'
const applicationFields = 'id, name, description, status, submitted_at, reviewed_at, withdrawn_at, rejection_reason'
const applications = () => supabase.from('club_applications')

export function isMissingClubRpc(error: { code: string }) {
  return error.code === 'PGRST202' || error.code === '42883'
}

async function getClubLeaderNames(clubIds: string[], signal: AbortSignal) {
  const names = new Map<string, string>()
  if (clubIds.length === 0) return names

  const { data, error } = await supabase.rpc('get_club_leader_names', { p_club_ids: clubIds })
    .abortSignal(signal)
  if (!error && Array.isArray(data)) {
    for (const row of data) {
      if (typeof row.leader_name === 'string' && row.leader_name.trim()) {
        names.set(row.club_id, row.leader_name.trim())
      }
    }
  }
  return names
}

export async function getClubInactiveNotice(clubId: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_inactive_notice', { p_club_id: clubId })
    .abortSignal(signal).maybeSingle()
  if (error && isMissingClubRpc(error)) return { unavailable: true } as const
  if (error) throw error
  return { unavailable: false, notice: data as ClubInactiveNotice | null } as const
}

export async function getClubsAdminStatus(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_my_clubs_admin_status').abortSignal(signal)
  if (error) throw error
  if (typeof data !== 'boolean') throw new Error('Could not verify administrator access.')
  return data
}

async function getClubsPage(filter: 'status' | 'leader_id', value: string, page: number, signal: AbortSignal, search = '') {
  const start = page * clubsPageSize
  let query = supabase.from('clubs').select(clubFields).eq(filter, value)
  if (search.trim()) query = query.ilike('name', `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`)
  const { data, error } = await query
    .order('name').order('id').range(start, start + clubsPageSize).abortSignal(signal)
  if (error) throw error
  return data as Club[]
}

export function getActiveClubs(page: number, signal: AbortSignal, search = '') {
  return getClubsPage('status', 'active', page, signal, search)
}

export function getLedClubs(userId: string, page: number, signal: AbortSignal) {
  return getClubsPage('leader_id', userId, page, signal)
}

export async function getClub(id: string, signal: AbortSignal) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null
  const { data, error } = await supabase.from('clubs').select(`${clubFields}, leader_id, created_at`)
    .eq('id', id).abortSignal(signal).maybeSingle()
  if (error) throw error
  if (!data) return null
  const club = data as Club & { leader_id: string | null; created_at: string }
  const names = await getClubLeaderNames(club.leader_id ? [club.id] : [], signal)
  return { ...club, leaderName: names.get(club.id) ?? null }
}

export async function getManagedClubs(page: number, signal: AbortSignal, clubId?: string, filters: { search?: string; status?: string } = {}): Promise<ManagedClub[]> {
  const start = page * clubsPageSize
  const read = (fields: string) => {
    let query = supabase.from('clubs').select(fields)
    if (clubId) query = query.eq('id', clubId)
    if (filters.search?.trim()) query = query.ilike('name', `%${filters.search.trim().replace(/[\\%_]/g, '\\$&')}%`)
    if (filters.status) query = query.eq('status', filters.status)
    return query.order('name').order('id').range(start, start + clubsPageSize).abortSignal(signal)
  }
  const fields = 'id, name, status, leader_id'
  let latest = await read(fields + ', leadership_revision, status_revision')
  if (latest.error?.code === '42703' || latest.error?.code === 'PGRST204') latest = await read(fields + ', leadership_revision')
  const { data, error } = latest.error?.code === '42703' || latest.error?.code === 'PGRST204' ? await read(fields) : latest
  if (error) throw error

  const clubs = data as unknown as Omit<ManagedClub, 'leaderName'>[]
  const names = await getClubLeaderNames(clubs.filter(({ leader_id }) => leader_id).map(({ id }) => id), signal)
  return clubs.map((club) => ({
    ...club,
    leadership_revision: club.leadership_revision ?? null,
    leaderName: names.get(club.id) ?? null,
  }))
}

export async function getClubStatusHistory(clubId: string, page: number, signal: AbortSignal) {
  const start = page * clubsPageSize
  const { data, error } = await supabase.from('club_status_history')
    .select('id, previous_status, new_status, administrator_id, reason, changed_at')
    .eq('club_id', clubId).order('changed_at', { ascending: false }).order('id')
    .range(start, start + clubsPageSize).abortSignal(signal)
  if (error) throw error
  return data as ClubStatusChange[]
}

export async function getClubLeadershipHistory(clubId: string, page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_leadership_history', {
    p_club_id: clubId,
    p_limit: clubsPageSize + 1,
    p_offset: page * clubsPageSize,
  }).abortSignal(signal)
  if (error) throw error
  return data as ClubLeadershipChange[]
}

export async function searchClubLeaderCandidates(search: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('search_club_leader_candidates', { p_search: search })
    .abortSignal(signal)
  if (error) throw error
  return data as ClubLeaderCandidate[]
}

export async function searchClubLeaderByStudentId(studentId: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('search_club_leader_by_student_id', { p_student_id: studentId })
    .abortSignal(signal)
  if (error) throw error
  return data as ClubLeaderCandidate[]
}

export async function nominateClubLeader(club: ManagedClub, nomineeId: string, reason: string, authorization: string) {
  if (!club.leadership_revision) throw new Error('Leadership revision unavailable')
  const { error, status } = await supabase.rpc('nominate_club_leader', {
    p_club_id: club.id,
    p_expected_revision: club.leadership_revision,
    p_nominee_id: nomineeId,
    p_reason: reason,
    p_external_authorization: authorization,
  })
  return error ? { code: error.code, status } : null
}

export async function changeClubStatus(
  club: ManagedClub,
  status: Club['status'],
  reason: string,
  studentNotice: string | null,
) {
  const { error } = await supabase.rpc('change_club_status', {
    p_club_id: club.id,
    p_expected_status: club.status,
    p_new_status: status,
    p_reason: reason,
    p_student_notice: studentNotice,
    ...(club.status_revision ? {p_expected_revision:club.status_revision} : {}),
  })
  return error
}

export async function getMyApplications(userId: string, page: number, signal: AbortSignal) {
  const start = page * clubsPageSize
  const { data, error } = await applications().select(applicationFields)
    .eq('applicant_id', userId).is('applicant_dismissed_at', null)
    .order('submitted_at', { ascending: false }).order('id')
    .range(start, start + clubsPageSize).abortSignal(signal)
  if (error) throw error
  return data as ClubApplication[]
}

export async function getPendingApplications(page: number, signal: AbortSignal, applicationId?: string, search = '') {
  const start = page * clubsPageSize
  let query = applications().select(applicationFields).eq('status', 'pending')
  if (applicationId) query = query.eq('id', applicationId)
  if (search.trim()) query = query.ilike('name', `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`)
  const { data, error } = await query.order('submitted_at').order('id').range(start, start + clubsPageSize).abortSignal(signal)
  if (error) throw error
  return data as ClubApplication[]
}

export async function submitClubApplication(name: string, description: string) {
  // Supabase supplies the applicant ID, status and timestamps.
  const { error } = await applications().insert({ name, description })
  if (error) throw error
}

export async function withdrawClubApplication(id: string) {
  const { error } = await supabase.rpc('withdraw_club_application', { p_application_id: id })
  return error
}

export async function dismissClubApplication(id: string) {
  const { error } = await supabase.rpc('dismiss_club_application', { p_application_id: id })
  return error
}

export async function reviewClubApplication(
  id: string,
  decision: 'approved' | 'rejected',
  reason: string | null,
) {
  const { error } = await supabase.rpc('review_club_application', {
    p_application_id: id,
    p_decision: decision,
    p_rejection_reason: reason,
  })
  return error
}
