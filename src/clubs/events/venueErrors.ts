import { eventErrorCode } from './eventErrors'

// Expose a diagnostic code, never raw database messages/details or SQL text.
export function venueSaveError(error: unknown) {
  const code = eventErrorCode(error)
  const reference = /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? ` (reference ${code})` : ''
  switch (code) {
    case '42501': return `Your administrator access could not authorize this venue save. Refresh your access before retrying.${reference}`
    case 'PGRST202': case '42883': return `The venue management function is unavailable. Ask the project owner to check its deployment and API schema cache.${reference}`
    case 'PT409': return `The venue changed. Refresh the venue list before saving again.${reference}`
    case 'PT422': return `These venue settings conflict with the current approved bookings. Review the capacity and refresh.${reference}`
    case '22023': case 'EVENT_INPUT': return `Check the venue name, capacity and reason for change.${reference}`
    case '23502': case '23503': case '23514': return `A database integrity check rejected the venue save. Ask the project owner to review the Supabase error.${reference}`
    default: return `Could not confirm whether the venue was saved. Refresh the list before retrying.${reference}`
  }
}
