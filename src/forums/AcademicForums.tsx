import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ArrowDownUp, ArrowLeft, BookOpen, Flag, ListFilter, MessageCircle, Plus, RefreshCw } from 'lucide-react'
import { Link, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ContextMenu } from '../ui/ContextMenu'
import { ManagementRecord } from '../ui/ManagementRecord'
import { ActionButton, ResultState, StatusBadge, TabNavigation } from '../ui/InteractionControls'
import { useConfirmation } from '../ui/useConfirmation'
import { VisualAvatar } from '../ui/VisualMedia'
import useAsyncLoad from '../lib/useAsyncLoad'
import useClubRefresh from '../clubs/useClubRefresh'
import { archiveForumQuestion, forumError, forumPageSize, forumSafety, listForumModules, listForumQuestions, readForumQuestion, removeForumContent,
  replyId, replyPageSize, saveForumQuestion, saveForumReply, type ForumFilters, type ForumQuestion, type ForumReply } from './forumApi'
import { normalizeDraft, normalizeModuleCode, questionFields, threadOrder, type Draft } from './forumModel'
import './academic-forums.css'
import ContentReportDialog from '../moderation/ContentReportDialog'
import type { ReportTarget } from '../moderation/reportingModel'

const studentPath = '/academic-forums'
const administratorPath = '/clubs/admin/academic-forums'
const detailPath = (base: string, key: string) => `${base}/question/${key}`
const absoluteDate = new Intl.DateTimeFormat('en-MY', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'})
const relativeDate = new Intl.RelativeTimeFormat('en-MY',{numeric:'auto'})
const filterStatuses = { all:'All statuses', active:'Active', archived:'Archived' } as const
const tabs = { all:'All Questions', questions:'My Questions', replies:'My Replies' } as const
type ForumScope = { userId: string; admin: boolean; base: string }

function DateStamp({ date, relative = true }: {date: string; relative?: boolean}) {
  const [now] = useState(Date.now)
  const timestamp = Date.parse(date)
  const minutes = Math.trunc((timestamp - now) / 60000)
  const value = !relative || Math.abs(minutes) >= 10080 ? absoluteDate.format(timestamp)
    : Math.abs(minutes) >= 1440 ? relativeDate.format(Math.trunc(minutes/1440),'day')
    : Math.abs(minutes) >= 60 ? relativeDate.format(Math.trunc(minutes/60),'hour') : relativeDate.format(minutes,'minute')
  return <time dateTime={date} title={absoluteDate.format(timestamp)}>{value}</time>
}

function Identity({ author, date, edited, small = false }: {author: string; date: string; edited?: string | null; small?: boolean}) {
  return <div className="academic-identity" data-small={small || undefined}>
    <VisualAvatar name={author} />
    <div><strong>{author}</strong><span><DateStamp date={date} />{edited && ' · Edited'}</span></div>
  </div>
}

function ForumRecord({ question, base }: {question: ForumQuestion; base: string}) {
  const to = detailPath(base,question.id) + (question.ownReply ? `?reply=${question.ownReply}` : '')
  return <article className="academic-card">
    <Link className="academic-card-link" to={to}>
      <div className="academic-card-top">
        <Identity author={question.author} date={question.date} />
        {question.archivedAt && <StatusBadge state="archived">Archived</StatusBadge>}
      </div>
      <p className="academic-module"><strong>{question.moduleCode}</strong><span>{question.moduleName}</span></p>
      <h2>{question.title}</h2>
      <p className="academic-excerpt">{question.ownReplyExcerpt ?? question.body}</p>
      <p className="academic-meta"><MessageCircle size={15} aria-hidden="true" />{question.replyCount} {question.replyCount === 1 ? 'reply' : 'replies'}
        {question.ownReplyDate && <> · Your reply <DateStamp date={question.ownReplyDate} /></>}</p>
    </Link>
  </article>
}

function ForumFeed({ admin, base }: ForumScope) {
  const [params,setParams] = useSearchParams()
  const { search: locationSearch } = useLocation()
  const sort = params.get('sort') === 'replies' ? 'replies' : 'recent'
  const rawStatus = params.get('status')
  const status = rawStatus === 'archived' || rawStatus === 'active' ? rawStatus : 'all'
  const rawTab = params.get('tab')
  const tab = !admin && (rawTab === 'questions' || rawTab === 'replies') ? rawTab : 'all'
  const search = (params.get('q') ?? '').slice(0,160)
  const code = normalizeModuleCode(params.get('module') ?? '').slice(0,32)
  const course = (params.get('course') ?? '').slice(0,120)
  const [pagination,setPagination] = useState({ query:'',page:0 })
  const page = pagination.query === locationSearch ? pagination.page : 0
  const {revision,refresh} = useClubRefresh()
  const load = useCallback((signal: AbortSignal) => {
    const filters: ForumFilters = { tab, search, module: code, course, status, sort }
    return listForumQuestions(admin,filters,page,signal)
  },[admin,tab,search,code,course,status,sort,page])
  const loadModules = useCallback((signal: AbortSignal) => listForumModules(admin,signal),[admin])
  const data = useAsyncLoad(load,'Could not load questions.',revision,180,forumError)
  const loadSafety=useCallback((signal:AbortSignal)=>admin?Promise.resolve(null):forumSafety(signal),[admin])
  const safety=useAsyncLoad(loadSafety,'Could not check Forum participation.',revision)
  const modules = useAsyncLoad(loadModules,'Could not load module suggestions.',revision)
  const topics = modules?.data ?? []
  const codes = [...new Set(topics.map(module => module.moduleCode))]
  const names = [...new Map(topics.map(module => [module.moduleName.toLocaleLowerCase(),module.moduleName])).values()]
  const rows = data?.data?.slice(0,forumPageSize)
  function query(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key,value)
    else next.delete(key)
    return next
  }
  const tabURL = (value: string) => `${base}?${query('tab',value === 'all' ? '' : value)}`
  function change(key: string,value: string) { setParams(query(key,value),{replace:true}) }
  const filtersApplied = Boolean(code || course || status !== 'all')
  return <>
    <header className="academic-heading"><h1>{admin ? 'Academic Forum Moderation' : 'Academic Forums'}</h1>
      {!admin && !safety?.data?.restricted && <Link className="cl-button" data-variant="primary" to={base + '/new'}><Plus size={16} aria-hidden="true" />New question</Link>}
    </header>
    {safety?.data?.restricted && <p role="status">Forum participation is restricted{safety.data.expires_at ? <> until <DateStamp date={safety.data.expires_at} relative={false}/></> : ''}. You can still read discussions.</p>}
    {!admin && <TabNavigation aria-label="Academic Forums sections">{Object.entries(tabs).map(([value,label]) =>
      <Link key={value} to={tabURL(value)} aria-current={tab === value ? 'page' : undefined}>{label}</Link>)}</TabNavigation>}
    <CompactToolbar aria-label="Forum search and filters">
      <CompactSearch label={admin ? 'Search questions, modules or authors' : 'Search questions or modules'} value={search} change={value => change('q',value.slice(0,160))} />
      <ContextMenu label={filtersApplied ? 'Forum filters, active selections' : 'Forum filters'} triggerIcon={<ListFilter size={18} aria-hidden="true" />} actions={[
        ...Object.entries(filterStatuses).map(([value,label]) => ({label,checked:status===value,run:()=>change('status',value === 'all' ? '' : value)})),
        {label:'All modules and courses',checked:!code&&!course,run:()=>{const next=query('module','');next.delete('course');setParams(next)}},
        ...codes.map(value=>({label:`Module · ${value}`,checked:code===value,run:()=>change('module',code===value?'':value)})),
        ...names.map(value=>({label:`Course · ${value}`,checked:course.toLocaleLowerCase()===value.toLocaleLowerCase(),run:()=>change('course',course===value?'':value)})),
      ]} />
      <ContextMenu label={sort==='recent'?'Sort by most recent':'Sort by most replies'} triggerIcon={<ArrowDownUp size={18} aria-hidden="true" />} actions={[
        {label:'Most recent',checked:sort==='recent',run:()=>change('sort','')},
        {label:'Most replies',checked:sort==='replies',run:()=>change('sort','replies')},
      ]} />
      <IconButton label="Refresh questions" onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton>
    </CompactToolbar>
    {(code || course) && <p className="academic-meta">{[code,course].filter(Boolean).join(' · ')} <ActionButton variant="ghost" onClick={()=>{
      const next=query('module','');next.delete('course');setParams(next)
    }}>Clear module and course</ActionButton></p>}
    <div className="academic-feed" data-secondary={!admin && topics.length > 0 && rows?.length ? true : undefined}>
      <section aria-label="Questions" className="academic-list">
        {!data && <ResultState kind="loading">Loading questions…</ResultState>}
        {data?.error && <ResultState kind="error" retry={refresh}>{data.error}</ResultState>}
        {rows?.length === 0 && <ResultState kind="empty">{search || filtersApplied ? 'No questions match these filters.' :
          tab === 'questions' ? 'You haven’t asked a question yet.' : tab === 'replies' ? 'You haven’t replied to a question yet.' : 'No questions yet.'}</ResultState>}
        {rows?.map(question => admin ? <ManagementRecord key={question.id} heading="h2" title={question.title}
          to={detailPath(base,question.id)}
          meta={<>{question.moduleCode} · {question.moduleName} · {question.author} · <DateStamp date={question.date} relative={false} /></>}
          status={<StatusBadge state={question.archivedAt ? 'archived' : 'active'}>{question.archivedAt ? 'Archived' : 'Active'}</StatusBadge>} />
          : <ForumRecord key={question.ownReply ?? question.id} {...{question,base}} />)}
        <CompactPages label="Academic question pages" page={page} more={(data?.data?.length ?? 0)>forumPageSize} busy={!data} change={next=>setPagination({query:locationSearch,page:next})} />
      </section>
      {!admin && topics.length > 0 && !!rows?.length && <aside className="academic-discovery">
        <h2><BookOpen size={17} aria-hidden="true" />Discover modules</h2>
        {topics.slice(0,6).map(module=><Link key={module.moduleCode+':'+module.moduleName} to={`${base}?${new URLSearchParams({module:module.moduleCode,course:module.moduleName})}`}>
          <strong>{module.moduleCode}</strong><span>{module.moduleName}</span>
        </Link>)}
      </aside>}
    </div>
  </>
}

