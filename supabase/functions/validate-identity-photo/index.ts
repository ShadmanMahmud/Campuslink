import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { ImageMagick, initializeImageMagick, MagickFormat, ResourceLimits } from 'npm:@imagemagick/magick-wasm@0.0.47'
import { identityPhotoId, identityPhotoMime, identityPhotoSpecs, isIdentityPhotoMime } from '../_shared/identityPhotoSpec.ts'
import { InvalidIdentityPhoto, photoHasSignature, readBoundedPhoto } from '../_shared/identityPhotoValidation.ts'

const wasm = new URL(import.meta.resolve('npm:@imagemagick/magick-wasm@0.0.47/magick.wasm'))
await initializeImageMagick(await Deno.readFile(wasm))
ResourceLimits.width = 1600n
ResourceLimits.height = 600n
ResourceLimits.listLength = 2n
ResourceLimits.memory = 32_000_000n
ResourceLimits.disk = 0n
ResourceLimits.maxProfileSize = 262_144n

const contentFormats = { 'image/jpeg': MagickFormat.Jpeg, 'image/png': MagickFormat.Png, 'image/webp': MagickFormat.WebP }
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
}
const respond = (status: number) => Response.json({ validated: status === 200 }, { status, headers })
const settings = { auth: { persistSession: false, autoRefreshToken: false } }

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return respond(405)
  const bearer = request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1]
  const url = Deno.env.get('SUPABASE_URL')
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !publicKey || !serviceKey) return respond(503)
  if (!bearer) return respond(401)
  let assetId: string
  try {
    const payload = JSON.parse(new TextDecoder().decode(await readBoundedPhoto(request.body, 1024)))
    if (typeof payload?.assetId !== 'string' || !identityPhotoId.test(payload.assetId)) return respond(400)
    assetId = payload.assetId
  } catch {
    return respond(400)
  }

  const actor = createClient(url, publicKey, { ...settings, global: { headers: { Authorization: `Bearer ${bearer}` } } })
  const { data: auth, error: authError } = await actor.auth.getUser(bearer)
  if (authError || !auth.user) return respond(401)
  const { data: state, error: stateError } = await actor.rpc('get_my_identity_photo_validation_state', { p_asset_id: assetId })
  if (stateError) return respond(503)
  if (state === 'validated') return respond(200)
  if (state !== 'reserved') return respond(403)

  const worker = createClient(url, serviceKey, settings)
  const { data: jobs, error: jobError } = await worker.rpc('get_identity_photo_validation_job', { p_asset_id: assetId })
  if (jobError) return respond(503)
  const job = jobs?.[0]
  const spec = Object.values(identityPhotoSpecs).find(entry => entry.bucket === job?.bucket)
  if (!spec || !isIdentityPhotoMime(job.mime_type)) return respond(409)
  const suffix = identityPhotoMime[job.mime_type]
  if (job.staged_path !== `staged/${assetId}.${suffix}` || job.canonical_path !== `active/${assetId}.${suffix}`) return respond(409)
  const bucket = worker.storage.from(spec.bucket)
  const { data: staged, error: downloadError } = await bucket.download(job.staged_path, {}, { cache: 'no-store' })
  if (downloadError || !staged) return respond(409)

  let canonical: Uint8Array<ArrayBuffer>
  try {
    if (staged.size > spec.limit || staged.type !== job.mime_type) throw new InvalidIdentityPhoto()
    const bytes = new Uint8Array(await staged.arrayBuffer())
    if (!photoHasSignature(bytes, job.mime_type)) throw new InvalidIdentityPhoto()
    const format = contentFormats[job.mime_type]
    canonical = ImageMagick.readCollection(bytes, format, images => {
      if (images.length !== 1) throw new InvalidIdentityPhoto()
      const [image] = images
      if (image.width !== spec.width || image.height !== spec.height) throw new InvalidIdentityPhoto()
      image.strip()
      image.quality = 80
      return image.write(format, reencoded => Uint8Array.from(reencoded))
    })
    if (canonical.length === 0 || canonical.length > spec.limit) throw new InvalidIdentityPhoto()
  } catch {
    const { error } = await worker.rpc('record_identity_photo_validation', {
      p_asset_id: assetId, p_accepted: false, p_bytes: null, p_width: null, p_height: null,
    })
    return respond(error ? 409 : 422)
  }

  const { error: uploadError } = await bucket.upload(job.canonical_path, canonical, {
    contentType: job.mime_type, upsert: false, cacheControl: '0',
  })
  if (uploadError) {
    // A previous attempt may have uploaded but lost its response. Only attest
    // if the immutable object is byte-for-byte the same validated output.
    const { data: previous, error } = await bucket.download(job.canonical_path, {}, { cache: 'no-store' })
    if (error || !previous || previous.size !== canonical.length || previous.type !== job.mime_type) return respond(503)
    const existing = new Uint8Array(await previous.arrayBuffer())
    if (existing.some((byte, index) => byte !== canonical[index])) return respond(409)
  }
  const { error: attestError } = await worker.rpc('record_identity_photo_validation', {
    p_asset_id: assetId, p_accepted: true, p_bytes: canonical.length, p_width: spec.width, p_height: spec.height,
  })
  return respond(attestError ? 409 : 200)
})
