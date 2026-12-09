export type EventPhotoStage = 'preparation' | 'validation' | 'reservation' | 'upload' | 'save' | 'metadata' | 'download' | 'cleanup'
const labels: Record<EventPhotoStage, string> = {
  preparation: 'Event photo preparation', validation: 'Event photo validation',
  reservation: 'Event photo reservation (reserve_club_event_image)', upload: 'Event photo Storage upload',
  save: 'Event arrangements/photo saving', metadata: 'Uploaded image metadata verification during saving',
  download: 'Authenticated Event image download', cleanup: 'Unused Event image cleanup',
}
const field = (value: unknown, key: string) => value && typeof value === 'object' && key in value ? (value as Record<string, unknown>)[key] : undefined
const status = (value: unknown) => /^[1-5][0-9]{2}$/.test(String(value)) ? Number(value) : undefined
export class EventPhotoError extends Error {
  readonly code: string
  readonly httpStatus?: number
  readonly storageStatus?: number
  readonly photoStage: EventPhotoStage
  readonly cleanupFailed: boolean
  constructor(photoStage: EventPhotoStage, failure: unknown, cleanupFailed = false) {
    const raw = field(failure, 'code')
    // Never render raw server messages, SQL details, object paths or headers.
    const code = typeof raw === 'string' && /^(?:[A-Za-z][A-Za-z0-9_]{1,47}|[0-9A-Z]{5})$/.test(raw) ? raw : ''
    const http = status(field(failure, 'status') ?? field(failure, 'httpStatus')), storage = status(field(failure, 'statusCode') ?? field(failure, 'storageStatus'))
    const reference = [code && `code ${code}`, http && `HTTP ${http}`, storage && `Storage ${storage}`].filter(Boolean).join(', ')
    let hint = 'Refresh and check the current state before retrying. No automatic retry was made.'
    if (photoStage === 'validation') hint = 'Choose at most five valid JPEG, PNG or WebP images, up to 5 MB each.'
    if (photoStage === 'reservation' && ['PGRST202', '42883'].includes(code)) hint = 'Verify the reservation RPC signature, EXECUTE permission and PostgREST schema cache.'
    if (photoStage === 'upload') hint = 'The binary upload was not confirmed. Check the authenticated Storage request and its error reference.'
    if (photoStage === 'metadata') hint = 'Storage upload may have succeeded, but attachment was not confirmed. Check uploaded-object metadata and the refreshed draft.'
    if (photoStage === 'save') hint += ' Uploaded files may remain private and unused; reopen the draft to retry cleanup.'
    if (photoStage === 'download') hint = 'Check the authenticated download request; upload success does not prove read access.'
    super(`${labels[photoStage]} failed${reference ? ` (${reference})` : ''}. ${hint}${cleanupFailed ? ' Cleanup also could not be confirmed; use Clean up unused Event images after refreshing.' : ''}`)
    this.name = 'EventPhotoError'; this.code = code; this.httpStatus = http; this.storageStatus = storage
    this.photoStage = photoStage; this.cleanupFailed = cleanupFailed
  }
}
export function photoFailure(stage: EventPhotoStage, failure: unknown, cleanupFailed = false): EventPhotoError {
  if (failure instanceof EventPhotoError && !cleanupFailed) return failure
  return new EventPhotoError(failure instanceof EventPhotoError ? failure.photoStage : stage, failure, cleanupFailed)
}
export function photoSaveFailure(failure: unknown) {
  // This fixed database message identifies metadata validation without
  // disclosing arbitrary backend error text to students.
  const metadata = field(failure, 'code') === 'PT422' && field(failure, 'message') === 'An image upload could not be verified.'
  return photoFailure(metadata ? 'metadata' : 'save', failure)
}
export const photoPreparationError = (failure: unknown) => photoFailure('preparation', failure).message
