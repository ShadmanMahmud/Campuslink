import { supabase } from '../lib/supabase'
import { clubsPageSize } from './clubsApi'

export type OfficerPermissions = { manage_invitations: boolean; manage_members: boolean; can_post: boolean }
export type OfficerAppointment = {
  appointment_id: string; club_id: string; club_name: string; title: string
  status: 'pending' | 'accepted' | 'declined' | 'dismissed'
  manage_invitations: boolean; manage_members: boolean; appointed_at: string
}
export type ManagedOfficer = Omit<OfficerAppointment, 'club_id' | 'club_name'> & {
  student_uuid: string; full_name: string | null; eligible_now: boolean
}
export type DirectoryRole = 'leader' | 'officer' | 'member'
export type RoleMember = {
  member_uuid: string; full_name: string | null; position_label: string; role_kind: DirectoryRole
  joined_at: string | null; manage_invitations: boolean | null; manage_members: boolean | null
  can_post: boolean | null; can_remove: boolean
}
export type OfficerCandidate = { member_uuid: string; full_name: string | null; position_label: string; ambiguous_name: boolean }
const pagination = (page: number) => ({ p_limit: clubsPageSize + 1, p_offset: page * clubsPageSize })

export async function getOfficerPermissions(clubId: string, signal?: AbortSignal) {
  const query = supabase.rpc('get_my_club_officer_permissions', { p_club_id: clubId })
  const { data, error } = await (signal ? query.abortSignal(signal) : query).single()
  if (error) throw error
  return data as OfficerPermissions
}
export function permissionDescription(invites: boolean, members: boolean) {
  return ['Public, Club-only and Officer-only posts', ...(invites || members ? ['Manage Invitations'] : []),
    ...(members ? ['Manage Members'] : [])].join(' · ')
}

export async function requireOfficerPermission(clubId: string, permission: 'manage_members' | 'manage_invitations') {
  const permissions = await getOfficerPermissions(clubId)
  if (!permissions[permission]) throw { code: '42501' }
}

export async function getOfficerAppointments(page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_my_club_officer_appointments', pagination(page)).abortSignal(signal)
  if (error) throw error
  return data as OfficerAppointment[]
}
export async function getManagedOfficers(clubId: string, status: 'pending' | 'accepted', page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_officer_management_by_status', {
    p_club_id: clubId, p_status: status, ...pagination(page),
  }).abortSignal(signal)
  if (error) throw error
  return data as ManagedOfficer[]
}

export function officerReadError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  const reference = /^[A-Z0-9]{5,8}$/.test(code) ? ` (reference ${code})` : ''
  if (code === '42702') return 'The officer read function has an ambiguous SQL column. The project owner must apply the officer management read correction.' + reference
  if (code === '42501') return 'Officer management access was denied. Check the signed-in account, current club leadership and club status.' + reference
  if (code === 'PGRST202' || code === '42883') return 'The requested officer read API could not be found. Verify the applied migration and PostgREST schema cache.' + reference
  if (code === 'PGRST301' || code === 'PGRST303') return 'Your session could not be verified. Sign in again.' + reference
  return 'Could not load officer information. Check the connection and review this error with the project owner.' + reference
}
export async function searchOfficerCandidates(clubId: string, search: string, mode: 'name' | 'student_id', signal: AbortSignal) {
  const { data, error } = await supabase.rpc('search_club_officer_candidates', {
    p_club_id: clubId, p_search: search, p_mode: mode,
  }).abortSignal(signal)
  if (error) throw error
  return data as OfficerCandidate[]
}
export async function getRoleDirectory(clubId: string, role: DirectoryRole, latest: boolean, page: number, memberId: string | null, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_member_role_directory', {
    p_club_id: clubId, p_role: role, p_latest_first: latest, ...pagination(page), p_member_id: memberId,
  }).abortSignal(signal)
  if (error) throw error
  return data as RoleMember[]
}
export async function appointOfficer(clubId: string, studentId: string, title: string, permissions: Pick<OfficerPermissions, 'manage_invitations' | 'manage_members'>) {
  const { error } = await supabase.rpc('appoint_club_officer', {
    p_club_id: clubId, p_student_id: studentId, p_title: title,
    p_manage_invitations: permissions.manage_invitations, p_manage_members: permissions.manage_members,
  })
  if (error) throw error
}
export async function updateOfficer(clubId: string, appointmentId: string, manageInvitations: boolean, manageMembers: boolean) {
  const { error } = await supabase.rpc('set_club_officer_permissions', {
    p_club_id: clubId, p_appointment_id: appointmentId,
    p_manage_invitations: manageInvitations, p_manage_members: manageMembers,
  })
  if (error) throw error
}
export async function dismissOfficer(clubId: string, appointmentId: string) {
  const { error } = await supabase.rpc('dismiss_club_officer', { p_club_id: clubId, p_appointment_id: appointmentId })
  if (error) throw error
}
export async function respondToOfficer(appointmentId: string, response: 'accept' | 'decline') {
  const { data, error } = await supabase.rpc('respond_to_club_officer_appointment', {
    p_appointment_id: appointmentId, p_response: response,
  })
  if (error) throw error
  return data as OfficerAppointment['status']
}
