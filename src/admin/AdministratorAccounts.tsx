import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import useAsyncLoad from '../lib/useAsyncLoad'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ContextMenu, type ContextAction } from '../ui/ContextMenu'
import { ActionButton, ResultState, StatusBadge } from '../ui/InteractionControls'
import { Toast } from '../ui/Toast'
import './administratorAccounts.css'

type State = 'active' | 'pending' | 'expired' | 'revoked' | 'suspended'
const states: State[] = ['active', 'pending', 'expired', 'revoked', 'suspended']
const labels = { invite: 'Invite administrator', resend: 'Resend invitation', revoke: 'Revoke invitation', suspend: 'Suspend account', reactivate: 'Reactivate account', history: 'Account history' }
type Record = { id: string; name: string; email: string; authority: 'administrator' | 'super_administrator'; status: State; delivery: string; expires_at: string }
type AuditRow = { id: string; action: string; actor_name: string; actor_authority: string; reason: string | null; recorded_at: string }
type Command = { kind: 'invite' } | { kind: Exclude<keyof typeof labels,'invite'>; record: Record }
const pageSize = 20
const countStates = ['active', 'pending', 'suspended'] as const
type Counts = { [State in typeof countStates[number]]: number }

async function getCounts(signal: AbortSignal): Promise<Counts> {
  const { data, error } = await supabase.rpc('campuslink_admin_account_counts').abortSignal(signal)
  if (error || !data || !countStates.every(state => Number.isSafeInteger(data[state]) && data[state]>=0)) {
    throw error ?? new Error('Invalid administrator totals')
  }
  return data
}

function when(value: string) {
  const time = new Date(value)
  return Number.isFinite(time.getTime()) ? time.toLocaleString() : 'Unavailable'
}
function formatLabel(value: string) {
  const label = value.replaceAll('_', ' ')
  return label[0]?.toUpperCase() + label.slice(1)
}

async function getAccounts(search: string, status: State | '', page: number, signal: AbortSignal): Promise<Record[]> {
  const { data, error } = await supabase.rpc('campuslink_admin_accounts', {
    p_search: search.trim().slice(0,120), p_status: status || null, p_offset: page * pageSize,
  }).abortSignal(signal)
  if (error || !Array.isArray(data)) throw error ?? new Error('Invalid response')
  return data
}

function AccountHistory({ record }: { record: Record }) {
  const [cursor, setCursor] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [earlier, setEarlier] = useState<AuditRow[]>([])
  const load = useCallback(async (signal: AbortSignal) => {
    const { data, error } = await supabase.rpc('campuslink_admin_account_history', {
      p_id: record.id, p_before: cursor ?? null,
    }).abortSignal(signal)
    if (error || !Array.isArray(data)) throw error ?? new Error('Invalid response')
    return data as AuditRow[]
  }, [cursor, record.id])
  const history = useAsyncLoad(load, 'Could not load account history.', retry)
  const current = history?.data?.slice(0,pageSize) ?? []
  const rows = [...earlier,...current]
  return <>
    <p>{record.email} · {formatLabel(record.status)}</p>
    {!history && <ResultState kind="loading">Loading account history…</ResultState>}
    {history?.error && <ResultState kind="error" retry={() => setRetry(value => value + 1)}>{history.error}</ResultState>}
    {history?.data && !rows.length && <ResultState kind="empty">No administrator actions have been recorded.</ResultState>}
    {rows.length > 0 && <ol className="administrator-account-history">{rows.map(row => <li key={row.id}>
      <strong>{formatLabel(row.action)}</strong><span>{row.actor_name} · {formatLabel(row.actor_authority)}</span>
      <time dateTime={row.recorded_at}>{when(row.recorded_at)}</time>{row.reason && <p>{row.reason}</p>}
    </li>)}</ol>}
    {(history?.data?.length ?? 0) > pageSize && <ActionButton onClick={() => {
      setEarlier(rows)
      setCursor(current.at(-1)?.id)
    }}>Load earlier actions</ActionButton>}
  </>
}

