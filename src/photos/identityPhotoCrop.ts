import { identityPhotoSpecs, isIdentityPhotoMime, type IdentityPhotoKind } from '../../supabase/functions/_shared/identityPhotoSpec'

export type PhotoCrop = { x: number; y: number; zoom: number }
export const centeredPhotoCrop: PhotoCrop = { x: 0, y: 0, zoom: 1 }
export const clampPhotoPosition = (value: number) => Math.max(-1, Math.min(1, value))

export async function decodeIdentityPhoto(file: File) {
  if (!isIdentityPhotoMime(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP photo under 15 MB.')
  }
  let bitmap: ImageBitmap
  // Decode with the embedded orientation so the preview and saved crop agree.
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new Error('This photo could not be opened. Try a different JPEG, PNG or WebP.') }
  if (bitmap.width * bitmap.height > 35_000_000) {
    bitmap.close()
    throw new Error('Choose a photo with smaller dimensions.')
  }
  return bitmap
}

export function photoCropBounds(image: Pick<ImageBitmap, 'width' | 'height'>, ratio: number, crop: PhotoCrop) {
  const width = Math.min(image.width, image.height * ratio) / crop.zoom
  const height = width / ratio
  return {
    width,
    height,
    left: (image.width - width) * (clampPhotoPosition(crop.x) + 1) / 2,
    top: (image.height - height) * (clampPhotoPosition(crop.y) + 1) / 2,
  }
}

export function drawIdentityPhoto(canvas: HTMLCanvasElement, bitmap: ImageBitmap, crop: PhotoCrop) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare this photo.')
  const rect = photoCropBounds(bitmap, canvas.width / canvas.height, crop)
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, rect.left, rect.top, rect.width, rect.height, 0, 0, canvas.width, canvas.height)
}

export async function encodeIdentityPhoto(bitmap: ImageBitmap, kind: IdentityPhotoKind, crop: PhotoCrop) {
  const spec = identityPhotoSpecs[kind]
  const canvas = document.createElement('canvas')
  canvas.width = spec.width
  canvas.height = spec.height
  drawIdentityPhoto(canvas, bitmap, crop)
  const encode = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
  const first = await encode('image/webp', .82)
  const mime = first?.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
  const photo = first?.type === mime && first.size <= spec.target ? first : await encode(mime, .65)
  if (!photo || photo.size > spec.limit || photo.type !== mime) throw new Error('This crop is too large. Choose another photo.')
  return photo
}
