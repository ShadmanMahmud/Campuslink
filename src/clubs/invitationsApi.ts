import { supabase } from '../lib/supabase'
import { clubsPageSize, type ClubLeaderCandidate } from './clubsApi'

export type InviteMode = 'name' | 'student_id'
export type InvitePurpose = 'join' | 'renew'
export type InviteCandidate = ClubLeaderCandidate & { restricted: boolean; ambiguous_name: boolean }
export type InvitationEligibility = {
  membership_status: 'not_eligible' | 'pending' | 'scheduled' | 'current' | 'expired' | 'not_a_member'
  purpose: InvitePurpose | null
}
export type PendingInvitation = {
  invitation_id: string
  recipient_name: string | null
  purpose: InvitePurpose
  duration_months: number
  issuer_name: string | null
  can_cancel: boolean
  expires_at: string
  milliseconds_until_expiry: number
}
export type Invitation = {
  id: string
  club_id: string
  purpose: InvitePurpose
  duration_months: number
  fee_myr: number
  issued_at: string
  expires_at: string
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'
  clubs: { name: string; status: string } | null
}

export async function getInvitations(userId: string, page: number, signal: AbortSignal) {
  const start = page * clubsPageSize
  const { data, error } = await supabase.from('club_membership_invitations')
    .select('id, club_id, purpose, duration_months, fee_myr, issued_at, expires_at, status, clubs(name, status)')
    .eq('recipient_id', userId).order('issued_at', { ascending: false }).order('id')
    .range(start, start + clubsPageSize).abortSignal(signal)
  if (error) throw error
  const invitations = data as unknown as Invitation[]
  const visibleInvitations = invitations.slice(0, clubsPageSize)
  const acceptedIds = visibleInvitations.filter((row) => row.status === 'accepted').map((row) => row.id)
  const terms = new Map<string, { started_at: string; expires_at: string | null }>()
  if (acceptedIds.length) {
    const { data } = await supabase.from('club_membership_terms')
      .select('source_invitation_id, started_at, expires_at').eq('student_id', userId)
      .in('source_invitation_id', acceptedIds).abortSignal(signal)
    for (const row of data ?? []) terms.set(row.source_invitation_id, row)
  }

  return { invitations, terms, asOf: Date.now() }
}

export async function searchInviteCandidates(clubId: string, search: string, mode: InviteMode, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('search_club_invite_candidates_with_restrictions', {
    p_club_id: clubId, p_search: search, p_mode: mode,
  }).abortSignal(signal)
  if (error) throw error
  return data as InviteCandidate[]
}

export async function issueInvitation(clubId: string, recipientId: string, purpose: InvitePurpose, renewalMonths: number | null) {
  const { error } = await supabase.rpc('issue_club_membership_invitation', {
    p_club_id: clubId, p_recipient_id: recipientId, p_purpose: purpose, p_renewal_months: renewalMonths,
  })
  if (error) throw error
}

export async function getInvitationEligibility(clubId: string, recipientId: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_invitation_eligibility', {
    p_club_id: clubId, p_recipient_id: recipientId,
  }).abortSignal(signal).single()
  if (error) throw error
  return data as InvitationEligibility
}

export async function getPendingInvitations(clubId: string, page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_pending_invitation_offers_with_issuer', {
    p_club_id: clubId, p_limit: clubsPageSize + 1, p_offset: page * clubsPageSize,
  }).abortSignal(signal)
  if (error) throw error
  return data as PendingInvitation[]
}

export async function cancelInvitation(invitationId: string, reason: string) {
  const { data, error } = await supabase.rpc('cancel_club_membership_invitation', {
    p_invitation_id: invitationId, p_reason: reason,
  })
  if (error) throw error
  return data as 'cancelled' | 'expired'
}

export async function respondToInvitation(id: string, response: 'accept' | 'decline') {
  const { data, error } = await supabase.rpc('respond_to_club_membership_invitation', {
    p_invitation_id: id, p_response: response,
  }).single()
  if (error) throw error
  return data as { invitation_status: 'accepted' | 'declined' | 'expired'; already_accepted: boolean }
}

export function offeredTerms(months: number, fee: number) {
  const duration = months === 1 ? 'month' : 'months'
  const price = Number(fee) ? 'RM ' + Number(fee).toFixed(2) : 'Free'
  return months + ' ' + duration + ' · ' + price
}
