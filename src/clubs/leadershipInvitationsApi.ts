import { supabase } from '../lib/supabase'
import { clubsPageSize } from './clubsApi'

export type LeadershipInvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'
export const leadershipStatusLabels: Record<LeadershipInvitationStatus, string> = {
  pending: 'Pending', accepted: 'Accepted', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired',
}

type LeadershipInvitation = {
  invitation_id: string
  club_id: string
  club_name: string
  status: LeadershipInvitationStatus
  issued_at: string
  expires_at: string
}

export type LeadershipNomination = Omit<LeadershipInvitation, 'club_id'> & {
  nominee_name: string
  administrator_name: string
  outgoing_leader_name: string
  decided_at: string | null
  reason: string
  external_authorization: string
  cancellation_reason: string | null
}

type NominationEvent = {
  event_type: 'nominated' | 'vacancy_opened' | Exclude<LeadershipInvitationStatus, 'pending'>
  actor_name: string
  recorded_at: string
}

const pagination = (page: number) => ({ p_limit: clubsPageSize + 1, p_offset: page * clubsPageSize })

export async function getLeadershipInvitations(page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_my_club_leadership_invitations', pagination(page)).abortSignal(signal)
  if (error) throw error
  return data as LeadershipInvitation[]
}

export async function getLeadershipNominations(clubId: string, page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_leadership_nominations', {
    p_club_id: clubId, ...pagination(page),
  }).abortSignal(signal)
  if (error) throw error
  return data as LeadershipNomination[]
}

export async function getNominationAudit(invitationId: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_leadership_nomination_audit', {
    p_invitation_id: invitationId,
  }).abortSignal(signal)
  if (error) throw error
  return data as NominationEvent[]
}

export async function cancelLeadershipNomination(invitationId: string, reason: string) {
  const { data, error } = await supabase.rpc('cancel_club_leadership_nomination', {
    p_invitation_id: invitationId, p_reason: reason,
  })
  if (error) throw error
  return data as LeadershipInvitationStatus
}

export async function respondToLeadershipInvitation(invitationId: string, response: 'accept' | 'decline') {
  const { data, error } = await supabase.rpc('respond_to_club_leadership_invitation', {
    p_invitation_id: invitationId, p_response: response,
  })
  if (error) throw error
  return data as LeadershipInvitationStatus
}
