import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, Filter, LockKeyhole, RefreshCw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ActionButton, ResultState, StatusBadge } from '../ui/InteractionControls'
import { ManagementRecord } from '../ui/ManagementRecord'
import useAsyncLoad from '../lib/useAsyncLoad'
import { messagesRpc } from '../messaging/messagingApi'
import './admin-inspection.css'

type Entry = {
  id: string; module: string; action: string; entity_type: string; entity_id: string
  actor_name: string | null; actor_authority: string; recorded_at: string; reason: string | null
  before: Record<string, unknown>; after: Record<string, unknown>; protected: boolean; legacy?: boolean
  reverses_id: string | null; reversal_id: string | null
  page_offset: number
  entity_name?: string | null; history_type?: string; history_id?: string
}
type FilterOptions = {actors:{value:string;label:string}[]; authorities:string[]; modules:string[]; actions:string[]; entityTypes:string[]}
const size = 30
const filters = [
  ['actor','Administrator','text'], ['authority','Historical authority','text'],
  ['module','Module','text'], ['action','Action','text'], ['entity_type','Entity type','text'],
  ['entity_id','Entity UUID','text'], ['from','From','date'], ['to','Through','date'],
  ['protected','Protection','select'], ['reversed','Reversed','select'],
] as const
const dayFormat = new Intl.DateTimeFormat('en-MY', { dateStyle: 'long', timeZone: 'Asia/Kuala_Lumpur' })
const timeFormat = new Intl.DateTimeFormat('en-MY', { timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' })
const words = (value: string) => value.replaceAll('_', ' ')
const actionText = (action: string) => words(action.charAt(0).toUpperCase()+action.slice(1))
const toDate = (value: string, inclusive = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = Date.parse(value + 'T00:00:00+08:00')
  return Number.isFinite(date) ? new Date(date + (inclusive ? 86400000 : 0)).toISOString() : null
}

export default function AdministrativeAudit({entityOnly=false}:{entityOnly?:boolean}) {
  const [params, setParams] = useSearchParams()
  const [revision, setRevision] = useState(0)
  const [showFilters, setShowFilters] = useState(false)
  const filterId = useId()
  const listPosition = useRef(0)
  const active = useRef<HTMLDetailsElement>(null)
  const focus = params.get('focus')
  const type = params.get('history_type'), id = params.get('history_id')
  const historical = Boolean(type && id)
  const protectedOnly = params.get('protected') === 'true'
  const pageKey = historical ? 'history_page' : 'page'
  const page = Math.min(1000, Math.max(0, Math.trunc(Number(params.get(pageKey)) || 0)))
  const load = useCallback((signal: AbortSignal) => {
    const args = Object.fromEntries(filters.map(([key,,kind]) => {
      const value = params.get(key) || ''
      return ['p_' + key, kind === 'select' ? (value === 'true' ? true : value === 'false' ? false : null)
        : kind === 'date' ? toDate(value, key === 'to') : value || null]
    }))
    return messagesRpc<Entry[]>('campuslink_administrative_decisions', historical ?
      {p_entity_type:type,p_entity_id:id,p_history:true,p_focus:params.has('history_page') ? null : focus,p_offset:page*size} :
      {...args,p_search:params.get('search') ?? '',p_offset:page*size},signal)
  },[params,historical,type,id,page,focus])
  const read = useAsyncLoad(load, 'Could not load audit records.', revision, 150)
  const optionsLoad=useCallback((signal:AbortSignal)=>entityOnly ? Promise.resolve(null) :
    messagesRpc<FilterOptions>('campuslink_audit_filter_options',{},signal),[entityOnly])
  const filterOptions=useAsyncLoad(optionsLoad,'Could not load audit filter options.',revision)
  const options=filterOptions?.data
  const choices:Record<string,{value:string;label:string}[]>={actor:options?.actors??[],
    ...Object.fromEntries(Object.entries({authority:options?.authorities,module:options?.modules,
      action:options?.actions,entity_type:options?.entityTypes}).map(([key,values])=>[key,(values??[]).map(value=>({value,label:actionText(value)}))]))}
  const rows = read?.data ?? []
  useEffect(() => {
    if (!read?.data) return
    if (historical && active.current) active.current.scrollIntoView({block:'nearest'})
    else if (!historical && listPosition.current) {
      window.scrollTo(0,listPosition.current)
      listPosition.current = 0
    }
  },[read?.data,historical])
  const refresh = () => setRevision(value => value+1)
  const historyLink = (entry: Entry, target = entry.id) => {
    const next = new URLSearchParams(params)
    next.set('history_type',entry.history_type??entry.entity_type)
    next.set('history_id',entry.history_id??entry.entity_id)
    next.set('focus',target)
    next.delete('history_page')
    return `?${next}`
  }
  const back = new URLSearchParams(params)
  for (const key of ['history_type','history_id','history_page','focus']) back.delete(key)
  return <main className="admin-inspection ai-audit">
    <header className="ai-header"><h1>{historical ? 'Entity history' : protectedOnly ? 'Protected Decisions' : 'Audit Logs'}</h1>
      {historical && <IconButton label="Refresh entity history" onClick={refresh}><RefreshCw size={17}/></IconButton>}
    </header>
    {historical ? <><Link className="cl-button" data-variant="ghost" to={entityOnly?'/clubs/admin':`?${back}`}><ArrowLeft size={16} aria-hidden="true" />{entityOnly?'University Administration':protectedOnly?'Protected Decisions':'Audit log'}</Link>
      <div className="ai-audit-entity"><strong>{rows[0]?.entity_name ?? words(type ?? '')}</strong><small>Record reference {id}</small></div></> :
      <CompactToolbar aria-label="Audit controls">
        <CompactSearch label="Search audit log" value={params.get('search') ?? ''} change={value => setParams(prior => {
          const next = new URLSearchParams(prior)
          if (value) next.set('search',value)
          else next.delete('search')
          next.delete('page')
          return next
        },{replace:true})}/>
        <IconButton label="Filter audit log" onClick={() => setShowFilters(value => !value)} aria-expanded={showFilters} aria-controls={showFilters ? filterId : undefined}><Filter size={17}/></IconButton>
        <IconButton label="Refresh audit log" onClick={refresh}><RefreshCw size={17}/></IconButton>
      </CompactToolbar>}
    {!historical && showFilters && <form id={filterId} aria-label="Audit filters" className="ai-audit-filters" onSubmit={event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const next = new URLSearchParams(params)
      for (const [key] of filters) {
        const value = String(fields.get(key) ?? '').trim()
        if (value) next.set(key,value)
        else next.delete(key)
      }
      next.delete('page')
      setParams(next)
      setShowFilters(false)
    }}>
      {filterOptions?.error && <p role="status">{filterOptions.error}</p>}
      {filters.map(([key,label,kind]) => <label key={key}>{label}
        {choices[key] ? <select name={key} defaultValue={params.get(key)??''}><option value="">Any</option>
          {params.get(key) && !choices[key].some(option=>option.value===params.get(key)) && <option value={params.get(key)!}>Saved selection</option>}
          {choices[key].map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select> :
          kind === 'select' ? <select name={key} defaultValue={params.get(key) ?? ''}><option value="">Any</option><option value="true">Yes</option><option value="false">No</option></select> :
          <input name={key} type={kind} defaultValue={params.get(key) ?? ''} />}
      </label>)}
      <ActionButton type="submit" variant="primary">Apply filters</ActionButton>
      <Link to="?">Clear filters</Link>
      {params.get('entity_type') && params.get('entity_id') && <Link to={`?${new URLSearchParams({
        ...Object.fromEntries(params),history_type:params.get('entity_type')!,history_id:params.get('entity_id')!,
      })}`}>Open entity history</Link>}
    </form>}
    {!read && <ResultState kind="loading">Loading audit records…</ResultState>}
    {read?.error && <ResultState kind="error" retry={refresh}>{read.error}</ResultState>}
    {read?.data && !rows.length && <ResultState kind="empty">No matching records.</ResultState>}
    <div className="ai-records">
      {rows.slice(0,size).map((entry,index) => {
        const day = dayFormat.format(new Date(entry.recorded_at))
        const newDay = index === 0 || day !== dayFormat.format(new Date(rows[index-1].recorded_at))
        const meta = <>{entry.actor_name ?? 'Name unavailable'} · {words(entry.actor_authority)} · <time dateTime={entry.recorded_at}>{timeFormat.format(new Date(entry.recorded_at))}</time></>
        const protection = entry.legacy ? <StatusBadge state="legacy">Legacy record</StatusBadge> :
          entry.protected && <StatusBadge state="protected" tone="warning"><LockKeyhole size={13} aria-hidden="true" />Protected</StatusBadge>
        return <div key={entry.id} onClickCapture={event => {
          if (!historical && event.target instanceof Element && event.target.closest('a')) listPosition.current = window.scrollY
        }}>
          {newDay && <h2 className="ai-audit-date">{day}</h2>}
          {historical ? <details ref={entry.id === focus ? active : undefined} open={entry.id === focus} className="ai-audit-entry" data-selected={entry.id === focus}>
            <summary><strong>{actionText(entry.action)}</strong> {protection}<span className="ai-audit-meta">{meta}</span></summary>
            {entry.reason && <p>{entry.reason}</p>}
            <dl className="ai-facts">{[...new Set([...Object.keys(entry.before),...Object.keys(entry.after)])].map(field => <div key={field}>
              <dt>{words(field)}</dt><dd className="ai-audit-values"><span><small>Before</small>{String(entry.before[field] ?? '—')}</span>
                <span><small>After</small>{String(entry.after[field] ?? '—')}</span></dd>
            </div>)}</dl>
            {entry.reverses_id && <Link to={historyLink(entry,entry.reverses_id)}>Original decision</Link>}
            {entry.reversal_id && <Link to={historyLink(entry,entry.reversal_id)}>Linked reversal</Link>}
          </details> :
            <ManagementRecord heading="h3" title={actionText(entry.action)} meta={<>{entry.entity_name??actionText(entry.entity_type)} · {words(entry.module)} · {meta}</>}
              status={protection} to={historyLink(entry)} />}
        </div>
      })}
    </div>
    <CompactPages page={rows.length ? rows[0].page_offset/size : page} more={rows.length>size} change={value => setParams(prior => {
      const next = new URLSearchParams(prior)
      next.set(pageKey,String(value))
      return next
    })}/>
  </main>
}
