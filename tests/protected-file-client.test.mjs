import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frontendLoader } from './helpers/frontendLoader.mjs'

test('enabled file delivery carries the current session and never falls back to Storage', async () => {
  const compile = frontendLoader({
    '/lib/supabase.ts': `export const supabase = {
      auth: { getSession: async () => ({ data: { session: { access_token: 'fixture-token' } } }) },
      storage: { from: () => { throw Error('Unexpected fallback to direct Storage') } },
    }`,
  }, {
    VITE_PROTECTED_FILE_DELIVERY: 'true',
    VITE_SUPABASE_URL: 'https://fixture.invalid',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'fixture-public-key',
  })
  const { readProtectedFile } = await import(await compile('src/lib/protectedFiles.ts'))
  const original = globalThis.fetch
  const controller = new AbortController()
  try {
    let status = 200
    globalThis.fetch = async (url, request) => {
      assert.equal(url.href, 'https://fixture.invalid/functions/v1/protected-file')
      assert.equal(request.method, 'POST')
      assert.equal(request.headers.Authorization, 'Bearer fixture-token')
      assert.equal(request.headers.apikey, 'fixture-public-key')
      assert.equal(request.cache, 'no-store')
      assert.equal(request.redirect, 'error')
      assert.equal(request.signal, controller.signal)
      assert.deepEqual(JSON.parse(request.body), { bucket: 'club-covers', path: 'active/fixture.webp' })
      return new Response(status === 200 ? 'image' : '{}', { status })
    }
    assert.equal(await (await readProtectedFile('club-covers', 'active/fixture.webp', controller.signal)).text(), 'image')
    status = 404
    await assert.rejects(readProtectedFile('club-covers', 'active/fixture.webp', controller.signal), { statusCode: '404' })
  } finally {
    globalThis.fetch = original
  }
})
