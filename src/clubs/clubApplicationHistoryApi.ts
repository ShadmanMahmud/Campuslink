import { supabase } from '../lib/supabase'
import { array, id, invalid, nullable, object, oneOf, text, timestamp } from './events/contracts'
import { clubsPageSize } from './clubsApi'

export type ApplicationDecision = 'approved' | 'rejected'
const decisionSchema = oneOf('approved', 'rejected')
const historySchema = array(object({
  application_id: id('application'), name: text, description: text, applicant_name: text,
  submitted_at: timestamp, decision: decisionSchema, administrator_name: text,
  reviewed_at: timestamp, rejection_reason: nullable(text), club_id: nullable(id('club')), club_name: nullable(text),
}))
export type ApplicationHistoryRow = ReturnType<typeof historySchema>[number]

export async function getApplicationHistory(decision: ApplicationDecision | null, search: string, page: number, signal: AbortSignal) {
  if (!Number.isInteger(page) || page < 0 || page * clubsPageSize > 1_000_000 || search.length > 160) throw { code: '22023' }
  if (decision !== null) decisionSchema(decision)
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  const { data, error } = await supabase.rpc('get_admin_club_application_history', {
    p_decision: decision, p_search: search.trim(), p_limit: clubsPageSize + 1, p_offset: page * clubsPageSize,
  }).abortSignal(signal)
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  if (error) throw error
  const rows = historySchema(data)
  if (rows.length > clubsPageSize + 1 || new Set(rows.map(row => row.application_id)).size !== rows.length
    || rows.some(row => decision !== null && row.decision !== decision)) invalid()
  return rows
}

export function applicationHistoryError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (['42501', 'PGRST301', 'PGRST303'].includes(code)) return 'Administrator access could not be confirmed. Recheck your access before continuing.'
  if (['PGRST202', '42883'].includes(code)) return 'Application history is temporarily unavailable. Ask the project owner to verify the history service.'
  if (code === 'EVENT_CONTRACT') return 'Application history returned an unexpected response. Please refresh or contact the project owner.'
  if (code === '22023') return 'Check the search and decision filter, then refresh application history.'
  return 'Could not load application history. Please try refreshing.'
}
