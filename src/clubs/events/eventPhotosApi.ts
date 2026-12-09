import { supabase } from '../../lib/supabase'
import { array, id, integer, object, oneOf, text } from './contracts'
import { rpc } from '../postsApi'
import { validatePostImages } from '../postImagesApi'
import { photoFailure } from './eventPhotoErrors'
const bucket = () => supabase.storage.from('club-event-images')
const reservationSchema = array(object({ image_id: id('image'), path: text }))
export async function uploadEventPhotoFiles(plan: string, files: File[], retainedCount: number) {
  try { await validatePostImages(files, retainedCount) } catch (cause) { throw photoFailure('validation', cause) }
  const uploaded: string[] = []
  let reservedAny = false
  try {
    for (const file of files) {
      let reservation: ReturnType<typeof reservationSchema>[number]
      try {
        const rows = reservationSchema(await rpc('reserve_club_event_image', { p_plan_id: plan, p_mime_type: file.type }))
        if (rows.length !== 1 || !rows[0].path.startsWith(`${plan}/`)) throw { code: 'EVENT_CONTRACT' }
        reservation = rows[0]; reservedAny = true
      } catch (cause) { throw photoFailure('reservation', cause) }
      try {
        // Same private-bucket upload options as the announcement implementation.
        const { data, error } = await bucket().upload(reservation.path, file, { contentType: file.type, cacheControl: '0', upsert: false })
        if (error) throw error
        if (!data || data.path !== reservation.path) throw { code: 'PHOTO_UPLOAD_RESPONSE' }
      } catch (cause) { throw photoFailure('upload', cause) }
      uploaded.push(reservation.image_id)
    }
    return uploaded
  } catch (cause) {
    let cleanupFailed = false
    if (reservedAny) { try { await cleanupEventImages(plan) } catch { cleanupFailed = true } }
    throw photoFailure('upload', cause, cleanupFailed)
  }
}
export async function cleanupEventImages(plan: string) {
  try {
    for (let n = 0; n < 10; n++) {
      const paths = await rpc<{ path: string }[]>('get_club_event_image_cleanup', { p_plan_id: plan })
      if (!paths.length) return
      const { error } = await bucket().remove(paths.map(p => p.path))
      if (error) throw error
    }
    throw { code: 'PHOTO_CLEANUP_MORE' }
  } catch (cause) {
    throw photoFailure('cleanup', cause)
  }
}

const revisionImageSchema = array(object({ image_id: id('image'), path: text, mime_type: oneOf('image/jpeg', 'image/png', 'image/webp'), position: integer }))
export async function getAdminRevisionImages(revisionId: string, signal?: AbortSignal) {
 const photos = revisionImageSchema(await rpc('get_admin_club_event_revision_images', { p_revision_id: id('revision')(revisionId) }, signal))
 if (photos.length > 5 || new Set(photos.map(p => p.image_id)).size !== photos.length || photos.some((p,n) => p.position !== n)) throw { code: 'EVENT_CONTRACT' }
 return photos
}
