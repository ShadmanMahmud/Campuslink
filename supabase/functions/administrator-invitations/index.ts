import { handleAdministratorInvitation } from './handler.mjs'

Deno.serve(request => handleAdministratorInvitation(request, {
  origin: Deno.env.get('CAMPUSLINK_ADMIN_ORIGIN'),
  apiUrl: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
}))
