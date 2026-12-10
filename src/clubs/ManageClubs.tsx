import { useCallback, useState, type FormEvent } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { Link } from 'react-router-dom'
import { CompactSearch, CompactToolbar } from '../ui/CompactControls'
import { ClubDateTime, ClubLoadError, ClubPageControls } from './ClubComponents'
import { LeadershipNominations, LeadershipHistory } from './ClubLeadership'
import { changeClubStatus, clubsPageSize, getClubStatusHistory, getManagedClubs, isMissingClubRpc, type Club, type ManagedClub } from './clubsApi'

const actions = {
  active: ['suspended', 'archived'],
  suspended: ['active', 'archived'],
  archived: [],
} satisfies Record<Club['status'], Club['status'][]>

const actionLabels = { active: 'Reactivate', suspended: 'Suspend', archived: 'Archive' }

function StatusHistory({ club }: { club: ManagedClub }) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => getClubStatusHistory(club.id, page, signal), [club.id, page])
  const result = useAsyncLoad(load, 'Could not load status history.', revision)

  return (
    <section className="clubs-management" id={`club-history-${club.id}`} aria-label={`Status history for ${club.name}`}>
      <h4>Status history</h4>
      {!result && <p role="status">Loading status history…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {result?.data && (
        <>
          {result.data.length === 0 ? <p>No status changes on this page.</p> : (
            <ol className="clubs-history">
              {result.data.slice(0, clubsPageSize).map((change) => (
                <li key={change.id}>
                  <p><strong className="clubs-transition">{change.previous_status} → {change.new_status}</strong> · <ClubDateTime value={change.changed_at} /></p>
                  <p className="clubs-description"><strong>Private audit reason</strong> {change.reason}</p>
                </li>
              ))}
            </ol>
          )}
          <ClubPageControls page={page} count={result.data.length} onPage={setPage} />
        </>
      )}
    </section>
  )
}

