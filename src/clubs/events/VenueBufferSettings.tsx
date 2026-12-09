import { useCallback, useId, useState } from 'react'
import { eventErrorCode } from './eventErrors'
import type { EventVenue } from './eventTypes'
import { useAdminEventRead, useAdminEventWrite } from './useAdminEvent'
import { getVenueBuffers, setVenueBuffers, venueBuffersUnavailable, type VenueBufferSettings as Settings } from './venueBuffersApi'

const unavailableMessage = 'Scheduling & Turnaround is unavailable. Ask the project owner to apply and verify Migration 004 and refresh the API schema cache.'

export default function VenueBufferSettings({ userId, venue, revision, starting, saved, close }: {
  userId: string; venue: EventVenue; revision: number; starting: () => void; saved: () => void; close: () => void
}) {
  const [refresh, setRefresh] = useState(0), [conflict, setConflict] = useState(false), [unavailable, setUnavailable] = useState(false)
  const reload = () => setRefresh(value => value + 1)
  const write = useAdminEventWrite(reload)
  const load = useCallback((signal: AbortSignal) => getVenueBuffers(venue.venue_id, signal), [venue.venue_id])
  const read = useAdminEventRead(userId, load, revision + refresh)
  const settings = !write.revoked && !unavailable ? read?.data : undefined
  const description = useId()
  return <section className="venue-buffer-settings" aria-label={`Scheduling & Turnaround — ${venue.name}`}>
    <h4>Scheduling &amp; Turnaround</h4>
    <p id={description}>Preparation time reserves space before an Event starts; cleanup time reserves space after it ends. Zero means no extra time. CampusLink checks these buffers against approved bookings. University approval and independent external availability verification are still required.</p>
    <div className="clubs-actions"><button disabled={write.busy} onClick={() => { write.acknowledge(); setConflict(false); setUnavailable(false); reload() }}>Refresh settings</button><button disabled={write.busy} onClick={close}>Close settings</button></div>
    {!read && <p role="status">Loading scheduling settings…</p>}
    {read?.error && <p role="alert">{read.error}</p>}
    {(read?.data === null || unavailable) && !write.revoked && <p role="status">{unavailableMessage}</p>}
    {write.error && !unavailable && <p role="alert">{conflict ? 'The venue or its bookings have changed, or these buffers conflict with an approved booking. Refresh settings and review the current values before trying again.' : write.error} No automatic retry was made.</p>}
    {write.revoked && <p role="alert">Administrator access is no longer available.</p>}
    {settings && <>
      <p>Current settings: {settings.preparation_minutes} minutes preparation · {settings.cleanup_minutes} minutes cleanup.</p>
      {!settings.configured && <p>Using zero-minute defaults.</p>}
      {write.blocked && <p>Refresh settings before making another change. If the previous request had an uncertain outcome, check the current values before retrying.</p>}
      <BufferForm key={`${settings.venue_version}:${refresh}`} settings={settings} description={description} busy={write.busy} blocked={write.blocked} save={(preparation, cleanup, reason) => {
        setConflict(false); starting()
        void write.run(async signal => {
          if (signal.aborted) throw { code: '42501' }
          try { return await setVenueBuffers(settings.venue_id, settings.venue_version, preparation, cleanup, reason) }
          catch (cause) {
            if (!signal.aborted) {
              setConflict(eventErrorCode(cause) === 'PT409'); setUnavailable(venueBuffersUnavailable(cause))
            }
            throw cause
          }
        }, saved)
      }} />
    </>}
  </section>
}

function BufferForm({ settings, description, busy, blocked, save }: {
  settings: Settings; description: string; busy: boolean; blocked: boolean; save: (preparation: number, cleanup: number, reason: string) => void
}) {
  const [preparation, setPreparation] = useState(String(settings.preparation_minutes)), [cleanup, setCleanup] = useState(String(settings.cleanup_minutes))
  const [reason, setReason] = useState(''), [error, setError] = useState('')
  const changed = preparation === '' || cleanup === '' || Number(preparation) !== settings.preparation_minutes || Number(cleanup) !== settings.cleanup_minutes
  return <form className="auth-form venue-buffer-form" onSubmit={event => {
    event.preventDefault(); setError('')
    if (busy || blocked || !changed) return
    if (![preparation, cleanup].every(value => /^\d+$/.test(value) && Number(value) <= 1440)) { setError('Enter whole minutes from 0 to 1440 for both buffers.'); return }
    if (!reason.trim() || reason.trim().length > 2000) { setError('Provide a reason for this change (up to 2000 characters).'); return }
    if (!window.confirm('Save these scheduling buffers? They will be checked against existing approved bookings.')) return
    save(Number(preparation), Number(cleanup), reason.trim())
  }}>
    <fieldset className="venue-buffer-fields" disabled={busy || blocked} aria-describedby={description}><legend>Booking buffers</legend>
      <label>Preparation time (minutes)<input required type="number" min="0" max="1440" step="1" value={preparation} onChange={event => setPreparation(event.target.value)} /></label>
      <label>Cleanup time (minutes)<input required type="number" min="0" max="1440" step="1" value={cleanup} onChange={event => setCleanup(event.target.value)} /></label>
      <label className="venue-buffer-reason">Reason for change<textarea required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="clubs-actions"><button disabled={!changed} className="auth-button">{busy ? 'Saving settings…' : 'Save scheduling settings'}</button></div>
    </fieldset>
  </form>
}