function BackToForum({ base, to = base }: {base: string; to?: string}) {
  return <Link className="cl-button academic-back" data-variant="ghost" to={to}><ArrowLeft size={16} aria-hidden="true" />{to === base ? 'Questions' : 'Back to question'}</Link>
}

function useForumWrite() {
  const lock = useRef(false)
  const mounted = useRef(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  useEffect(()=>{ mounted.current=true;return ()=>{mounted.current=false} },[])
  async function run(work:()=>Promise<string>,success:(id:string)=>void) {
    if (lock.current) return false
    lock.current=true; setBusy(true); setError('')
    try {
      const result=await work()
      if (!mounted.current) return false
      success(result)
      return true
    } catch (failure) {
      if (mounted.current) setError(forumError(failure))
      return false
    } finally {
      lock.current=false
      if (mounted.current) setBusy(false)
    }
  }
  return {busy,error,run}
}

function ReplyComposer({ title, initial, submit, cancel }: {
  title: string; initial?: string; submit: (body: string, requestId: string) => Promise<boolean>; cancel?: () => void
}) {
  const field = useId()
  const [draft,setDraft] = useState(initial ?? '')
  const [busy,setBusy] = useState(false)
  const requestId = useRef<string | null>(null)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !draft.trim()) return
    setBusy(true)
    try {
      requestId.current ??= crypto.randomUUID()
      if (await submit(draft.trim(),requestId.current)) { setDraft(''); requestId.current=null }
    }
    finally { setBusy(false) }
  }
  return <form className="academic-form academic-composer" onSubmit={save}>
    <label htmlFor={field}>{title}</label><textarea id={field} value={draft} maxLength={2000} rows={3} required disabled={busy}
      onChange={event=>setDraft(event.target.value)} />
    <div className="cl-toolbar">
      <ActionButton type="submit" variant="primary" pending={busy} disabled={!draft.trim()}>{initial === undefined?'Post reply':'Save reply'}</ActionButton>
      {cancel && <ActionButton variant="ghost" disabled={busy} onClick={cancel}>Cancel</ActionButton>}
    </div>
  </form>
}

