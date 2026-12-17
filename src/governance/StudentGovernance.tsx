import { useCallback, useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { messagesRpc } from '../messaging/messagingApi'
import useAsyncLoad from '../lib/useAsyncLoad'
import { CompactPages, CompactToolbar } from '../ui/CompactControls'
import { ActionButton, ResultState, StatusBadge, TabNavigation } from '../ui/InteractionControls'
import { GovernanceDecisionForm, GovernanceReadState, GovernanceRefresh, RestrictionStatus } from './GovernanceControls'
import { appealStatuses, caseStatuses, contentTypes, governanceDate, governanceLabel, governancePageSize,
  readStudentAppeals, readStudentGovernance, readStudentReports, type StudentGovernance as Snapshot, type Notice } from './governanceApi'

export function GovernanceNotices({restricted = false, onAppeals, checkAccount}: {
  restricted?: boolean; onAppeals: () => void; checkAccount?: () => void
}) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [appeal, setAppeal] = useState<string>()
  const [sent, setSent] = useState(false)
  const load = useCallback((signal: AbortSignal) => readStudentGovernance(page, signal), [page])
  const read = useAsyncLoad(load, 'Could not load your governance notices.', revision)
  const snapshot = read?.data
  const refresh = () => { setAppeal(undefined); setRevision(value => value + 1) }

  useEffect(() => {
    if (!snapshot || !checkAccount) return
    if (!snapshot.suspended) { checkAccount(); return }
    const expiry = snapshot.suspension?.expires
    if (!expiry) return
    const remaining = new Date(expiry).getTime() - Date.now()
    if (remaining <= 0) { checkAccount(); return }
    // Longer restrictions are covered by the normal account status checks.
    if (remaining > 2_147_483_000) return
    const timer = window.setTimeout(checkAccount, remaining + 100)
    return () => window.clearTimeout(timer)
  }, [snapshot, checkAccount])

  return <section className="sg-content" aria-label="Governance notices">
    <div className="sg-heading"><h2>{restricted ? 'Notices' : 'Official notices'}</h2>
      <GovernanceRefresh label="Refresh notices" refresh={refresh} />
    </div>
    <GovernanceReadState read={read} loading="Loading official notices…" refresh={refresh} />
    {sent && <p className="sg-feedback" role="status">Appeal submitted. <ActionButton variant="ghost" onClick={onAppeals}>View appeals</ActionButton></p>}
    {snapshot && <>
      {restricted && <section className="sg-panel" aria-label="Current restrictions">
        <h3>Current restrictions</h3>
        <dl className="sg-facts">
          <div><dt>CampusLink access</dt><dd><RestrictionStatus restriction={snapshot.suspension} /></dd></div>
          <div><dt>Marketplace selling</dt><dd><RestrictionStatus restriction={snapshot.selling} /></dd></div>
          <div><dt>Forum participation</dt><dd><RestrictionStatus restriction={snapshot.forum} /></dd></div>
        </dl>
        {snapshot.suspension?.active && !snapshot.notifications.some(notice => notice.decision_id === snapshot.suspension?.decision) &&
          <><p>{snapshot.suspension.explanation}</p><small>{snapshot.suspension.next_step}</small></>}
      </section>}
      {snapshot.notifications.length === 0 && <ResultState kind="empty">No official notices on this page.</ResultState>}
      <ul className="sg-list">{snapshot.notifications.slice(0, governancePageSize).map(notice => <li key={notice.decision_id} className="sg-panel">
        <NoticeDetails notice={notice} snapshot={snapshot} />
        {appeal === notice.decision_id && notice.can_appeal ? <GovernanceDecisionForm key={notice.decision_id}
          title="Appeal this decision" submitLabel="Submit appeal" confidential={false} publicLabel="Supporting evidence note (optional)"
          close={() => setAppeal(undefined)} refresh={refresh} save={async ({reason, explanation}) => {
            await messagesRpc('submit_student_appeal', {p_decision: notice.decision_id, p_explanation: reason, p_evidence_note: explanation})
            setSent(true)
          }} /> : notice.can_appeal ? <ActionButton variant="ghost" onClick={() => {setSent(false); setAppeal(notice.decision_id)}}>Submit an appeal</ActionButton> :
          notice.appeal_id ? <ActionButton variant="ghost" onClick={onAppeals}>View appeal history</ActionButton> : null}
      </li>)}</ul>
      <CompactPages label="Notice pages" page={page} more={snapshot.notifications.length > governancePageSize}
        change={next => {setPage(next); setAppeal(undefined)}} />
    </>}
  </section>
}

