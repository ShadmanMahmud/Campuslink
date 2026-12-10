import { useCallback, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ManagementRecord } from '../ui/ManagementRecord'
import useAsyncLoad from '../lib/useAsyncLoad'
import { useWorkspaceAccess } from '../workspaces/workspaceAccess'
import { ClubDateTime, ClubPageControls } from './ClubComponents'
import { clubsPageSize } from './clubsApi'
import useClubRefresh from './useClubRefresh'
import { authorizationLost } from './events/eventErrors'
import { applicationHistoryError, getApplicationHistory, type ApplicationDecision } from './clubApplicationHistoryApi'

export default function ClubApplicationHistory({ recheckAccess }: { recheckAccess: () => void }) {
  const [params] = useSearchParams()
  const selected = params.get('record')
  const context = useLocation().state
  const savedPage = Number(params.get('page'))
  const [decision, setDecision] = useState<ApplicationDecision | ''>(() => context?.decision === 'approved' || context?.decision === 'rejected' ? context.decision : '')
  const [search, setSearch] = useState(() => typeof context?.search === 'string' ? context.search.slice(0, 160) : '')
  const [page, setPage] = useState(() => Number.isInteger(savedPage) && savedPage >= 0 && savedPage <= 50_000 ? savedPage : 0)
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
    {selected ? <Link className="clubs-secondary" to="?tab=application-history">Back to Application History</Link> : <CompactToolbar className="management-toolbar" aria-label="Application history filters">
      <CompactSearch label="Search application history" value={search} change={value => { setSearch(value); setPage(0) }} />
      <select aria-label="Decision" value={decision} onChange={event => { setDecision(event.target.value as ApplicationDecision | ''); setPage(0) }}><option value="">All decisions</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select>
      <IconButton label="Refresh History" onClick={focus.refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton>
      {(search || decision) && <button className="clubs-secondary" type="button" onClick={() => { setSearch(''); setDecision(''); setPage(0) }}>Clear filters</button>}
    </CompactToolbar>}
    {!result && <p role="status">Loading application history…</p>}
    {result?.error && <p className="auth-error" role="alert">{result.error}</p>}
    {result?.data && <>
      {result.data.length === 0 && <p>{page > 0 ? 'No more reviewed applications on this page.' : search || decision ? 'No reviewed applications match these filters.' : 'No reviewed applications yet.'}</p>}
      {selected && !result.data.some(application => application.application_id === selected) && <p>This record is no longer on this page. Return to history to find it.</p>}
      <div className="management-record-list">{result.data.slice(0, clubsPageSize).filter(application => !selected || application.application_id === selected).map(application => selected ? <article className="section-card clubs-card" key={application.application_id}>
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
      </article> : <ManagementRecord key={application.application_id} heading="h2" title={application.name}
        to={`?tab=application-history&record=${application.application_id}&page=${page}`} linkState={{ search, decision }}
        meta={<>Reviewed <ClubDateTime value={application.reviewed_at} /></>}
        status={<span className="clubs-status" data-status={application.decision}>{application.decision === 'approved' ? 'Approved' : 'Rejected'}</span>} />)}</div>
      {!selected && <ClubPageControls page={page} count={result.data.length} onPage={setPage} />}
    </>}
  </section>
}
