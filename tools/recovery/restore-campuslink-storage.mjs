// Run only against an isolated, unlinked Supabase stack after database replay.
import { createHash } from 'node:crypto'
import { access, readFile, realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const [sourceManifest, restoreWorkspace] = process.argv.slice(2)
const protectedRoot = /^[a-z]:[\\/]CampusLink-Recovery[\\/]/i
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const bucketName = /^[a-z0-9_-]+$/i
const objectKey = /^[a-z\d_.-]+(?:\/[a-z\d_.-]+)*$/i
class RecoveryError extends Error {}
const fail = message => { throw new RecoveryError(message) }

async function restore() {
  if (!sourceManifest || !restoreWorkspace) fail('Supply the protected source manifest and disposable workspace.')
  const source = await realpath(resolve(sourceManifest))
  const target = await realpath(resolve(restoreWorkspace))
  const insideDrill = /^\/tmp\/campuslink-recovery-drill\//.test(source) && target === '/tmp/campuslink-recovery-drill'
  if (!insideDrill && (!protectedRoot.test(source) || !protectedRoot.test(target))) fail('Recovery paths must be protected.')
  if (await access(join(target, 'supabase', '.temp', 'project-ref')).then(() => true, () => false)) {
    fail('The target is linked to a hosted project.')
  }
  const config = insideDrill ? JSON.parse(await readFile(join(target, 'local-status.json'), 'utf8')) : null
  const base = new URL(insideDrill ? config.INTERNAL_API_URL : process.env.CAMPUSLINK_RESTORE_URL ?? '')
  const expectedHost = insideDrill ? /^supabase_kong_drill-[0-9]{8}-[0-9]{2}$/.test(base.hostname) : base.hostname === '127.0.0.1'
  if (base.protocol !== 'http:' || !expectedHost || !base.port || base.pathname !== '/' || base.search ||
    base.hash || base.username || base.password) fail('The restore gateway must be a loopback-only HTTP endpoint.')
  const serviceKey = config?.SERVICE_ROLE_KEY ?? process.env.CAMPUSLINK_RESTORE_SERVICE_KEY
  const anonKey = config?.ANON_KEY ?? process.env.CAMPUSLINK_RESTORE_ANON_KEY
  if (!serviceKey || !anonKey) fail('Disposable local keys are required in the process environment.')

  const manifest = JSON.parse(await readFile(source, 'utf8'))
  if (!Array.isArray(manifest.Buckets) || !Array.isArray(manifest.Objects)) fail('Invalid Storage recovery inventory.')
  const api = async (path, key, token = key, payload) => {
    const response = await fetch(new URL(path, base), {
      method: payload === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
    if (!response.ok) {
      const surface = path.startsWith('/auth/v1/admin') ? 'Auth administration'
        : path.startsWith('/auth/v1/verify') ? 'local sign-in' : 'Storage configuration'
      fail(surface + ' returned HTTP ' + response.status + '.')
    }
    return response.status === 204 ? null : response.json()
  }
  const owners = new Map()
  const names = new Set()
  for (const bucket of manifest.Buckets) {
    if (!bucketName.test(bucket.id) || names.has(bucket.id) || bucket.name !== bucket.id || bucket.type !== 'STANDARD' ||
      bucket.versioning_status !== 'DISABLED' || bucket.lifecycle_configuration != null || bucket.owner != null || bucket.owner_id != null) {
      fail('A bucket requires a different supported restoration method.')
    }
    names.add(bucket.id)
  }
  const paths = new Set()
  for (const row of manifest.Objects) {
    const { Source: item, File: file, SHA256: hash } = row
    const targetKey = item.bucket_id + '/' + item.name
    if (!names.has(item.bucket_id) || !objectKey.test(item.name) || item.name.split('/').some(part => part === '.' || part === '..') ||
      paths.has(targetKey) || !/^\d{8}\.bin$/.test(file) || !/^[a-f\d]{64}$/i.test(hash)) fail('A Storage entry is invalid.')
    paths.add(targetKey)
    const owner = item.owner_id ?? item.owner
    if (owner == null) continue
    if (!uuid.test(owner) || (item.owner && item.owner.toLowerCase() !== owner.toLowerCase())) fail('Ambiguous original owner.')
    if (owners.has(owner)) continue
    const found = await api('/auth/v1/admin/users/' + owner, serviceKey)
    if (found.id !== owner || !found.email) fail('An original owner is missing from the restored Auth data.')
    const link = await api('/auth/v1/admin/generate_link', serviceKey, serviceKey, { type: 'magiclink', email: found.email })
    if (!link.hashed_token) fail('A local original-owner session could not be prepared.')
    const verified = await api('/auth/v1/verify', anonKey, anonKey, { token_hash: link.hashed_token, type: 'email' })
    if (verified.user?.id !== owner || !verified.access_token) fail('The local Storage session did not match the original owner.')
    owners.set(owner, verified.access_token)
  }

  try {
    for (const bucket of manifest.Buckets) {
      await api('/storage/v1/bucket', serviceKey, serviceKey, {
        id: bucket.id, name: bucket.name, public: bucket.public,
        file_size_limit: bucket.file_size_limit ?? undefined, allowed_mime_types: bucket.allowed_mime_types ?? undefined,
      })
    }
    for (const row of manifest.Objects) {
      const { Source: item, File: file, SHA256: hash } = row
      const bytes = await readFile(join(dirname(source), 'objects', file))
      if (bytes.length !== Number(item.byte_size) || createHash('sha256').update(bytes).digest('hex') !== hash.toLowerCase()) {
        fail('A protected object does not match the source manifest.')
      }
      const owner = item.owner_id ?? item.owner
      const uploader = owner == null ? serviceKey : owners.get(owner)
      const path = [item.bucket_id, ...item.name.split('/')].map(encodeURIComponent).join('/')
      const uploaded = await fetch(new URL('/storage/v1/object/' + path, base), {
        method: 'POST', redirect: 'error', body: bytes, signal: AbortSignal.timeout(20_000),
        headers: { apikey: owner == null ? serviceKey : anonKey, Authorization: 'Bearer ' + uploader,
          'content-type': item.mime_type, 'cache-control': item.cache_control ?? 'max-age=0', 'x-upsert': 'false' },
      })
      if (!uploaded.ok) fail('Storage rejected a replay with HTTP ' + uploaded.status + '.')
      const restored = await fetch(new URL('/storage/v1/object/authenticated/' + path, base), {
        redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'cache-control': 'no-store' },
      })
      if (!restored.ok || createHash('sha256').update(Buffer.from(await restored.arrayBuffer())).digest('hex') !== hash.toLowerCase()) {
        fail('Restored bytes did not match the source checksum.')
      }
    }
    console.log('Restored ' + manifest.Objects.length + ' objects using ' + owners.size + ' original-owner local sessions.')
  } finally {
    await Promise.allSettled([...owners.values()].map(token => api('/auth/v1/logout?scope=local', anonKey, token, {})))
  }
}

restore().catch(error => {
  console.error(error instanceof RecoveryError ? error.message : 'Disposable Storage replay failed.')
  process.exitCode = 1
})
