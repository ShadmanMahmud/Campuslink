import type { IdentityPhotoMime } from './identityPhotoSpec.ts'

export function photoHasSignature(bytes: Uint8Array, mime: IdentityPhotoMime) {
  const matches = (offset: number, signature: number[]) =>
    signature.every((value, index) => bytes[offset + index] === value)
  if (mime === 'image/jpeg') return matches(0, [255, 216, 255])
  if (mime === 'image/png') return matches(0, [137, 80, 78, 71, 13, 10, 26, 10])
  return matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80])
}

export class InvalidIdentityPhoto extends Error {}

export async function readBoundedPhoto(source: ReadableStream<Uint8Array> | null, limit: number) {
  if (!source) throw new InvalidIdentityPhoto()
  const reader = source.getReader()
  const buffer = new Uint8Array(limit)
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value.byteLength > limit - size) {
        await reader.cancel().catch(() => {})
        throw new InvalidIdentityPhoto()
      }
      buffer.set(value, size)
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  return buffer.slice(0, size)
}
