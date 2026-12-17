import { useCallback, useState } from 'react'
import { ArrowLeft, Filter } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { messagesRpc } from '../messaging/messagingApi'
import useAsyncLoad from '../lib/useAsyncLoad'
import { CompactPages, CompactToolbar } from '../ui/CompactControls'
import { ContextMenu } from '../ui/ContextMenu'
import { ResultState, StatusBadge } from '../ui/InteractionControls'
import { useWorkspaceAccess } from '../workspaces/workspaceAccess'
import { GovernanceDecisionForm, GovernanceReadState, GovernanceRefresh } from '../governance/GovernanceControls'
import { AppealStatusBadge } from '../governance/StudentGovernance'
import { appealStatuses, governanceDate, governanceLabel, governancePageSize, moderationCasesPath,
  type AdministratorAppeal, type AppealAction, type AppealStatus } from '../governance/governanceApi'

const actionLabels: Record<AppealAction,string> = {
  review: 'Start preliminary review', accept: 'Accept appeal', deny: 'Deny appeal', supersede: 'Close as superseded',
}

export default function AdministratorAppeals() {
  const [params, setParams] = useSearchParams()
  const [revision, setRevision] = useState(0)
  const [saved, setSaved] = useState(false)
  const [edit, setEdit] = useState<{id: string; action: AppealAction}>()
  const superAdministrator = useWorkspaceAccess()?.superAdministrator === true
  const rawStudent = params.get('student') ?? ''
  const student = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(rawStudent) ? rawStudent : null
  const filter = params.get('status') ?? ''
  const status = Object.hasOwn(appealStatuses, filter) ? filter as AppealStatus : null
  const rawPage = Number(params.get('page') ?? 0)
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 33333) : 0
  const load = useCallback((signal: AbortSignal) => messagesRpc<AdministratorAppeal[]>('campuslink_admin_student_appeals',
    {p_student: student, p_status: status, p_offset: page * governancePageSize}, signal), [student, status, page])
  const read = useAsyncLoad(load, 'Could not load administrator appeals.', revision)
  const refresh = () => {setEdit(undefined); setRevision(value => value + 1)}

  function change(key: string, value: string) {
    setEdit(undefined)
    setSaved(false)
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (key !== 'page') next.delete('page')
      if (value) next.set(key,value)
      else next.delete(key)
      return next
    })
  }

  return <section className="sg-content sg-admin-appeals" aria-label="Administrator appeal review">
    <Link className="cl-button" data-variant="ghost" to={moderationCasesPath}><ArrowLeft size={16} aria-hidden="true" />Cases</Link>
    <header className="sg-heading"><h1>Student Appeals</h1><CompactToolbar aria-label="Appeal controls">
      <ContextMenu label="Filter appeal status" triggerIcon={<Filter size={17} aria-hidden="true" />}
        actions={[['','All statuses'],...Object.entries(appealStatuses)].map(([value,label]) =>
          ({label,checked: value === (status ?? ''), run: () => change('status',value)}))} />
      <GovernanceRefresh label="Refresh appeals" refresh={refresh} />
    </CompactToolbar></header>
    {student && <div className="sg-actions"><Link to={`/clubs/admin/students/${student}`}>Selected student</Link>
      <button type="button" className="cl-button" data-variant="ghost" onClick={() => change('student','')}>Show all students</button></div>}
    <GovernanceReadState read={read} loading="Loading appeals…" refresh={refresh} />
    {saved && <p className="sg-feedback" role="status">Appeal decision recorded.</p>}
    {read?.data?.length === 0 && <ResultState kind="empty">No appeals match these filters.</ResultState>}
    <ul className="sg-list">{read?.data?.slice(0, governancePageSize).map(row => {
      const available: AppealAction[] = []
      if (row.status === 'submitted') available.push('review')
      if ((row.status === 'submitted' || row.status === 'under_review') && (!row.protected || superAdministrator)) {
        if (row.eligible) available.push('accept','deny')
        else available.push('supersede')
      }
      const editing = edit?.id === row.id && available.includes(edit.action) ? edit.action : undefined
      return <li key={row.id} className="sg-panel">
        <div className="sg-heading"><h2>{governanceLabel(row.action)}</h2><div className="sg-actions"><AppealStatusBadge status={row.status} />
          {available.length > 0 && <ContextMenu label={`Actions for ${row.student_name ?? 'student'} appeal`} actions={available.map(action =>
            ({label: actionLabels[action],run: () => {setSaved(false); setEdit({id: row.id,action})}}))} />}</div></div>
        <div className="sg-actions sg-appeal-links"><Link to={`/clubs/admin/students/${row.student}`}>{row.student_name ?? 'Student record'}</Link>
          {row.case && <Link to={`${moderationCasesPath}/${row.case}`}>Original case</Link>}</div>
        <small>Submitted {governanceDate(row.submitted_at)}{row.decision_actor && ` · Original decision by ${row.decision_actor}`}</small>
        {row.original && <details>
          <summary>Original decision details</summary>
          <small>{governanceDate(row.original.recorded_at)} · {governanceLabel(row.original.authority)}
            {row.original.expires_at && ` · Expires ${governanceDate(row.original.expires_at)}`}</small>
          <p>{row.original.student_explanation}</p>
          <div className="sg-actions sg-appeal-links">
            {row.original.listing && <Link to={`/clubs/admin/marketplace/${row.original.listing}`}>Affected listing</Link>}
            {row.original.question && <Link to={`/clubs/admin/academic-forums/question/${row.original.question}`}>Affected discussion</Link>}
          </div>
          <small>Decision reference {row.decision}</small>
        </details>}
        {row.protected && <p><StatusBadge state="protected" tone="warning">Super Administrator adjudication required</StatusBadge></p>}
        {!row.eligible && (row.status === 'submitted' || row.status === 'under_review') && <p>The original decision is no longer eligible for reversal.</p>}
        <p>{row.explanation}</p>
        {row.evidence_note && <p><strong>Supporting note</strong> · {row.evidence_note}</p>}
        {row.evidence_report && row.case && <small>A related report was supplied. Review it under case evidence.</small>}
        {row.student_outcome && <p><strong>Student-facing outcome</strong> · {row.student_outcome}</p>}
        {editing && <GovernanceDecisionForm key={editing} title={actionLabels[editing]} submitLabel={actionLabels[editing]}
          publicLabel={editing === 'review' ? null : 'Student-facing outcome'} destructive={editing === 'deny'}
          close={() => setEdit(undefined)} refresh={refresh} save={async ({reason,explanation}) => {
            await messagesRpc('decide_student_appeal', {p_appeal: row.id, p_revision: row.revision, p_action: editing,
              p_reason: reason, p_student_outcome: editing === 'review' ? null : explanation})
            setSaved(true)
          }} />}
      </li>
    })}</ul>
    {read?.data && <CompactPages label="Administrator appeal pages" page={page} more={read.data.length > governancePageSize}
      change={next => change('page',next ? String(next) : '')} />}
  </section>
}
