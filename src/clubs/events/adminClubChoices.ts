import { supabase } from '../../lib/supabase'
import { array, id, object, text, oneOf } from './contracts'

const clubChoice = object({ id: id('club'), name: text, status: oneOf('active', 'suspended', 'archived') })
// Existing club SELECT RLS grants administrators access to every lifecycle state.
// No profiles, leadership identities or client writes are requested.
export async function getAdminClubChoices(page: number, signal: AbortSignal) {
  if (!Number.isInteger(page) || page < 0 || page > 50000) throw { code: 'EVENT_INPUT' }
  const { data, error } = await supabase.from('clubs').select('id,name,status').order('name').order('id')
    .range(page * 20, page * 20 + 20).abortSignal(signal)
  if (error) throw error
  return array(clubChoice)(data)
}