function NoticeDetails({notice, snapshot}: {notice: Notice; snapshot: Snapshot}) {
  const scope = notice.scope === 'account' ? snapshot.suspension : notice.scope === 'marketplace_selling' ? snapshot.selling :
    notice.scope === 'forums' ? snapshot.forum : null
  const current = scope?.decision === notice.decision_id
  const affectsRestriction = ['student_suspended','selling_restricted','participation_restricted'].includes(notice.action)
  const active = current && scope.active
  const status = active ? 'In effect' : affectsRestriction ? 'No longer in effect' : notice.can_appeal ? 'Appeal available' : 'Recorded decision'
  const content = notice.affected_content
  return <>
    <div className="sg-heading"><h3>{governanceLabel(notice.action)}</h3><div className="sg-actions">
      <StatusBadge state={status} tone={active ? 'warning' : 'neutral'}>{status}</StatusBadge>
      {notice.appeal_id && <StatusBadge state="appeal-filed">Appeal filed</StatusBadge>}</div>
    </div>
    <small><time dateTime={notice.issued_at}>{governanceDate(notice.issued_at)}</time>
      {notice.expires_at ? ` · Until ${governanceDate(notice.expires_at)}` : affectsRestriction ? ' · Indefinite' : ''}</small>
    {content && <p><strong>{content.kind === 'listing' ? 'Listing' : content.kind === 'thread' ? 'Forum thread' : 'Forum reply'}</strong> · {
      content.kind === 'reply' ? content.label.replace(/^Reply: /,'') : content.label}</p>}
    <p>{notice.explanation}</p>
    <small>{notice.next_step}</small>
  </>
}

export function MyGovernanceReports() {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => readStudentReports(page, signal), [page])
  const read = useAsyncLoad(load, 'Could not load your reports.', revision)
  const refresh = () => setRevision(value => value + 1)
  return <section className="sg-content" aria-label="My Reports">
    <div className="sg-heading"><h2>My Reports</h2><GovernanceRefresh label="Refresh my reports" refresh={refresh} /></div>
    <GovernanceReadState read={read} loading="Loading your reports…" refresh={refresh} />
    {read?.data?.length === 0 && <ResultState kind="empty">No submitted reports on this page.</ResultState>}
    <ul className="sg-list">{read?.data?.slice(0, governancePageSize).map(row => <li className="sg-panel" key={row.id}>
      <div className="sg-heading"><h3>{contentTypes[row.content_type]}</h3>
        <StatusBadge state={row.status} tone={row.status === 'under_review' || row.status === 'awaiting_review' ? 'warning' : undefined}>
          {row.status === 'awaiting_review' ? 'Awaiting review' : caseStatuses[row.status]}</StatusBadge></div>
      <p>{row.reason}</p><small>Submitted <time dateTime={row.submitted_at}>{governanceDate(row.submitted_at)}</time></small>
    </li>)}</ul>
    {read?.data && <CompactPages label="My report pages" page={page} more={read.data.length > governancePageSize} change={setPage} />}
  </section>
}

export function MyGovernanceAppeals() {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => readStudentAppeals(page, signal), [page])
  const read = useAsyncLoad(load, 'Could not load your appeals.', revision)
  const refresh = () => setRevision(value => value + 1)
  return <section className="sg-content" aria-label="My appeals">
    <div className="sg-heading"><h2>My Appeals</h2><GovernanceRefresh label="Refresh my appeals" refresh={refresh} /></div>
    <GovernanceReadState read={read} loading="Loading your appeals…" refresh={refresh} />
    {read?.data?.length === 0 && <ResultState kind="empty">No submitted appeals on this page.</ResultState>}
    <ul className="sg-list">{read?.data?.slice(0, governancePageSize).map(row => <li className="sg-panel" key={row.id}>
      <div className="sg-heading"><h3>{governanceLabel(row.action)}</h3><AppealStatusBadge status={row.status} /></div>
      <small>Submitted <time dateTime={row.submitted_at}>{governanceDate(row.submitted_at)}</time></small>
      <p>{row.explanation}</p>
      {row.evidence_note && <p><strong>Supporting note</strong> · {row.evidence_note}</p>}
      {row.outcome && <p><strong>Outcome</strong> · {row.outcome}</p>}
    </li>)}</ul>
    {read?.data && <CompactPages label="My appeal pages" page={page} more={read.data.length > governancePageSize} change={setPage} />}
  </section>
}

export function AppealStatusBadge({status}: {status: keyof typeof appealStatuses}) {
  return <StatusBadge state={status} tone={status === 'submitted' || status === 'under_review' ? 'warning' : status === 'denied' ? 'error' : undefined}>
    {appealStatuses[status]}
  </StatusBadge>
}

export function RestrictedStudent({refresh, logout, loggingOut, logoutError}: {
  refresh: () => void; logout: () => void; loggingOut: boolean; logoutError: string
}) {
  const [view, setView] = useState<'notices' | 'appeals'>('notices')
  return <main className="container sg-restricted sg-content">
    <header className="sg-heading"><div><h1>Account suspended</h1><p>Review your restrictions, official notices and appeals.</p></div>
      <CompactToolbar aria-label="Account status and sign-out controls" className="sg-actions">
        <GovernanceRefresh label="Refresh account status" refresh={refresh} />
        <ActionButton variant="ghost" pending={loggingOut} pendingLabel="Signing out…" onClick={logout}><LogOut size={16} aria-hidden="true" />Log out</ActionButton>
      </CompactToolbar>
    </header>
    {logoutError && <ResultState kind="error">{logoutError}</ResultState>}
    <TabNavigation className="sg-tabs" aria-label="Restricted account sections">
      <button type="button" aria-current={view === 'notices' ? 'page' : undefined} onClick={() => setView('notices')}>Notices</button>
      <button type="button" aria-current={view === 'appeals' ? 'page' : undefined} onClick={() => setView('appeals')}>My Appeals</button>
    </TabNavigation>
    {view === 'notices' ? <GovernanceNotices restricted checkAccount={refresh} onAppeals={() => setView('appeals')} /> : <MyGovernanceAppeals />}
  </main>
}
