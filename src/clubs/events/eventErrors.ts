import { EventPhotoError } from './eventPhotoErrors'
export function eventErrorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : ''
}
export function authorizationLost(error: unknown) { return ['42501', 'PGRST301', 'PGRST303', 'ADMIN_ACCESS_REVOKED'].includes(eventErrorCode(error)) }
export function temporaryAdminFailure(error: unknown) { return !authorizationLost(error) }
export function eventError(error: unknown) {
  if (error instanceof EventPhotoError) return error.message
  switch (eventErrorCode(error)) {
    case 'ADMIN_ACCESS_REVOKED': case '42501': return 'Your access has changed or this action is unavailable. Refresh before trying again.'
    case 'ADMIN_RECORD_UNAVAILABLE': return 'This action was denied for this record while your platform administrator role remains verified. Refresh and check the record eligibility or RPC permissions. (reference 42501)'
    case 'ADMIN_CHECK_UNAVAILABLE': return 'Administrator verification could not be refreshed. Check your connection and retry; no action was automatically repeated.'
    case 'PGRST301': case 'PGRST303': return 'Your session could not be verified. Sign in again.'
    case 'PT409': return 'The Event or its availability changed. Refresh before retrying; do not submit again until the current state is confirmed.'
    case 'PT422': return 'This action is not allowed for the current Event, club status or offered arrangements. Refresh and review the requirements.'
    case 'PGRST202': case '42883': return 'The Event API could not be found. Ask the project owner to verify the deployed RPC signature and schema cache.'
    case 'EVENT_CONTRACT': return 'The Event API returned an unexpected response. Ask the project owner to check the frontend and database contracts.'
    case '22023': case 'EVENT_INPUT': return 'Check the supplied Event details and try again.'
    default: return 'Could not confirm this request. Refresh the current state before trying again.'
  }
}