export default function ManageClubs({ clubId, recheckAccess }: { clubId?: string | null; recheckAccess: () => void }) {
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [revision, setRevision] = useState(0)
  const [historyId, setHistoryId] = useState('')
  const [leadershipHistoryId, setLeadershipHistoryId] = useState('')
  const [leaderClubId, setLeaderClubId] = useState<string>()
  const [pending, setPending] = useState<{ club: ManagedClub; status: Club['status'] }>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = useCallback((signal: AbortSignal) => clubId && !/^[0-9a-f-]{36}$/i.test(clubId)
    ? Promise.resolve([]) : getManagedClubs(page, signal, clubId ?? undefined, { search, status: statusFilter }), [page, clubId, search, statusFilter])
  const result = useAsyncLoad(load, 'Could not load clubs for management.', revision, search ? 250 : 0)

  function refresh({ keepLeaderOpen = false } = {}) {
    setPending(undefined)
    if (!keepLeaderOpen) setLeaderClubId(undefined)
    setRevision((value) => value + 1)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pending || saving) return
    const { club, status } = pending
    const fields = new FormData(event.currentTarget)
    const reason = String(fields.get('reason') ?? '').trim()
    const studentNotice = status === 'active' ? null : String(fields.get('studentNotice') ?? '').trim()
    setError('')
    setNotice('')
    if (!reason || reason.length > 1000) {
      setError('Enter a private audit reason of 1–1,000 characters.')
      return
    }

    if (status !== 'active') {
      if (!studentNotice || studentNotice.length > 1000) {
        setError('Enter a student-facing explanation of 1–1,000 characters.')
        return
      }
      const effect = status === 'archived'
        ? 'It will leave Explore Clubs and cannot be reactivated from this dashboard.'
        : 'It will be hidden from Explore Clubs while suspended.'
      if (!window.confirm(`${actionLabels[status]} “${club.name}”? ${effect}`)) return
    }

    setSaving(true)
    try {
      const failure = await changeClubStatus(club, status, reason, studentNotice)
      if (failure && isMissingClubRpc(failure)) {
        setError('The updated club status API is not available yet. Try again after the database update has been applied.')
        return
      }
      if (failure?.code === '42501') {
        setError('Administrator access could not be confirmed.')
        recheckAccess()
        return
      }
      if (failure?.code === 'PT409' || failure?.code === 'P0002') {
        setError(failure.code === 'PT409'
          ? 'This club’s status changed after you opened the list. Check its current status before trying again.'
          : 'This club is no longer available. The list has been refreshed.')
        refresh()
        return
      }
      if (failure) throw failure

      setNotice(`${club.name} is now ${status}.`)
      refresh()
    } catch {
      setError('Could not confirm the status change. Check the updated list before trying again.')
      refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <section id="manage-clubs" aria-label="Existing clubs">
      <div className="clubs-card-heading">
        {clubId && <Link className="clubs-secondary" to="?tab=manage-clubs">Back to Club Directory</Link>}
        {!clubId && <CompactToolbar aria-label="Club directory filters">
          <CompactSearch label="Search clubs" value={search} change={value => { setSearch(value); setPage(0); setPending(undefined) }} />
          <select aria-label="Filter club status" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(0); setPending(undefined) }}>
            <option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="archived">Archived</option>
          </select>
        </CompactToolbar>}
        <button className="clubs-secondary" type="button" onClick={() => refresh({ keepLeaderOpen: true })} disabled={!result || saving}>Refresh Clubs</button>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p className="profile-success" role="status">{notice}</p>}
      {!result && <p role="status">Loading clubs…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => refresh({ keepLeaderOpen: true })} />}
      {result?.data && (
        <>
          {result.data.length === 0 ? <p>{clubId || search || statusFilter ? 'No clubs match this selection.' : page === 0 ? 'There are no clubs to manage yet.' : 'There are no clubs on this page.'}</p> : (
            <div className="clubs-list">
              {result.data.slice(0, clubsPageSize).map((club) => (
                <article className="section-card clubs-card" key={club.id}>
                  <div className="clubs-card-heading">
                    <h4>{club.name}</h4>
                    <span className="clubs-status" data-status={club.status}>{club.status}</span>
                  </div>
                  <p>{club.leader_id ? <>Club leader <strong>{club.leaderName ?? 'Name unavailable'}</strong></> : <strong>Leadership Vacant</strong>}</p>
                  {!clubId && <Link to={`?tab=manage-clubs&club=${club.id}`}>Inspect club</Link>}
                  {!club.leadership_revision && <p>Leadership nominations will be available after the database update.</p>}
                  <div className="clubs-actions">
                    {actions[club.status].map((status) => (
                      <button
                        className="clubs-secondary"
                        type="button"
                        key={status}
                        disabled={saving}
                        onClick={() => {
                          setError('')
                          setNotice('')
                          setLeaderClubId(undefined)
                          setPending({ club, status })
                        }}
                      >
                        {actionLabels[status]}
                      </button>
                    ))}
                    <button
                      className="clubs-secondary"
                      type="button"
                      aria-expanded={historyId === club.id}
                      aria-controls={historyId === club.id ? `club-history-${club.id}` : undefined}
                      onClick={() => setHistoryId(historyId === club.id ? '' : club.id)}
                    >
                      {historyId === club.id ? 'Hide status history' : 'View status history'}
                    </button>
                    {club.leadership_revision && (
                      <button
                        className="clubs-secondary"
                        type="button"
                        disabled={saving}
                        aria-expanded={leaderClubId === club.id}
                        aria-controls={leaderClubId === club.id ? `nominate-leader-${club.id}` : undefined}
                        onClick={() => {
                          setError('')
                          setNotice('')
                          setPending(undefined)
                          setLeaderClubId(leaderClubId === club.id ? undefined : club.id)
                        }}
                      >
                        {leaderClubId === club.id ? 'Hide nominations' : club.status === 'active' ? 'Nominate Leader' : 'Leadership nominations'}
                      </button>
                    )}
                    <button
                      className="clubs-secondary"
                      type="button"
                      aria-expanded={leadershipHistoryId === club.id}
                      aria-controls={leadershipHistoryId === club.id ? `leadership-history-${club.id}` : undefined}
                      onClick={() => setLeadershipHistoryId(leadershipHistoryId === club.id ? '' : club.id)}
                    >
                      {leadershipHistoryId === club.id ? 'Hide Leadership History' : 'Leadership History'}
                    </button>
                  </div>
                  {leaderClubId === club.id && club.leadership_revision && (
                    <LeadershipNominations
                      club={club}
                      saving={saving}
                      setSaving={setSaving}
                      cancel={() => setLeaderClubId(undefined)}
                      recheckAccess={recheckAccess}
                      onSaved={(name) => {
                        setNotice(`Nomination sent to ${name}. ${club.name} will remain without a leader until the invitation is accepted.`)
                        refresh({ keepLeaderOpen: true })
                      }}
                      onCancelled={(message) => {
                        setNotice(message)
                        refresh({ keepLeaderOpen: true })
                      }}
                      onConflict={(message) => {
                        setError(message)
                        refresh({ keepLeaderOpen: true })
                      }}
                    />
                  )}
                  {pending?.club.id === club.id && (
                    <form key={pending.status} className="auth-form clubs-form clubs-management" onSubmit={submit}>
                      {pending.status !== 'active' && (
                        <label>Student-facing explanation
                          <textarea name="studentNotice" rows={3} required maxLength={1000} disabled={saving} aria-describedby="club-notice-hint" />
                          <small id="club-notice-hint">The club leader can see this explanation. Leave out private details.</small>
                        </label>
                      )}
                      <label>Private audit reason
                        <textarea name="reason" rows={3} required maxLength={1000} disabled={saving} />
                        <small>Visible only to CampusLink administrators.</small>
                      </label>
                      <div className="clubs-actions">
                        <button className="auth-button" type="submit" disabled={saving}>
                          {saving ? 'Saving…' : actionLabels[pending.status] + ' club'}
                        </button>
                        <button className="clubs-secondary" type="button" onClick={() => setPending(undefined)} disabled={saving}>Cancel</button>
                      </div>
                    </form>
                  )}
                  {historyId === club.id && <StatusHistory club={club} />}
                  {leadershipHistoryId === club.id && <LeadershipHistory club={club} />}
                </article>
              ))}
            </div>
          )}
          {!clubId && <ClubPageControls page={page} count={result.data.length} disabled={saving} onPage={(nextPage) => {
            setPending(undefined)
            setLeaderClubId(undefined)
            setPage(nextPage)
          }} />}
        </>
      )}
    </section>
  )
}
