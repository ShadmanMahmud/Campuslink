import { centeredPhotoCrop, type PhotoCrop } from './identityPhotoCrop'

const storageKey = 'campuslink.identity-photo-draft.v1'
const cacheName = 'campuslink-identity-photo-drafts-v1'
const cachePath = '/.campuslink-photo-drafts/'
const lifetime = 30 * 60_000
type Draft = { scope: string; version: number; path: string; expiresAt: number; crop: PhotoCrop; key: number[]; iv: number[]; mime: string }
let signOutRevision = 0

function photoKey(bytes: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

function readMarker(): Draft | undefined {
  try {
    const raw = sessionStorage.getItem(storageKey)
    return raw ? JSON.parse(raw) as Draft : undefined
  } catch { return undefined }
}

export function discardIdentityPhotoDraft(scope?: string) {
  if (!scope) signOutRevision++
  const marker = readMarker()
  if (!marker || (scope && marker.scope !== scope)) return
  try { sessionStorage.removeItem(storageKey) } catch { /* Browser storage may be unavailable. */ }
  if (typeof caches !== 'undefined') void caches.open(cacheName).then(cache => cache.delete(marker.path)).catch(() => undefined)
}

export async function rememberIdentityPhotoDraft(scope: string, version: number, file: File, editorIsOpen: () => boolean) {
  const revision = signOutRevision
  const expiresAt = Date.now() + lifetime
  const path = `${cachePath}${expiresAt}/${crypto.randomUUID()}`
  try {
    const cache = await caches.open(cacheName)
    const previous = readMarker()
    const key = crypto.getRandomValues(new Uint8Array(32))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await photoKey(key), await file.arrayBuffer())
    await cache.put(path, new Response(encrypted))
    if (revision !== signOutRevision || !editorIsOpen()) { await cache.delete(path); return }
    const marker: Draft = { scope, version, path, expiresAt, crop: centeredPhotoCrop, key: [...key], iv: [...iv], mime: file.type }
    try { sessionStorage.setItem(storageKey, JSON.stringify(marker)) }
    catch { await cache.delete(path); return }
    if (previous) await cache.delete(previous.path)
    const expired = (await cache.keys()).filter(request => {
      const key = new URL(request.url).pathname
      return key.startsWith(cachePath) && Number(key.slice(cachePath.length).split('/')[0]) <= Date.now()
    })
    await Promise.all(expired.map(request => cache.delete(request)))
  } catch { /* A private or full browser can still edit and upload in this page. */ }
}

export function rememberIdentityPhotoCrop(scope: string, crop: PhotoCrop) {
  const marker = readMarker()
  if (marker?.scope !== scope) return
  try { sessionStorage.setItem(storageKey, JSON.stringify({ ...marker, crop })) } catch { /* Keep the live crop. */ }
}

export async function restoreIdentityPhotoDraft(scope: string) {
  const marker = readMarker()
  if (marker?.scope !== scope) return
  const isCurrent = () => readMarker()?.path === marker.path
  const discardIfCurrent = () => { if (isCurrent()) discardIdentityPhotoDraft(scope) }
  if (!Number.isFinite(marker.expiresAt) || marker.expiresAt <= Date.now() || !Number.isSafeInteger(marker.version) || marker.version < 0) {
    discardIfCurrent()
    return
  }
  try {
    const match = await (await caches.open(cacheName)).match(marker.path)
    if (!match) { discardIfCurrent(); return }
    const image = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(marker.iv) },
      await photoKey(Uint8Array.from(marker.key)), await match.arrayBuffer())
    if (!isCurrent()) return
    if (marker.expiresAt <= Date.now()) { discardIfCurrent(); return }
    return { file: new File([image], 'photo-draft', { type: marker.mime }), crop: marker.crop, version: marker.version }
  } catch { discardIfCurrent(); return undefined }
}
