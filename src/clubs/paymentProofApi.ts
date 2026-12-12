import { supabase } from '../lib/supabase'

export const showClubPaymentProofs = import.meta.env?.VITE_CLUB_PAYMENT_PROOFS === 'true'
export const proofLimit = 2 * 1024 * 1024
type Status = { required: boolean; state: 'submitted' | 'accepted' | 'rejected' | null; reason: string | null }
export type Receipt = {
  proof_id: string; invitation_id: string; recipient_name: string | null
  purpose: 'join' | 'renew'; fee_myr: number; path: string; submitted_at: string
}
const bucket = 'club-membership-proofs'
const isPath = (path: string) => /^[a-f0-9-]{36}\.(jpg|png)$/.test(path)
const isReceiptImage = (image: Blob) => ['image/jpeg','image/png'].includes(image.type) && image.size > 0 && image.size <= proofLimit

export async function getProofStatus(invitationId: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_my_club_payment_proof', { p_invitation: invitationId }).abortSignal(signal)
  if (error) throw error
  return data as Status | null
}

export async function submitProof(invitationId: string, file: File) {
  if (!isReceiptImage(file)) throw new Error('Choose a JPEG or PNG receipt no larger than 2 MB.')
  const image = await createImageBitmap(file).catch(() => { throw new Error('This receipt is not a readable image.') })
  image.close()
  const { data, error } = await supabase.rpc('reserve_club_payment_proof', { p_invitation: invitationId, p_mime: file.type })
  if (error || !data || typeof data.id !== 'string' || !isPath(data.path) || data.path.split('.')[0] !== data.id) {
    throw new Error('Could not reserve this receipt. Check the invitation and try again.')
  }
  const uploaded = await supabase.storage.from(bucket).upload(data.path, file, { upsert: false, contentType: file.type, cacheControl: '0' })
  if (uploaded.error) {
    const alreadyExists = ['409','Duplicate','ResourceAlreadyExists'].includes(String(uploaded.error.statusCode ?? uploaded.error.message))
    throw new Error(alreadyExists
      ? 'A previous upload could not be confirmed. Refresh the invitation. If the receipt is still missing, try again in 15 minutes.'
      : 'Could not upload the receipt. Try again.')
  }
  const submitted = await supabase.rpc('submit_club_payment_proof', { p_invitation: invitationId, p_proof: data.id })
  if (submitted.error) throw new Error('Could not confirm submission. Refresh the invitation before trying again.')
}

export async function readProofQueue(clubId: string, page: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_club_payment_proof_queue', { p_club: clubId, p_offset: page * 20 }).abortSignal(signal)
  if (error) throw error
  return data as Receipt[]
}

export async function readProofImage(path: string, signal: AbortSignal) {
  if (!isPath(path)) throw new Error('Invalid receipt.')
  const { data, error } = await supabase.storage.from(bucket).download(path, {}, { signal, cache: 'no-store' })
  if (error || !isReceiptImage(data)) throw new Error('Could not open the receipt.')
  return data
}

export async function reviewProof(receipt: Receipt, accept: boolean, reason?: string) {
  const { error } = await supabase.rpc('review_club_payment_proof', {
    p_invitation: receipt.invitation_id, p_proof: receipt.proof_id, p_accept: accept, p_reason: reason ?? null,
  })
  if (error) throw error
}
