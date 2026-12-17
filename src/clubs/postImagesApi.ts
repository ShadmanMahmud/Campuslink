import { supabase } from '../lib/supabase'
import { readProtectedFile } from '../lib/protectedFiles'
import { rpc } from './postsApi'
export type PostImage = { image_id: string; post_id: string; path: string }
export const maxImageBytes = 5 * 1024 * 1024
export const imageTypes = ['image/jpeg', 'image/png', 'image/webp']
const bucket = () => supabase.storage.from('club-post-images')
export async function validatePostImages(files: File[], currentCount: number) {
  if (files.length + currentCount > 5) throw new Error('Choose at most five images per post.')
  for (const file of files) {
    if (!imageTypes.includes(file.type) || !file.size || file.size > maxImageBytes) throw new Error('Choose JPEG, PNG or WebP images up to 5 MB each.')
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    const match = file.type === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : file.type === 'image/png' ? [137,80,78,71,13,10,26,10].every((value, index) => bytes[index] === value)
      : String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP'
    if (!match) throw new Error('An image does not match its selected file type.')
  }
}
export const getPostImages = (postId: string, signal?: AbortSignal) => rpc<PostImage[]>('get_club_post_images', { p_post_ids: [postId] }, signal)
export const hasPostImageCleanup = (clubId: string, signal?: AbortSignal) => rpc<boolean>('has_club_post_image_cleanup', { p_club_id: clubId }, signal)
export async function cleanupPostImages(clubId: string) {
  let paths = await rpc<{ path: string }[]>('get_my_club_image_cleanup', { p_club_id: clubId })
  for (let batch = 0; batch < 10 && paths.length; batch++) {
    const attempted = new Set(paths.map(item => item.path))
    const { error } = await bucket().remove([...attempted])
    if (error) throw { code: 'IMAGE_CLEANUP' }
    // Recheck actual metadata, allowing a concurrent cleanup to have removed files.
    paths = await rpc<{ path: string }[]>('get_my_club_image_cleanup', { p_club_id: clubId })
    if (paths.some(item => attempted.has(item.path))) throw { code: 'IMAGE_CLEANUP' }
  }
  // Avoid an unbounded loop if uploads keep arriving. The retry stays available.
  if (paths.length) throw { code: 'IMAGE_CLEANUP' }
}
export async function deletePostWithImages(clubId: string, postId: string) {
  await rpc('delete_club_post', { p_post_id: postId })
  try { await cleanupPostImages(clubId) } catch { throw { code: 'IMAGE_CLEANUP' } }
}
export async function savePostWithImages(fields: Record<string, unknown>, clubId: string, postId: string | undefined, files: File[], retained: PostImage[]) {
  await validatePostImages(files, retained.length)
  const staged: string[] = []
  try {
    for (const file of files) {
      const [reserved] = await rpc<{ image_id: string; path: string }[]>('reserve_club_post_image', { p_club_id: clubId, p_mime_type: file.type })
      staged.push(reserved.image_id)
      const { error } = await bucket().upload(reserved.path, file, { contentType: file.type, upsert: false, cacheControl: '0' })
      if (error) throw error
    }
    await rpc('p_comments_enabled' in fields ? (postId ? 'edit_club_announcement' : 'create_club_announcement') : (postId ? 'edit_club_post_with_images' : 'create_club_post_with_images'), { ...fields, p_image_ids: [...retained.map(image => image.image_id), ...staged] })
  } catch (failure) {
    // On an uncertain response, this RPC cannot detach committed attachments.
    if (staged.length) {
      try {
        await rpc('abandon_club_post_images', { p_club_id: clubId, p_image_ids: staged })
        await cleanupPostImages(clubId)
      } catch { throw { code: 'IMAGE_CLEANUP' } }
    }
    throw failure
  }
  try { await cleanupPostImages(clubId) } catch { return 'Post saved, but some old images could not be cleaned up. Use Clean up uploads to retry.' }
  return ''
}
export async function downloadPostImage(path: string, signal: AbortSignal) {
  let data: Blob
  try {
    data = await readProtectedFile('club-post-images', path, signal)
  } catch (error) {
    const code = error && typeof error === 'object' && 'statusCode' in error ? String(error.statusCode) : ''
    let canRead = false
    // The old Storage transport can return a 404 for a permitted post.
    if (import.meta.env?.VITE_PROTECTED_FILE_DELIVERY !== 'true' && code === '404' && !signal.aborted) {
      try {
        const result = await supabase.rpc('club_post_image_access', { p_path: path, p_action: 'read' }).abortSignal(signal)
        canRead = !result.error && result.data === true
      } catch { /* Preserve the download failure. */ }
    }
    throw new Error(/^\d{3}$/.test(code)
      ? `Image unavailable (Storage response ${code}${canRead ? '; post access confirmed' : ''})`
      : 'Image unavailable (download failed)')
  }
  if (!data || !data.size) throw new Error('Image unavailable (empty download)')
  if (!imageTypes.includes(data.type.split(';')[0].trim().toLowerCase())) throw new Error('Image unavailable (unexpected content type)')
  return data
}
