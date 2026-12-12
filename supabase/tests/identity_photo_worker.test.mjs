import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.argv[2]
if (!root) throw new Error('Pass the local @imagemagick/magick-wasm 0.0.47 directory.')
const library = pathToFileURL(resolve(root, 'dist/index.js')).href
const mockClient = 'data:text/javascript,' + encodeURIComponent('export const createClient = (...args) => globalThis.createFixtureClient(...args)')
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'npm:@supabase/supabase-js@2.119.0') return { url: mockClient, shortCircuit: true }
  if (specifier === 'npm:@imagemagick/magick-wasm@0.0.47') return { url: library, shortCircuit: true }
  if (specifier === 'npm:@imagemagick/magick-wasm@0.0.47/magick.wasm') {
    return { url: pathToFileURL(resolve(root, 'dist/x86/magick.wasm')).href, shortCircuit: true }
  }
  return next(specifier, context)
} })

const assetId = 'b7db83ee-43cb-459b-9014-662380421089'
let handler, state, staged, canonical, attested, workerCalls, controls
globalThis.Deno = { readFile, env: { get: key => key }, serve: fn => { handler = fn } }
globalThis.createFixtureClient = (_url, key) => key === 'SUPABASE_ANON_KEY' ? {
  auth: { getUser: async () => ({ data: { user: controls.signedIn ? { id: 'synthetic' } : null } }) },
  rpc: async (name, args) => {
    assert.equal(name, 'get_my_identity_photo_validation_state')
    assert.equal(args.p_asset_id, assetId)
    return { data: state }
  },
} : {
  storage: { from: () => ({
    download: async path => path.startsWith('staged/') ? { data: staged } : { data: canonical },
    upload: async (_path, bytes, options) => {
      assert.equal(options.upsert, false)
      if (canonical) return { error: { statusCode: '409' } }
      canonical = new Blob([bytes], { type: controls.mime })
      return {}
    },
  }) },
  rpc: async (name, args) => {
    workerCalls++
    assert.equal(args.p_asset_id, assetId)
    if (name === 'get_identity_photo_validation_job') return { data: [controls.job] }
    assert.equal(name, 'record_identity_photo_validation')
    attested = args
    return {}
  },
}

try {
  await import('../functions/validate-identity-photo/index.ts')
  const { ImageMagick, MagickColors, MagickFormat } = await import(library)
  const request = (body = { assetId }, authenticated = true) => handler(new Request('http://localhost/validate', {
    method: 'POST', headers: authenticated ? { Authorization: 'Bearer synthetic' } : {},
    body: JSON.stringify(body),
  }))
  async function fixture(mime, format, width = 512, height = 512, bucket = 'student-avatars') {
    state = 'reserved'
    canonical = attested = undefined
    workerCalls = 0
    const suffix = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[mime]
    controls = { signedIn: true, mime, job: { bucket, mime_type: mime,
      staged_path: `staged/${assetId}.${suffix}`, canonical_path: `active/${assetId}.${suffix}` } }
    staged = new Blob([ImageMagick.read(MagickColors.Blue, width, height, image => {
      image.comment = 'sensitive synthetic metadata'
      return image.write(format, bytes => Uint8Array.from(bytes))
    })], { type: mime })
    return format
  }
  const png = await fixture('image/png', MagickFormat.Png)
  assert.equal((await request(undefined, false)).status, 401)
  assert.equal((await request({ assetId: '../forged' })).status, 400)
  state = null
  assert.equal((await request()).status, 403)
  assert.equal(workerCalls, 0)
  state = 'reserved'
  assert.equal((await request()).status, 200)
  assert.equal(attested.p_accepted, true)
  assert.equal(attested.p_width, 512)
  assert.equal(attested.p_bytes, canonical.size)
  ImageMagick.read(new Uint8Array(await canonical.arrayBuffer()), png, image => {
    assert.equal(image.width, 512)
    assert.notEqual(image.comment, 'sensitive synthetic metadata')
  })
  assert.equal((await request()).status, 200, 'Compatible immutable upload retry')
  await fixture('image/jpeg', MagickFormat.Jpeg, 1600, 600, 'club-covers')
  assert.equal((await request()).status, 200)
  assert.deepEqual([attested.p_width, attested.p_height], [1600, 600])
  await fixture('image/webp', MagickFormat.WebP)
  assert.equal((await request()).status, 200)
  await fixture('image/png', MagickFormat.Png, 128, 128)
  assert.equal((await request()).status, 422)
  assert.equal(attested.p_accepted, false)
  assert.equal(canonical, undefined)
  staged = new Blob(['not an image'], { type: 'image/png' })
  assert.equal((await request()).status, 422)
  assert.equal(canonical, undefined)
  console.log('PASS trusted WASM decode, metadata stripping, supported dimensions, worker denial and immutable retries with mocked transport')
} finally {
  hooks.deregister()
  delete globalThis.Deno
  delete globalThis.createFixtureClient
}
