import { supabase } from '../lib/supabase'
import { clubsPageSize, type Club } from './clubsApi'

export const joinPoliciesEnabled = import.meta.env?.VITE_CLUB_JOIN_POLICIES === 'true'
export const joinPolicyLabels = {
  request_approval: 'Membership request',
  officer_approval: 'Officer invitation with Leader approval',
  leader_only: 'Leader-only invitation',
} as const
export type JoinPolicy = keyof typeof joinPolicyLabels
type JoinState = { policy: JoinPolicy | null; request_status: 'pending' | 'approved' | 'rejected' | null }
export type JoinApproval = { id: string; recipient_name: string | null; policy: JoinPolicy; created_at: string }
export type Settings = { mode: 'open' | 'restricted'; duration_months: number | null; fee_myr: number; policy?: JoinPolicy }
export type Term = { id: string; club_id: string; started_at: string; expires_at: string | null; ended_at: string | null; end_reason: string | null }
type HistoryTerm = Term & { clubs: Pick<Club, 'id' | 'name' | 'status'> & { leader_id: string | null } | null }
type DatedHistoryTerm = HistoryTerm & { as_of: string }

async function readMyTerms(clubId: string | null, page: number, history: boolean, limit: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_my_club_membership_terms', {
    p_club_id: clubId, p_history: history, p_limit: limit, p_offset: page * clubsPageSize,
  }).abortSignal(signal)
  if (error) throw error
  return data as DatedHistoryTerm[]
}

export async function getMembership(clubId: string, userId: string, signal: AbortSignal) {
  const [settings, terms, restriction, joinState] = await Promise.all([
    supabase.from('club_membership_settings').select('mode, duration_months, fee_myr').eq('club_id', clubId).abortSignal(signal).maybeSingle(),
    readMyTerms(clubId, 0, false, 1, signal),
    supabase.from('club_rejoin_restrictions').select('club_id').eq('club_id', clubId).eq('student_id', userId).abortSignal(signal).maybeSingle(),
    joinPoliciesEnabled ? supabase.rpc('get_club_join_state', { p_club_id: clubId }).abortSignal(signal) : null,
  ])
  if (settings.error || restriction.error || joinState?.error) throw new Error('Membership unavailable')
  const state = joinState?.data as JoinState | null
  return {
    settings: settings.data ? { ...settings.data, policy: state?.policy ?? undefined } as Settings : null,
    term: terms[0] ?? null, restricted: Boolean(restriction.data), requestStatus: state?.request_status ?? null,
  }
}

export async function getMyTerms(page: number, history: boolean, signal: AbortSignal) {
  const terms = await readMyTerms(null, page, history, clubsPageSize + 1, signal)
  return { terms, asOf: terms[0] ? Date.parse(terms[0].as_of) : 0 }
}

export type ClubMember = { member_uuid: string; full_name: string | null; position_label: string; joined_at?: string | null }

export async function getMemberDirectory(clubId: string, page: number, latestFirst: boolean, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_member_directory_by_join_date', {
    p_club_id: clubId, p_latest_first: latestFirst, p_limit: clubsPageSize + 1, p_offset: page * clubsPageSize,
  }).abortSignal(signal)
  if (error) throw error
  return data as ClubMember[]
}

export async function searchClubMembers(clubId: string, search: string, mode: 'name' | 'student_id', signal: AbortSignal) {
  const { data, error } = await supabase.rpc('search_club_members', {
    p_club_id: clubId, p_search: search, p_mode: mode,
  }).abortSignal(signal)
  if (error) throw error
  return data as ClubMember[]
}

export async function getRestrictions(clubId: string, page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_rejoin_restrictions_with_actor', {
    p_club_id: clubId, p_limit: clubsPageSize + 1, p_offset: page * clubsPageSize,
  }).abortSignal(signal)
  if (error) throw error
  return (data as { student_uuid: string; full_name: string | null; imposed_by_name: string | null; can_lift: boolean }[]).map(({ student_uuid, ...row }) => ({
    ...row, member_uuid: student_uuid,
  }))
}

export async function saveSettings(clubId: string, settings: Settings) {
  const { error } = await supabase.rpc(joinPoliciesEnabled ? 'set_club_join_policy' : 'set_club_membership_settings', {
    p_club_id: clubId, p_duration_months: settings.duration_months, p_fee_myr: settings.fee_myr,
    ...(joinPoliciesEnabled ? { p_policy: settings.policy ?? settings.mode } : { p_mode: settings.mode }),
  })
  if (error) throw error
}

export async function requestJoinApproval(clubId: string, recipientId?: string) {
  const { error } = await supabase.rpc('request_club_join_approval', {
    p_club_id: clubId, ...(recipientId ? { p_recipient_id: recipientId } : {}),
  })
  if (error) throw error
}

export async function getJoinApprovals(clubId: string, page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_join_approvals', {
    p_club_id: clubId, p_offset: page * 20,
  }).abortSignal(signal)
  if (error) throw error
  return data as JoinApproval[]
}

export async function decideJoinApproval(clubId: string, requestId: string, approve: boolean) {
  const { error } = await supabase.rpc('decide_club_join_approval', {
    p_club_id: clubId, p_request_id: requestId, p_approve: approve,
  })
  if (error) throw error
}

export async function membershipAction(
  action: 'join_open_club' | 'leave_club' | 'remove_club_member' | 'lift_club_rejoin_restriction',
  clubId: string,
  studentId?: string,
) {
  const { error } = await supabase.rpc(action, {
    p_club_id: clubId, ...(studentId === undefined ? {} : { p_student_id: studentId }),
  })
  if (error) throw error
}

export function membershipError(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : ''
  if (code === '42501') return 'This action is no longer permitted. Check the updated membership or club information.'
  if (code === 'PT422' || code === 'P0002') return 'The club or membership has changed. Check the updated information and try again.'
  return 'Could not confirm the change. Check the updated information before trying again.'
}
