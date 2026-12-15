import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export type Scope = 'student' | 'administrator' | 'club'
export type Thread = {
  id: string; kind: 'marketplace' | 'group' | 'club' | 'membership' | 'university'; subject: string
  name: string; context?: string; listing_status?: string; price?: number; cover_path?: string; seller?: string
  activity: string; latest?: string; unread: boolean
}
export type Message = {
  id: string; body: string | null; own: boolean; author: string; created: string; version: number; unread: boolean
  edited: boolean; author_role?: string; removed: 'deleted' | 'moderated' | null; has_quote: boolean
  quote?: { body: string | null; removed: Message['removed']; author: string }
}
export type History = { thread: Thread; messages: Message[]; first_unread: string | null; invitee?: string; can_write: boolean; can_moderate: boolean; earlier: boolean; later: boolean; meetup?:{location:string|null;instructions:string|null}|null }
export type Recipient = { id: string; name: string; student_id: string; course: string }
export type Report = { id: string; created_at: string; reason: string; explanation: string; body: string | null; kind: string }

export async function messagesRpc<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const request = supabase.rpc(name, args)
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw error
  return data as T
}

export const inbox = (scope: Scope, clubId?: string, search = '', filter = 'all', offset = 0, signal?: AbortSignal) =>
  messagesRpc<{ threads: Thread[]; unread: boolean }>('campuslink_message_inbox',
    { p_scope: scope, p_club: clubId ?? null, p_search: search, p_filter: filter, p_offset: offset }, signal)
export const openMessage = (kind: Thread['kind'], subject: string, contact?: string) =>
  messagesRpc<string>('open_campuslink_message', { p_kind: kind, p_subject: subject, p_contact: contact ?? null })

export const messageRoute = (scope: Scope, clubId?: string) =>
  scope === 'administrator' ? '/clubs/admin/messages' : scope === 'club' ? '/clubs/' + clubId + '/manage/messages' : '/messages'

export function messageChanged() {
  window.dispatchEvent(new Event('campuslink:messages-changed'))
}
export function useMessageRevision(interval = 15_000) {
  const [revision, update] = useState(0)
  useEffect(() => {
    const refresh = () => { if (!document.hidden) update(value => value + 1) }
    const timer = window.setInterval(refresh, interval)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('campuslink:messages-changed', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('campuslink:messages-changed', refresh)
    }
  }, [interval])
  return revision
}
