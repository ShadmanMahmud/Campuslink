import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { identityPhotoId, identityPhotoSpecs } from '../_shared/identityPhotoSpec.ts'

const buckets = new Set<string>(Object.values(identityPhotoSpecs).map(spec => spec.bucket))
const encoder = new TextEncoder()

async function matchesSecret(actual: string, expected: string) {
  if (!expected || !actual || actual.length > 512) return false
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
  const [left, right] = await Promise.all([digest(actual), digest(expected)])
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0) === 0
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const secret = Deno.env.get('IDENTITY_PHOTO_CLEANUP_SECRET') ?? ''
  if (!await matchesSecret(request.headers.get('x-campuslink-cleanup-secret') ?? '', secret)) {
    return new Response(null, { status: 401 })
  }
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return new Response(null, { status: 503 })
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8_000) }) },
  })
  const { data, error } = await client.rpc('claim_identity_photo_cleanup', { p_limit: 5 })
  if (error || !Array.isArray(data)) return new Response(null, { status: 503 })

  let completed = 0
  for (const row of data) {
    const folder = row.variant === 'staged' ? 'staged' : row.variant === 'canonical' ? 'active' : null
    if (!folder || !buckets.has(row.bucket) || !identityPhotoId.test(row.asset_id) ||
      !identityPhotoId.test(row.lease_token) || !['jpg', 'png', 'webp'].some(
        extension => row.object_path === `${folder}/${row.asset_id}.${extension}`,
      )) continue
    let removed = false
    try {
      const result = await client.storage.from(row.bucket).remove([row.object_path])
      removed = !result.error
    } catch {
      // Treat an interrupted response as retryable. The same path can be safely retried.
    }
    const result = await client.rpc('finish_identity_photo_cleanup', {
      p_asset_id: row.asset_id, p_variant: row.variant, p_lease: row.lease_token, p_removed: removed,
    })
    if (removed && !result.error) completed++
  }
  return Response.json({ attempted: data.length, completed }, { status: completed === data.length ? 200 : 503 })
})