function AccountDialog({ command, close, saved }: { command: Command; close: () => void; saved: (message: string) => void }) {
  const heading = useId(), nameLabel = useId(), emailLabel = useId(), reasonLabel = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const held = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (held.current || command.kind === 'history') return
    const fields = new FormData(event.currentTarget)
    held.current = true
    setBusy(true)
    setError('')
    try {
      if (command.kind === 'invite' || command.kind === 'resend') {
        const body = command.kind === 'invite'
          ? { action: 'invite', email: String(fields.get('email') ?? '').trim(), name: String(fields.get('name') ?? '').trim() }
          : { action: 'resend', id: command.record.id }
        const { error: failure } = await supabase.functions.invoke('administrator-invitations', { body })
        if (failure) {
          const response = 'context' in failure && failure.context instanceof Response ? failure.context : undefined
          const issue = await response?.json().catch(() => null)
          setError(typeof issue?.error === 'string' ? issue.error : 'Could not send the invitation. Refresh before retrying.')
          return
        }
        saved('Invitation sent.')
      } else {
        const { error: failure } = await supabase.rpc('campuslink_admin_account_action', {
          p_id: command.record.id, p_action: command.kind, p_reason: String(fields.get('reason') ?? '').trim(),
        })
        if (failure) {
          setError(failure.code === 'PT409' ? 'The account changed. Refresh and try again.' : 'Could not update the administrator account.')
          return
        }
        saved(command.kind === 'revoke' ? 'Invitation revoked.' : command.kind === 'suspend' ? 'Administrator suspended.' : 'Administrator reactivated.')
      }
    } catch { setError('Could not confirm the request. Refresh before retrying.') }
    finally { held.current = false; setBusy(false) }
  }
  return <dialog className="administrator-account-dialog" ref={dialog} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <header className="cl-toolbar">
      <h2 id={heading}>{command.kind === 'history' ? command.record.name : labels[command.kind]}</h2>
      <IconButton label="Close dialog" disabled={busy} onClick={close}><X size={18} aria-hidden="true" /></IconButton>
    </header>
    {command.kind === 'history' ? <AccountHistory record={command.record} />
      : <form onSubmit={submit} className="student-auth-form">
        {command.kind === 'invite' ? <>
          <div className="student-auth-field"><label htmlFor={nameLabel}>Full name</label>
            <input id={nameLabel} name="name" autoComplete="name" required maxLength={120} disabled={busy} />
          </div>
          <div className="student-auth-field"><label htmlFor={emailLabel}>Email address</label>
            <input id={emailLabel} name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} />
          </div>
        </> : <>
          <p>{command.record.name} · {command.record.email}</p>
          {command.kind === 'resend' ? <p>The latest invitation replaces the previous link.</p>
            : <div className="student-auth-field"><label htmlFor={reasonLabel}>Reason</label>
              <textarea id={reasonLabel} name="reason" required maxLength={500} rows={3} disabled={busy} />
            </div>}
          {command.kind === 'suspend' && <p>Administrative access ends immediately, including open sessions.</p>}
          {command.kind === 'reactivate' && <p>The administrator must sign in again.</p>}
        </>}
        {error && <ResultState kind="error">{error}</ResultState>}
        <CompactToolbar aria-label="Invitation or account actions">
          <ActionButton type="submit" variant={command.kind === 'revoke' || command.kind === 'suspend' ? 'destructive' : 'primary'} pending={busy}>{labels[command.kind]}</ActionButton>
          <ActionButton variant="ghost" onClick={close} disabled={busy}>Cancel</ActionButton>
        </CompactToolbar>
      </form>}
  </dialog>
}

