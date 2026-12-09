import { array, boolean, integer, invalid, object, version } from './contracts'
import { eventErrorCode } from './eventErrors'
import { eventRpc } from './eventRpc'
import { venueId } from './eventTypes'

export const venueBuffersUnavailable = (error: unknown) => ['PGRST202', '42883'].includes(eventErrorCode(error))
const minutes = (value: unknown) => { const result = integer(value); return result <= 1440 ? result : invalid() }
const settingsSchema = object({ venue_id: venueId, venue_version: version, configured: boolean, preparation_minutes: minutes, cleanup_minutes: minutes })
export type VenueBufferSettings = ReturnType<typeof settingsSchema>

export async function getVenueBuffers(venue: string, signal?: AbortSignal): Promise<VenueBufferSettings | null> {
  const expected = venueId(venue)
  try {
    return await eventRpc('get_club_event_venue_buffers', { p_venue_id: expected }, value => {
      const rows = array(settingsSchema)(value)
      if (rows.length !== 1 || rows[0].venue_id !== expected) return invalid()
      if (!rows[0].configured && (rows[0].preparation_minutes !== 0 || rows[0].cleanup_minutes !== 0)) return invalid()
      return rows[0]
    }, signal)
  } catch (cause) { if (venueBuffersUnavailable(cause)) return null; throw cause }
}

export function setVenueBuffers(venue: string, expectedVersion: number, preparation: number, cleanup: number, reason: string) {
  if (![preparation, cleanup].every(value => Number.isInteger(value) && value >= 0 && value <= 1440)
    || !reason.trim() || reason.trim().length > 2000) throw { code: 'EVENT_INPUT' }
  const expected = version(expectedVersion)
  return eventRpc('set_club_event_venue_buffers', {
    p_venue_id: venueId(venue), p_expected_version: expected, p_preparation_minutes: preparation,
    p_cleanup_minutes: cleanup, p_reason: reason.trim(),
  }, value => { const next = version(value); return next > expected ? next : invalid() })
}
