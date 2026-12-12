export const identityPhotoSpecs = {
  student_avatar: { bucket: 'student-avatars', width: 512, height: 512, limit: 524288, target: 102400 },
  club_avatar: { bucket: 'club-avatars', width: 512, height: 512, limit: 524288, target: 102400 },
  club_cover: { bucket: 'club-covers', width: 1600, height: 600, limit: 2097152, target: 256000 },
} as const

export const identityPhotoMime = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const
export type IdentityPhotoKind = keyof typeof identityPhotoSpecs
export type IdentityPhotoMime = keyof typeof identityPhotoMime

export function isIdentityPhotoMime(value: unknown): value is IdentityPhotoMime {
  return typeof value === 'string' && Object.hasOwn(identityPhotoMime, value)
}

export const identityPhotoId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
