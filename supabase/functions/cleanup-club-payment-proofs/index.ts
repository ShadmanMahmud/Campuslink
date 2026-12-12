import { createClient } from 'npm:@supabase/supabase-js@2.119.0'

const bucket = 'club-membership-proofs'
const objectPath = /^[a-f0-9-]{36}\.(jpg|png)$/
const encoder = new TextEncoder()

async function matchesSecret(actual: string, expected: string) {
  if (!expected || !actual || actual.length > 512) return false
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
  const [left, right] = await Promise.all([digest(actual), digest(expected)])
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0) === 0
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const secret = Deno.env.get('CLUB_PAYMENT_CLEANUP_SECRET') ?? ''
  if (!await matchesSecret(request.headers.get('x-campuslink-cleanup-secret') ?? '', secret)) {
    return new Response(null, { status: 401 })
  }
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return new Response(null, { status: 503 })
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await client.rpc('get_expired_club_payment_proof_objects', { p_limit: 25 })
  if (error || !Array.isArray(data)) return new Response(null, { status: 503 })

  let completed = 0
  for (const row of data) {
    if (typeof row.proof_id !== 'string' || typeof row.path !== 'string' ||
      !objectPath.test(row.path) || !row.path.startsWith(row.proof_id + '.')) continue
    const removed = await client.storage.from(bucket).remove([row.path])
    if (removed.error) continue
    const confirmation = await client.rpc('confirm_club_payment_proof_object_deleted', { p_proof: row.proof_id })
    if (!confirmation.error && confirmation.data === true) completed++
  }
  return Response.json({ attempted: data.length, completed }, { status: completed === data.length ? 200 : 503 })
})
