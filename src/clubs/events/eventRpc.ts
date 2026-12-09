import { supabase } from '../../lib/supabase'
import type { Parser } from './contracts'

export type Page = { limit?: number; offset?: number }
export function pageArgs({ limit = 20, offset = 0 }: Page = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 1_000_000) throw { code: 'EVENT_INPUT' }
  return { p_limit: limit, p_offset: offset }
}
// Stateless transport: no global/private response cache and no retries of writes.
export async function eventRpc<T>(name: string, args: Record<string, unknown>, parse: Parser<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const query = supabase.rpc(name, args)
  const { data, error } = await (signal ? query.abortSignal(signal) : query)
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (error) throw error
  return parse(data)
}
export function splitPage<T>(rows: readonly T[], visibleCount: number) {
  if (!Number.isInteger(visibleCount) || visibleCount < 1 || visibleCount >= 50) throw { code: 'EVENT_INPUT' }
  return { items: rows.slice(0, visibleCount), hasMore: rows.length > visibleCount }
}