function Discussion({ admin, base, id, focus }: ForumScope & {id: string; focus: string | null}) {
  const navigate=useNavigate()
  const {revision,refresh} = useClubRefresh()
  const confirmation = useConfirmation()
  const write = useForumWrite()
  const [target,setTarget] = useState<{kind:'reply'|'edit';reply:ForumReply} | null>(null)
  const [report,setReport]=useState<ReportTarget>()
  const [extra,setExtra] = useState<{baseVersion:number;rows:ForumReply[];more:boolean} | null>(null)
  const [pageError,setPageError] = useState('')
  const [paging,setPaging] = useState(false)
  const pagingRequest = useRef<AbortController | null>(null)
  useEffect(()=>()=>pagingRequest.current?.abort(),[])
  const load = useCallback((signal:AbortSignal)=>readForumQuestion(id,admin,0,focus,signal),[id,admin,focus])
  const read = useAsyncLoad(load,'Could not load this question.',revision,0,forumError,true,false)
  const detail = read?.data
  const current = detail?.question
  const extraPage = extra && extra.baseVersion === current?.version ? extra : null
  const first = detail?.replies.slice(0,replyPageSize) ?? []
  const replies = [...new Map([...first,...(extraPage?.rows ?? [])].map(reply=>[reply.id,reply])).values()]
  const more = extraPage?.more ?? ((detail?.replies.length ?? 0)>replyPageSize)
  const highlighted = detail?.focused?.id
  useEffect(()=>{
    if (highlighted) document.getElementById(`academic-reply-${highlighted}`)?.scrollIntoView({block:'nearest'})
  },[highlighted])
  function saved() {
    pagingRequest.current?.abort()
    setPaging(false);setPageError('');setExtra(null);setTarget(null);refresh()
  }
  async function nextPage() {
    if (!current || !replies.length || pagingRequest.current) return
    const controller=new AbortController()
    pagingRequest.current=controller;setPaging(true);setPageError('')
    try {
      const next=await readForumQuestion(id,admin,replies[replies.length-1].ordinal,focus,controller.signal)
      if (controller.signal.aborted) return
      if (!next || next.question.version!==current.version) {saved();return}
      setExtra({baseVersion:current.version,rows:[...(extraPage?.rows ?? []),...next.replies.slice(0,replyPageSize)],more:next.replies.length>replyPageSize})
    } catch (error) {
      if (!controller.signal.aborted) {
        setPageError(forumError(error))
        if (error && typeof error==='object' && 'code' in error && error.code==='42501') refresh()
      }
    } finally {
      if (pagingRequest.current===controller) pagingRequest.current=null
      if (!controller.signal.aborted) setPaging(false)
    }
  }
  if (!read) return <ResultState kind="loading">Loading discussion…</ResultState>
  if (read.error) return <ResultState kind="error" retry={refresh}>{read.error}</ResultState>
  if (!current || !detail) return <><BackToForum base={base} /><ResultState kind="empty">Question unavailable.</ResultState></>
  const canReply = !admin && (current.canReply ?? !current.archivedAt)
  function publishReply(body: string,requestId: string,parent: string | null = null,edited?: ForumReply) {
    const key = edited?.id ?? requestId
    return write.run(()=>saveForumReply(id,key,body,parent,edited?.version),saved)
  }
  function remove(reply?:ForumReply) {
    const name=reply?'reply':'thread'
    return confirmation.confirm({title:'Remove '+name+'?',description:'This content will be removed from student view.',confirmLabel:'Remove '+name,destructive:true},
      ()=>write.run(()=>removeForumContent(id,reply?.version??current!.version,reply?.id),reply?saved:()=>navigate(base)))
  }
  const focusReply = detail.focused && !replies.some(reply=>reply.id===highlighted) ? detail.focused : null
  return <div className="academic-reading">
    <BackToForum base={base} />
    <article className="academic-card academic-discussion">
      <div className="academic-card-top">
        <p className="academic-module"><Link to={`${base}?${new URLSearchParams({module:current.moduleCode})}`}>{current.moduleCode}</Link><span>{current.moduleName}</span></p>
        <ContextMenu label="Question actions" actions={[
          ...(current.canEdit ? [{label:'Edit question',to:detailPath(base,id)+'/edit'}] : []),
          ...(!admin && !current.archivedAt && current.own ? [{label:'Remove thread',destructive:true,run:()=>void remove()}] : []),
          ...(!admin && !current.own && !current.canEdit ? [{label:'Report thread',icon:<Flag size={16}/>,run:()=>setReport({
            kind:'question',scope:id,revision:String(current.version),excerpt:current.title,
          })}] : []),
          ...(admin && !current.archivedAt ? [{label:'Archive question',destructive:true,run:()=>void confirmation.confirm({
            title:'Archive question',description:'The discussion stays readable. Editing and new replies will close.',confirmLabel:'Archive question',
            destructive:true,requiredReason:'Archive reason',
          },reason=>reason ? write.run(()=>archiveForumQuestion(id,current.version,reason),saved) : Promise.resolve(false))}] : []),
        ]} />
      </div>
      <h1>{current.title}</h1>
      <Identity author={current.author} date={current.date} edited={current.editedAt} />
      <p className="academic-body">{current.body}</p>
      {current.archivedAt && <p className="academic-meta"><StatusBadge state="archived">Archived</StatusBadge> <DateStamp date={current.archivedAt} relative={false} /> · Read only</p>}
      {current.lockedAt && <p className="academic-meta"><StatusBadge state="locked">Replies locked</StatusBadge></p>}
      {current.removedAt && <p className="academic-meta"><StatusBadge state="removed">Removed by author</StatusBadge></p>}
      {admin && detail.archive && <section aria-label="Moderation record" className="academic-audit">
        <strong>Archived by {detail.archive.moderator}</strong><p className="academic-body">{detail.archive.reason}</p>
      </section>}
    </article>
    {write.error && <ResultState kind="error" retry={refresh} retryLabel="Refresh discussion">{write.error}</ResultState>}
    {canReply && <ReplyComposer title="Reply to this question" submit={publishReply} />}
    <section aria-label="Discussion replies" className="academic-list">
      <h2>Replies <span className="academic-meta">{current.replyCount}</span></h2>
      {replies.length===0 && <p className="academic-meta">No replies yet.</p>}
      {threadOrder({replies:focusReply?[...replies,focusReply].sort((a,b)=>a.ordinal-b.ordinal):replies}).map(({reply,depth,parent})=><article id={`academic-reply-${reply.id}`} className="academic-card academic-reply" key={reply.id}
        data-depth={Math.min(depth,3)} data-focus={reply.id===highlighted || undefined}>
        <div className="academic-card-top">
          <Identity author={reply.author} date={reply.date} edited={reply.editedAt} small />
          <ContextMenu label={`Actions for reply by ${reply.author}`} actions={[
            ...(reply.canEdit ? [{label:'Edit reply',run:()=>setTarget({kind:'edit',reply})}] : []),
            ...(!admin && reply.own && !current.archivedAt ? [{label:'Remove reply',destructive:true,run:()=>void remove(reply)}] : []),
            ...(!admin && !reply.own && !reply.canEdit ? [{label:'Report reply',icon:<Flag size={16}/>,run:()=>setReport({
              kind:'reply',scope:id,item:reply.id,revision:String(reply.version),excerpt:reply.body,
            })}] : []),
          ]}/>
        </div>
        {reply.hiddenAt && <StatusBadge state="hidden">Hidden from students</StatusBadge>}
        {reply.removedAt && <StatusBadge state="removed">Removed by author</StatusBadge>}
        {parent && <p className="academic-meta">In reply to <a href={`#academic-reply-${parent.id}`}>{parent.author}</a></p>}
        <p className="academic-body">{reply.body}</p>
        {canReply && <ActionButton variant="ghost" onClick={()=>setTarget({kind:'reply',reply})}>Reply</ActionButton>}
        {target?.reply.id===reply.id && (target.kind==='reply' ? canReply : reply.canEdit) && <ReplyComposer
          key={`${reply.id}:${target.kind}`} title={target.kind==='reply'?`Reply to ${reply.author}`:'Edit reply'}
          initial={target.kind==='edit'?target.reply.body:undefined}
          cancel={()=>setTarget(null)}
          submit={(body,key)=>target.kind==='edit'?publishReply(body,key,null,target.reply):publishReply(body,key,reply.id)} />}
      </article>)}
      {pageError && <ResultState kind="error">{pageError}</ResultState>}
      {more && <ActionButton pending={paging} onClick={()=>void nextPage()}>Load more replies</ActionButton>}
    </section>
    {confirmation.dialog}
    {report && <ContentReportDialog target={report} close={()=>setReport(undefined)}/>}
  </div>
}

