import assert from 'node:assert/strict'
import test from 'node:test'
import { createProtectedFileHandler } from '../functions/protected-file/handler.mjs'

const target = { bucket: 'club-covers', path: 'active/fixture.webp' }
function send(handler, body = target, token = 'fixture-session') {
  return handler(new Request('http://localhost/protected-file', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  }))
}
const image = () => new Response('fixture bytes', { headers: { 'Content-Type': 'image/webp' } })
const allowed = async () => true

test('the same URL and token are checked for each request and responses are not cacheable', async () => {
  let permit = true
  let downloads = 0
  const handler = createProtectedFileHandler({
    authenticate: allowed,
    authorize: async () => permit,
    download: async () => { downloads++; return image() },
  })
  for (const state of [true, false, true]) {
    permit = state
    const response = await send(handler)
    assert.equal(response.status, state ? 200 : 404)
    assert.match(response.headers.get('cache-control'), /private, no-store/)
    assert.equal(response.headers.get('cdn-cache-control'), 'no-store')
    assert.equal(response.headers.get('surrogate-control'), 'no-store')
    if (state) assert.equal(await response.text(), 'fixture bytes')
    else assert.doesNotMatch(await response.text(), /fixture bytes/)
  }
  assert.equal(downloads, 2)
})

test('revocation during the upstream fetch prevents file delivery', async () => {
  let permit = true
  const handler = createProtectedFileHandler({
    authenticate: allowed,
    authorize: async () => permit,
    download: async () => { permit = false; return image() },
  })
  assert.equal((await send(handler)).status, 404)
})

test('invalid names, unknown buckets and missing credentials never fetch bytes', async () => {
  const handler = createProtectedFileHandler({
    authenticate: allowed,
    authorize: allowed,
    download: async () => assert.fail('Unexpected file fetch'),
  })
  for (const path of ['../file.png', 'root//file.png', 'dir/%2e%2e/file.png', 'dir/file?x.png', 'a'.repeat(600)]) {
    assert.equal((await send(handler, { ...target, path })).status, 400)
  }
  assert.equal((await send(handler, { ...target, bucket: 'unapproved' })).status, 400)
  assert.equal((await send(handler, target, null)).status, 401)
})

test('upstream failures, unexpected types and over-limit content fail closed', async () => {
  for (const upstream of [
    new Response('backend error', { status: 500 }),
    new Response('unexpected content', { headers: { 'Content-Type': 'text/html' } }),
    new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'image/webp' } }),
  ]) {
    const handler = createProtectedFileHandler({ authenticate: allowed, authorize: allowed, download: async () => upstream })
    assert.equal((await send(handler)).status, 503)
  }
})
