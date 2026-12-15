import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ContextMenu } from '../ui/ContextMenu'
import { CompactPages } from '../ui/CompactControls'
import { ResultState, StatusBadge, TabNavigation } from '../ui/InteractionControls'
import { useWorkspaceAccess } from '../workspaces/workspaceAccess'
import useAsyncLoad from '../lib/useAsyncLoad'
import { messagesRpc } from '../messaging/messagingApi'
import { GovernanceDecisionForm, GovernanceReadState, GovernanceRefresh, RestrictionStatus, type DecisionInput } from '../governance/GovernanceControls'
import { appealsPath, caseStatuses, contentTypes, governanceDate, governanceLabel, governancePageSize, moderationCasesPath,
  type StudentOverview, type StudentRecord } from '../governance/governanceApi'

type Action = 'warn' | 'suspend' | 'reinstate' | 'restrict_forum' | 'lift_forum' | 'restrict_selling' | 'lift_selling'
const actions: Record<Action,string> = {
  warn: 'Issue official warning', suspend: 'Suspend account', reinstate: 'Reinstate account',
  restrict_forum: 'Restrict Forum participation', lift_forum: 'Lift Forum restriction',
  restrict_selling: 'Restrict Marketplace selling', lift_selling: 'Lift selling restriction',
}
const facts = [
  { scope: 'account', permission: 'campuslink', label: 'CampusLink access' },
  { scope: 'marketplace', permission: 'marketplace_selling', label: 'Marketplace selling' },
  { scope: 'forum', permission: 'forum_participation', label: 'Forum participation' },
] as const

