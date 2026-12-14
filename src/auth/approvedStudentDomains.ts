import { supabase } from '../lib/supabase'
import { legacyStudentDomains } from './studentEmail'

export async function loadApprovedStudentDomains(signal: AbortSignal): Promise<readonly string[]> {
  const { data, error } = await supabase.rpc('campuslink_student_domains').abortSignal(signal)
  // Compatibility for an application pointed at the pre-migration database.
  if (error?.code === 'PGRST202' || error?.code === '42883') return legacyStudentDomains
  if (error || !Array.isArray(data) || !data.every(domain => typeof domain === 'string' && /^[a-z0-9.-]+$/.test(domain))) {
    throw new Error('Could not load approved student email domains.')
  }
  return data
}