export default function AdministratorAccounts() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<State | ''>('')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [command, setCommand] = useState<Command>()
  const [notice, setNotice] = useState('')
  const load = useCallback((signal: AbortSignal) => getAccounts(search,status,page,signal), [search,status,page])
  const accounts = useAsyncLoad(load, 'Could not load administrator accounts.', revision, 160)
  const totals = useAsyncLoad(getCounts, 'Could not load administrator totals.', revision)
  const refresh = () => setRevision(value => value + 1)

  function actions(record: Record): ContextAction[] {
    const options: ContextAction[] = [{ label: 'View account history', run: () => setCommand({ kind: 'history', record }) }]
    if (record.authority === 'super_administrator') return options
    if (record.status === 'pending' || record.status === 'expired') {
      options.push({ label: labels.resend, run: () => setCommand({ kind: 'resend', record }) },
        { label: labels.revoke, destructive: true, run: () => setCommand({ kind: 'revoke', record }) })
    }
    if (record.status === 'active') options.push({ label: labels.suspend, destructive: true, run: () => setCommand({ kind: 'suspend', record }) })
    if (record.status === 'suspended') options.push({ label: labels.reactivate, run: () => setCommand({ kind: 'reactivate', record }) })
    return options
  }

  return <main className="container administrator-accounts">
    <header className="administrator-accounts-heading">
      <h1>Administrators</h1>
      <ActionButton variant="primary" onClick={() => setCommand({ kind: 'invite' })}><Plus size={16} aria-hidden="true" />Invite administrator</ActionButton>
    </header>
    <dl className="administrator-account-totals" aria-label="All administrator accounts">
      {countStates.map(state => <div key={state}><dt>{formatLabel(state)}</dt><dd>{totals?.data?.[state] ?? '—'}</dd></div>)}
    </dl>
    {totals?.error && <ResultState kind="error" retry={refresh}>{totals.error}</ResultState>}
    <CompactToolbar aria-label="Administrator filters">
      <CompactSearch label="Search administrators" value={search} change={value => { setSearch(value); setPage(0) }} />
      <select aria-label="Status filter" value={status} onChange={event => { setStatus(event.target.value as State | ''); setPage(0) }}>
        <option value="">All statuses</option>
        {states.map(value => <option key={value} value={value}>{formatLabel(value)}</option>)}
      </select>
      <IconButton label="Refresh administrators" onClick={refresh}><RefreshCw size={16} aria-hidden="true" /></IconButton>
    </CompactToolbar>
    {!accounts && <ResultState kind="loading">Loading administrators…</ResultState>}
    {accounts?.error && <ResultState kind="error" retry={refresh}>{accounts.error}</ResultState>}
    {accounts?.data && !accounts.data.length && <ResultState kind="empty">No administrators match these filters.</ResultState>}
    {!!accounts?.data?.length && <ul className="administrator-account-list">{accounts.data.slice(0,pageSize).map(record => <li key={record.id} className="clubs-card administrator-account-record">
      <div><strong>{record.name}</strong><span>{record.email}</span></div>
      <div><StatusBadge state={record.status} tone={record.status === 'active' ? 'success' : record.status === 'pending' ? 'warning' : 'neutral'}>{formatLabel(record.status)}</StatusBadge><span>{formatLabel(record.authority)}</span></div>
      <div className="administrator-account-expiry">{record.status === 'pending' || record.status === 'expired' ? <>
        <time dateTime={record.expires_at}>{when(record.expires_at)}</time>
        {record.delivery === 'failed' && <span role="status">Delivery unconfirmed</span>}
      </> : null}</div>
      <ContextMenu label={'Actions for ' + record.name} actions={actions(record)} />
    </li>)}</ul>}
    <CompactPages page={page} more={(accounts?.data?.length ?? 0) > pageSize} busy={!accounts} change={setPage} />
    {command && <AccountDialog command={command} close={() => { setCommand(undefined); refresh() }}
      saved={message => { setCommand(undefined); refresh(); setNotice(message) }} />}
    {notice && <Toast message={notice} dismiss={() => setNotice('')} />}
  </main>
}