const draftFields = ['title','moduleCode','moduleName','body'] as const
const emptyDraft: Draft = { title:'',body:'',moduleCode:'',moduleName:'' }

function QuestionEditor({ base, question }: {base: string; question?: ForumQuestion}) {
  const navigate = useNavigate()
  const [draft,setDraft] = useState<Draft>(question ? normalizeDraft(question) : emptyDraft)
  const [validation,setValidation] = useState('')
  const key = useRef<string | null>(question?.id ?? null)
  const write = useForumWrite()
  const load = useCallback((signal:AbortSignal)=>listForumModules(false,signal),[])
  const modules = useAsyncLoad(load,'Module suggestions unavailable. You can enter a module manually.')
  const safety=useAsyncLoad(forumSafety,'Could not check Forum participation.')
  const suggestions = modules?.data ?? []
  const prefix = useId()
  const returnTo = question ? detailPath(base,question.id) : base
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(safety?.data?.restricted) return
    const normalized=normalizeDraft(draft)
    const invalid=draftFields.find(name=>!normalized[name] || normalized[name].length>questionFields[name].max)
    if (invalid) { setValidation(questionFields[invalid].message); document.getElementById(prefix+invalid)?.focus(); return }
    setValidation('')
    key.current ??= crypto.randomUUID()
    const id=key.current
    void write.run(()=>saveForumQuestion(id,normalized,question?.version),saved=>navigate(detailPath(base,saved),{replace:true}))
  }
  if(safety?.data?.restricted) return <><BackToForum base={base} to={returnTo}/><ResultState kind="empty">Forum participation is restricted. You can still read discussions.</ResultState></>
  return <div className="academic-edit">
    <BackToForum base={base} to={returnTo} />
    <h1>{question?'Edit question':'New question'}</h1>
    <form className="academic-card academic-form" onSubmit={submit} noValidate>
      <div className="academic-field"><label htmlFor={prefix+'title'}>{questionFields.title.label}</label>
        <input id={prefix+'title'} value={draft.title} maxLength={questionFields.title.max} required disabled={write.busy} onChange={e=>setDraft({...draft,title:e.target.value})} /></div>
      <div className="academic-form-pair">
        {(['moduleCode','moduleName'] as const).map(name=><div className="academic-field" key={name}>
          <label htmlFor={prefix+name}>{questionFields[name].label}</label>
          <input id={prefix+name} value={draft[name]} list={prefix+name+'-suggestions'} required disabled={write.busy}
            maxLength={questionFields[name].max} onChange={e=>setDraft({...draft,[name]:e.target.value})} />
          <datalist id={prefix+name+'-suggestions'}>{[...new Set(suggestions.map(row=>row[name]))].map(value=><option key={value} value={value} />)}</datalist>
        </div>)}
      </div>
      <div className="academic-field"><label htmlFor={prefix+'body'}>{questionFields.body.label}</label>
        <textarea id={prefix+'body'} rows={7} value={draft.body} maxLength={questionFields.body.max} required disabled={write.busy} onChange={e=>setDraft({...draft,body:e.target.value})} /></div>
      {(validation || write.error) && <ResultState kind="error">{validation || write.error}</ResultState>}
      <div className="cl-toolbar"><ActionButton type="submit" variant="primary" pending={write.busy}>{question?'Save changes':'Publish question'}</ActionButton>
        {!write.busy && <Link className="cl-button" data-variant="ghost" to={returnTo}>Cancel</Link>}</div>
    </form>
  </div>
}

