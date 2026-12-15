import { createClient } from '@supabase/supabase-js'
import { governanceFetch } from '../auth/studentSuspension'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.')
}

if (!supabasePublishableKey.startsWith('sb_publishable_')) {
  throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key.')
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {global:{fetch:governanceFetch}})
