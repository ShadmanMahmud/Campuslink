import { useCallback } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { messagesRpc, useMessageRevision } from '../messaging/messagingApi'

type Summary = { club_id: string; member_count: number; mode: 'restricted'|'open'|null; fee_myr: number|null; duration_months: number|null; active_member: boolean; representative: boolean; group_unread: boolean }

export const clubSummaries = (clubs: string[], signal: AbortSignal) => clubs.length ?
  messagesRpc<Summary[]>('campuslink_club_summaries',{p_clubs:clubs},signal) : Promise.resolve([])

export function clubJoiningLabel(summary: Summary) {
  return summary.mode==='open'?'Open membership':summary.mode==='restricted'?'By invitation':'Membership not configured'
}

export function useClubCommunication(clubId: string) {
  const revision=useMessageRevision(25_000)
  const load=useCallback((signal:AbortSignal)=>clubSummaries([clubId],signal),[clubId])
  return useAsyncLoad(load,'Club communication unavailable.',revision,0,undefined,true,false)?.data?.[0]
}

export function useClubMemberNavigation(clubId:string) {
  return useClubCommunication(clubId)?.active_member === true
}
