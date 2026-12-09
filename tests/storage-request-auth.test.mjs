// Exercise the real installed Supabase SDK with fake sessions and an in-memory
// HTTP transport. No network, real credentials, live SQL or policy changes.
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
const student = '00000000-0000-0000-0000-000000000101'
const key = 'sb_publishable_transport_test_only'
const token = nonce => [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ sub: student, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, nonce })).toString('base64url'),
  Buffer.from('fake-test-signature').toString('base64url'),
].join('.')
const requests = []
let rejectDownload = false
const client = createClient('https://campuslink-transport.invalid', key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url)
    const headers = new Headers(init?.headers)
    requests.push({ pathname: url.pathname, authorization: headers.get('Authorization'), apikey: headers.get('apikey'), signal: init?.signal, cache: init?.cache })
    if (url.pathname === '/auth/v1/user') return Response.json({ id: student, aud: 'authenticated', role: 'authenticated', email: 'test@sd.taylors.edu.my', email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() })
    if (url.pathname === '/rest/v1/rpc/club_post_image_access') return Response.json(true)
    if (url.pathname.startsWith('/storage/v1/object/club-post-images/')) {
      if (rejectDownload) return Response.json({ statusCode: '404', error: 'not_found', message: 'Object not found', code: 'NoSuchKey' }, { status: 400 })
      return new Response(new Uint8Array([137,80,78,71,13,10,26,10]), { status: 200, headers: { 'Content-Type': 'image/png' } })
    }
    throw new Error(`Unexpected mock request: ${url.pathname}`)
  } },
})
const firstToken = token(1)
assert.equal((await client.auth.setSession({ access_token: firstToken, refresh_token: 'fake-refresh' })).error, null)
const signal = new AbortController().signal
assert.equal((await client.rpc('club_post_image_access', { p_path: 'owner/image.png', p_action: 'read' })).data, true)
const firstDownload = await client.storage.from('club-post-images').download('owner/image.png', undefined, { signal, cache: 'no-store' })
assert.equal(firstDownload.error, null)
assert.equal(firstDownload.data.type, 'image/png')
assert.equal(firstDownload.data.size, 8)
const rpcRequest = requests.find(request => request.pathname.startsWith('/rest/'))
const storageRequest = requests.find(request => request.pathname.startsWith('/storage/'))
assert.equal(storageRequest.authorization, `Bearer ${firstToken}`)
assert.equal(rpcRequest.authorization, storageRequest.authorization)
assert.equal(storageRequest.apikey, key)
assert.equal(storageRequest.signal, signal)
assert.equal(storageRequest.cache, 'no-store')
assert.equal(storageRequest.pathname, '/storage/v1/object/club-post-images/owner/image.png')
// Refreshing/replacing a session must not leave a cached Storage bearer header.
const secondToken = token(2)
assert.equal((await client.auth.setSession({ access_token: secondToken, refresh_token: 'fake-refresh-2' })).error, null)
rejectDownload = true
const failure = await client.storage.from('club-post-images').download('owner/image.png')
assert.equal(failure.error.status, 400)
assert.equal(String(failure.error.statusCode), '404')
assert.equal(failure.error.code, 'NoSuchKey')
assert.equal(failure.error.message, 'Object not found')
assert.equal(requests.at(-1).authorization, `Bearer ${secondToken}`)
assert.equal((await client.rpc('club_post_image_access', { p_path: 'owner/image.png', p_action: 'read' })).data, true)
assert.equal(requests.at(-1).authorization, `Bearer ${secondToken}`)
await client.auth.stopAutoRefresh()
console.log('PASS real installed SDK: RPC/Storage share student bearer and API key; current session is used; bucket/path/cache/signal are correct; HTTP 400 with Storage 404 is preserved')
