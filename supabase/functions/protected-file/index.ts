import { createProtectedFileHandler } from './handler.mjs'

const root = Deno.env.get('SUPABASE_URL')
const publicKey = Deno.env.get('SUPABASE_ANON_KEY')
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
if (!root || !publicKey || !serviceKey) throw new Error('Protected file delivery is not configured')

function request(path: string, key: string, token: string, init?: RequestInit) {
  return fetch(new URL(path, root), {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
}

Deno.serve(createProtectedFileHandler({
  async authenticate(token: string) {
    const response = await request('/auth/v1/user', publicKey, token)
    if (response.status >= 500) throw new Error('Auth unavailable')
    const ok = response.ok
    await response.body?.cancel()
    return ok
  },
  async authorize(token: string, { bucket, path }: {bucket: string; path: string}) {
    const response = await request('/rest/v1/rpc/can_deliver_protected_file', publicKey, token, {
      method: 'POST',
      body: JSON.stringify({ p_bucket: bucket, p_path: path }),
    })
    if (response.ok) return await response.json() === true
    await response.body?.cancel()
    if (response.status === 401 || response.status === 403) return false
    throw new Error('File authorization unavailable')
  },
  download({ bucket, path }: {bucket: string; path: string}) {
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    const nonce = crypto.randomUUID()
    return request(`/storage/v1/object/authenticated/${bucket}/${encoded}?cacheNonce=${nonce}`, serviceKey, serviceKey)
  },
}))
