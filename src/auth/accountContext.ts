import { supabase } from '../lib/supabase'

export const governanceAccountsEnabled = import.meta.env?.VITE_GOVERNANCE_ACCOUNTS === 'true'

type Authority = 'administrator' | 'super_administrator' | 'legacy_administrator'
export type AccountContext =
  | { category: 'student'; state: 'active'; authority: 'legacy_administrator' | null; name: null }
  | { category: 'student'; state: 'suspended'; authority: null; name: null }
  | { category: 'administrative'; state: 'active'; authority: Exclude<Authority, 'legacy_administrator'>; name: string | null }
  | { category: 'administrative'; state: 'pending' | 'suspended' | 'mfa_required'; authority: null; name: string | null }
  | { category: 'unavailable'; state: 'unavailable'; authority: null; name: null }

export async function readAccountContext(signal: AbortSignal): Promise<AccountContext> {
  const { data, error } = await supabase.rpc('campuslink_account_context').abortSignal(signal)
  if (error) throw error
  if (data && typeof data === 'object') {
    const { category, state, authority, name } = data as Record<string, unknown>
    if (category === 'student' && state === 'active' && (authority === null || authority === 'legacy_administrator')) {
      return { category, state, authority, name: null }
    }
    if (category === 'student' && state === 'suspended' && authority === null) {
      return { category, state, authority, name: null }
    }
    if (category === 'administrative' && (name === null || typeof name === 'string')) {
      if (state === 'active' && (authority === 'administrator' || authority === 'super_administrator')) {
        return { category, state, authority, name }
      }
      if ((state === 'pending' || state === 'suspended' || state === 'mfa_required') && authority === null) {
        return { category, state, authority, name }
      }
    }
    if (category === 'unavailable' && state === 'unavailable' && authority === null) {
      return { category, state, authority, name: null }
    }
  }
  throw new Error('CampusLink could not verify the account type.')
}