export default function StudentGovernanceOverview({studentId, identity}: {studentId: string; identity: (student: StudentRecord) => ReactNode}) {
  const [view, setView] = useState<'cases' | 'decisions'>('cases')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [action, setAction] = useState<Action>()
  const [saved, setSaved] = useState('')
  const superAdministrator = useWorkspaceAccess()?.superAdministrator === true
  const load = useCallback((signal: AbortSignal) => messagesRpc<StudentOverview | null>('campuslink_admin_student_governance',
    {p_student: studentId, p_offset: page * governancePageSize}, signal), [studentId, page])
  const read = useAsyncLoad(load, 'Could not load the student governance record.', revision)
  const data = read?.data
  const refresh = () => {setAction(undefined); setRevision(value => value + 1)}
  const accountState = data?.account.account_state
  const eligible = accountState === 'verified' || accountState === 'incomplete' || accountState === 'suspended'
  const allowed = (scope: keyof StudentOverview['restrictions']) => !data?.restrictions[scope]?.protected || superAdministrator

  async function save(kind: Action, input: DecisionInput, overview: StudentOverview) {
    const common = {p_reason: input.reason, p_student_reason: input.explanation, p_expires: input.expires}
    if (kind === 'restrict_selling' || kind === 'lift_selling') {
      await messagesRpc('marketplace_selling_decision', {...common, p_seller: studentId,
        p_restrict: kind === 'restrict_selling', p_expected: overview.restrictions.marketplace?.decision ?? null, p_case: null})
    } else if (kind === 'restrict_forum' || kind === 'lift_forum') {
      await messagesRpc('decide_forum_participation', {...common, p_student: studentId,
        p_action: kind === 'restrict_forum' ? 'restrict' : 'lift', p_revision: overview.restrictions.forum?.decision ?? null, p_case: null})
    } else {
      await messagesRpc('decide_student_account', {...common, p_student: studentId, p_action: kind,
        p_expected: overview.restrictions.account?.decision ?? null})
    }
    setSaved('Decision recorded.')
  }

  return <section className="sg-content" aria-label="Student governance">
    <GovernanceReadState read={read} loading="Loading student governance…" refresh={refresh} />
    {read?.data === null && <ResultState kind="empty">This student record is unavailable.</ResultState>}
    {saved && <p className="sg-feedback" role="status">{saved}</p>}
    {data && <>
      {identity(data.account)}
      <section aria-label="Permissions and restrictions" className="sg-panel">
        <div className="sg-heading"><h2>Permissions and restrictions</h2><div className="sg-actions">
          <GovernanceRefresh label="Refresh student record" refresh={refresh} />
          {eligible && <ContextMenu label="Student governance actions" actions={([
            'warn',
            ...(allowed('account') ? [data.restrictions.account?.active ? 'reinstate' : 'suspend'] : []),
            ...(allowed('marketplace') ? [data.restrictions.marketplace?.active ? 'lift_selling' : 'restrict_selling'] : []),
            ...(allowed('forum') ? [data.restrictions.forum?.active ? 'lift_forum' : 'restrict_forum'] : []),
          ] as Action[]).map(value => ({label: actions[value], run: () => {setSaved(''); setAction(value)}}))} />}
        </div></div>
        <dl className="sg-facts">{facts.map(({scope,permission,label}) => <div key={scope}>
          <dt>{label}</dt><dd><StatusBadge state={data.permissions[permission] ? 'available' : 'unavailable'}
            tone={data.permissions[permission] ? 'success' : 'neutral'}>{data.permissions[permission] ? 'Available' : 'Unavailable'}</StatusBadge></dd>
          {data.restrictions[scope]?.active && <dd><RestrictionStatus restriction={data.restrictions[scope]} /></dd>}
          {data.restrictions[scope]?.protected && <dd><small>Protected decision</small></dd>}
        </div>)}</dl>
        {action && <GovernanceDecisionForm key={action} title={actions[action]} submitLabel={actions[action]}
          expiration={action === 'suspend' || action.startsWith('restrict_')} destructive={action === 'suspend'}
          save={input => save(action, input, data)} close={() => setAction(undefined)} refresh={refresh} />}
      </section>
      <section className="sg-content" aria-label="Student history">
        <div className="sg-heading"><h2>Student history</h2>
          <Link className="cl-button" data-variant="ghost" to={`${appealsPath}?student=${studentId}`}>Review appeals</Link>
        </div>
        <TabNavigation className="sg-tabs" aria-label="Student history sections">
          <button type="button" aria-current={view === 'cases' ? 'page' : undefined} onClick={() => {setView('cases'); setPage(0)}}>Reports & cases</button>
          <button type="button" aria-current={view === 'decisions' ? 'page' : undefined} onClick={() => {setView('decisions'); setPage(0)}}>Decisions & warnings</button>
        </TabNavigation>
        {view === 'cases' ? <>
          {data.cases.length === 0 && <ResultState kind="empty">No cases on this page.</ResultState>}
          <ul className="sg-list">{data.cases.slice(0, governancePageSize).map(item => <li className="sg-panel" key={item.id}>
            <div className="sg-heading"><h3><Link to={`${moderationCasesPath}/${item.id}`}>{item.title}</Link></h3>
              <StatusBadge state={item.finding} tone={item.finding === 'confirmed_violation' ? 'error' : item.finding === 'allegation' ? 'warning' : 'neutral'}>
                {item.finding === 'confirmed_violation' ? 'Confirmed violation' : item.finding === 'dismissed' ? 'Dismissed' : 'Allegation'}
              </StatusBadge></div>
            <small>{contentTypes[item.target_kind]} · {item.report_count} {item.report_count === 1 ? 'report' : 'reports'} · {caseStatuses[item.status]} · {governanceDate(item.updated_at)}</small>
          </li>)}</ul>
        </> : <>
          {data.decisions.length === 0 && <ResultState kind="empty">No decisions on this page.</ResultState>}
          <ol className="sg-list">{data.decisions.slice(0, governancePageSize).map(entry => <li className="sg-panel" key={entry.id} id={`student-decision-${entry.id}`}>
            <div className="sg-heading"><h3>{governanceLabel(entry.action)}</h3>{entry.protected && <StatusBadge state="protected">Protected</StatusBadge>}</div>
            <small>{governanceDate(entry.recorded_at)} · {entry.actor_name ?? 'System'} · {governanceLabel(entry.actor_authority)}</small>
            {entry.reason && <p>{entry.reason}</p>}
            <div className="sg-actions">
              {entry.investigation_id && <Link className="cl-button" data-variant="ghost" to={`${moderationCasesPath}/${entry.investigation_id}`}>Related case</Link>}
              {([['Original decision',entry.reverses_id],['Reversal decision',entry.reversed_by]] as const).map(([label,id]) =>
                id && (data.decisions.slice(0, governancePageSize).some(item => item.id === id)
                  ? <a className="cl-button" data-variant="ghost" key={id} href={`#student-decision-${id}`}>{label}</a>
                  : <small key={id}>{label} recorded in history</small>))}
            </div>
          </li>)}</ol>
        </>}
        <CompactPages label="Student history pages" page={page} more={(view === 'cases' ? data.cases : data.decisions).length > governancePageSize} change={next => {setAction(undefined); setPage(next)}} />
      </section>
    </>}
  </section>
}
