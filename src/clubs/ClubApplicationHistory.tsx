import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { useWorkspaceAccess } from '../workspaces/workspaceAccess'
import { ClubDateTime, ClubPageControls } from './ClubComponents'
import { clubsPageSize } from './clubsApi'
import useClubRefresh from './useClubRefresh'
import { authorizationLost } from './events/eventErrors'
import { applicationHistoryError, getApplicationHistory, type ApplicationDecision } from './clubApplicationHistoryApi'

export default function ClubApplicationHistory({ recheckAccess }: { recheckAccess: () => void }) {
  const [decision, setDecision] = useState<ApplicationDecision | ''>('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const focus = useClubRefresh()
  const denyWorkspace = useWorkspaceAccess()?.deny
  const load = useCallback(async (signal: AbortSignal) => {
    try { return await getApplicationHistory(decision || null, search, page, signal) }
    catch (error) {
      if (!signal.aborted && authorizationLost(error)) { denyWorkspace?.(); recheckAccess() }
      throw error
    }
  }, [decision, search, page, denyWorkspace, recheckAccess])
  const result = useAsyncLoad(load, 'Could not load application history.', focus.revision, 275, applicationHistoryError)
  return <section className="club-application-history" aria-label="Application History">
    <div className="club-history-filters">
      <label>Search application history<input type="search" maxLength={160} value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} /></label>
      <label>Decision<select value={decision} onChange={event => { setDecision(event.target.value as ApplicationDecision | ''); setPage(0) }}><option value="">All reviewed applications</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label>
      <button className="clubs-secondary" type="button" onClick={focus.refresh}>Refresh History</button>
      {(search || decision) && <button className="clubs-secondary" type="button" onClick={() => { setSearch(''); setDecision(''); setPage(0) }}>Clear filters</button>}
    </div>
    <p>Newest reviews first. Previous decisions are read-only.</p>
    {!result && <p role="status">Loading application history…</p>}
    {result?.error && <p className="auth-error" role="alert">{result.error}</p>}
    {result?.data && <>
      {result.data.length === 0 && <p>{page > 0 ? 'No more reviewed applications on this page.' : search || decision ? 'No reviewed applications match these filters.' : 'No reviewed applications yet.'}</p>}
      <div className="clubs-list">{result.data.slice(0, clubsPageSize).map(application => <article className="section-card clubs-card" key={application.application_id}>
        <div className="clubs-card-heading"><h2>{application.name}</h2><span className="clubs-status" data-status={application.decision}>{application.decision === 'approved' ? 'Approved' : 'Rejected'}</span></div>
        <p className="clubs-description">{application.description}</p>
        <dl className="club-history-details">
          <div><dt>Applicant</dt><dd>{application.applicant_name.trim() || 'Name unavailable'}</dd></div>
          <div><dt>Submitted</dt><dd><ClubDateTime value={application.submitted_at} /></dd></div>
          <div><dt>Reviewed by</dt><dd>{application.administrator_name.trim() || 'Name unavailable'}</dd></div>
          <div><dt>Reviewed</dt><dd><ClubDateTime value={application.reviewed_at} /></dd></div>
        </dl>
        {application.decision === 'rejected' && <p><strong>Rejection reason:</strong> {application.rejection_reason || 'Reason unavailable'}</p>}
        {application.club_id && <p>Linked club: <Link to={`/clubs/${application.club_id}/about`}>{application.club_name?.trim() || application.name}</Link></p>}
      </article>)}</div>
      <ClubPageControls page={page} count={result.data.length} onPage={setPage} />
    </>}
  </section>
}