function EditQuestion({ base }: ForumScope) {
  const {question = ''} = useParams()
  const load = useCallback((signal:AbortSignal)=>readForumQuestion(question,false,0,null,signal),[question])
  const read = useAsyncLoad(load,'Could not load this question.',0,0,forumError)
  if (!read) return <ResultState kind="loading">Loading question…</ResultState>
  if (read.error) return <ResultState kind="error">{read.error}</ResultState>
  if (!read.data?.question.canEdit) return <><BackToForum base={base} /><ResultState kind="error">Editing is unavailable for this question.</ResultState></>
  return <QuestionEditor key={question} base={base} question={read.data.question} />
}

function QuestionRoute(scope:ForumScope) {
  const {question = ''} = useParams()
  const [params] = useSearchParams()
  const selected = params.get('reply')
  let focus: string | null = null
  if (selected) { try { focus=replyId(selected) } catch { /* Only a valid reply supports a focus target. */ } }
  return <Discussion key={`${scope.userId}:${question}`} {...scope} id={question} focus={focus} />
}

export default function AcademicForums({ userId, admin = false }: {userId: string; admin?: boolean}) {
  const scope = {userId,admin,base:admin ? administratorPath : studentPath}
  const Surface = admin ? 'section' : 'main'
  return <Surface className="academic-forums" key={`${userId}:${admin}`}>
    <Routes>
      <Route index element={<ForumFeed {...scope} />} />
      {!admin && <Route path="new" element={<QuestionEditor base={scope.base} />} />}
      {!admin && <Route path="question/:question/edit" element={<EditQuestion {...scope} />} />}
      <Route path="question/:question" element={<QuestionRoute {...scope} />} />
      <Route path="*" element={<><BackToForum base={scope.base}/><ResultState kind="empty">Forum page unavailable.</ResultState></>} />
    </Routes>
  </Surface>
}
