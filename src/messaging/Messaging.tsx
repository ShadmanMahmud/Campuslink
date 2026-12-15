import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, Flag, Pencil, Reply, Search, Send, ShieldCheck, SquarePen, Trash2, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { CompactPages, CompactSearch, IconButton } from '../ui/CompactControls'
import { ContextMenu, type ContextAction } from '../ui/ContextMenu'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { VisualAvatar } from '../ui/VisualMedia'
import { PeerAvatar } from '../photos/PeerAvatar'
import { IdentityPhotoSlot } from '../photos/IdentityPhotoSlot'
import { readMessagePeerAvatars, showClubMessagingPeerAvatars } from '../photos/identityPhotoApi'
import usePeerAvatarLoad from '../photos/usePeerAvatarLoad'
import { useConfirmation } from '../ui/useConfirmation'
import ListingPhoto from '../marketplace/ListingPhoto'
import { formatPrice } from '../marketplace/listing'
import { safePhotoPaths } from '../marketplace/marketplaceApi'
import ContentReportDialog from '../moderation/ContentReportDialog'
import type { ReportTarget } from '../moderation/reportingModel'
import { inbox, messageChanged, messagesRpc, openMessage, useMessageRevision, type History, type Message, type Recipient, type Report, type Scope, type Thread } from './messagingApi'
import './messaging.css'

const labels = { marketplace: 'Marketplace', group: 'Official club group', club: 'Club enquiry', membership: 'Membership enquiry', university: 'University Administration' }
const filters = {
  student: [['all','All'],['unread','Unread'],['clubs','Clubs'],['marketplace','Marketplace'],['university','Official']],
  administrator: [['all','All'],['unread','Unread']],
  club: [['all','All'],['unread','Unread'],['enquiries','Enquiries'],['group','Group']],
}
const localDate = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium' })
const localTime = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', minute: '2-digit' })
const calendarDay = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kuala_Lumpur',dateStyle:'short'})
const timeAgo = (iso: string) => {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000))
  const now=Date.now()
  if (minutes < 60) return Math.max(1,minutes)+'m'
  if (calendarDay.format(now)===calendarDay.format(new Date(iso))) return Math.floor(minutes/60)+'h'
  if (calendarDay.format(now-86_400_000)===calendarDay.format(new Date(iso))) return 'Yesterday'
  return localDate.format(new Date(iso))
}
const threadContext=(thread:Thread)=>thread.kind==='university'
  ? (thread.name===labels.university ? '' : 'Official')
  : [labels[thread.kind],thread.kind!=='group'?thread.context:null].filter(Boolean).join(' · ')
const unavailable = (message: Pick<Message,'removed'|'body'>) =>
  message.removed === 'moderated' ? 'Message removed by a moderator.' : message.removed === 'deleted' ? 'This message was deleted.' : message.body

export default function Messaging({ scope, clubId, userId }: { scope: Scope; clubId?: string; userId: string }) {
  return <Inbox key={[userId,scope,clubId].join(':')} scope={scope} clubId={clubId} userId={userId} />
}

function Inbox({ scope, clubId, userId }: { scope: Scope; clubId?: string; userId: string }) {
  const [params, setParams] = useSearchParams()
  const selected = params.get('thread') ?? ''
  const showReports = scope === 'administrator' && params.get('view') === 'reports'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [compose, setCompose] = useState(false)
  const [retry, refresh] = useState(0)
  const revision = useMessageRevision()
  const load = useCallback((signal: AbortSignal) => inbox(scope,clubId,search,filter,page*30,signal),[scope,clubId,search,filter,page])
  const result = useAsyncLoad(load,'Could not load conversations.',revision+retry,150,undefined,true,false)
  const choose = (id: string) => setParams(id ? { thread: id } : {})
  const pane=useRef<HTMLElement>(null)
  useEffect(() => {
    if (!selected || scope!=='student' || !window.visualViewport) return
    const viewport=window.visualViewport
    const element=pane.current
    const resize=()=>element?.style.setProperty('--cm-viewport',viewport.height+'px')
    resize()
    viewport.addEventListener('resize',resize)
    return ()=>{ viewport.removeEventListener('resize',resize); element?.style.removeProperty('--cm-viewport') }
  },[selected,scope])
  const heading = scope === 'administrator' ? 'Official Messages' : 'Messages'
  return <section ref={pane} className="campus-messaging" data-selected={!!selected} data-reports={showReports}>
    <aside className="cm-inbox" aria-label="Inbox">
      <header className="cm-inbox-header"><h1>{heading}</h1>
        {scope === 'administrator' && <IconButton label="New official message" onClick={() => setCompose(true)}><SquarePen size={19} /></IconButton>}
      </header>
      {scope === 'administrator' && <nav className="cm-filters" aria-label="Official messages sections">
        <button aria-pressed={!showReports} onClick={() => setParams({})}>Inbox</button>
        <button aria-pressed={showReports} onClick={() => setParams({ view: 'reports' })}>Reports</button>
      </nav>}
      {!showReports && <>
        <label className="cm-search"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search conversations" placeholder="Search conversations"
          value={search} maxLength={120} onChange={event => { setSearch(event.target.value); setPage(0) }} /></label>
        <div className="cm-filters" role="group" aria-label="Filter conversations">
          {filters[scope].map(([id,label]) => <button key={id} type="button" aria-pressed={filter===id} onClick={() => { setPage(0); setFilter(id) }}>{label}</button>)}
        </div>
        <div className="cm-inbox-list">
          {!result && <ResultState kind="loading">Loading conversations…</ResultState>}
          {result?.error && <ResultState kind="error" retry={() => refresh(value => value+1)}>{result.error}</ResultState>}
          {result?.data && result.data.threads.length === 0 && <ResultState kind="empty">No conversations found.</ResultState>}
          {result?.data?.threads.slice(0,30).map(thread => <button key={thread.id} className="cm-thread" type="button"
            data-unread={thread.unread} aria-current={thread.id===selected ? 'true' : undefined} onClick={() => choose(thread.id)}>
            <ThreadAvatar thread={thread} userId={userId} />
            <span className="cm-thread-text"><strong>{thread.name}</strong>
              {threadContext(thread) && <small>{threadContext(thread)}</small>}
              </span><span className="cm-thread-preview">{thread.latest ?? (thread.kind==='group' ? 'Club conversations and updates' : 'No messages yet')}</span>
            <span className="cm-thread-meta"><time dateTime={thread.activity} title={localDate.format(new Date(thread.activity))+' · '+localTime.format(new Date(thread.activity))+' MYT'} aria-label={localDate.format(new Date(thread.activity))+' at '+localTime.format(new Date(thread.activity))+' Malaysia time'}>{timeAgo(thread.activity)}</time>
              {thread.unread && <span className="cm-dot" role="img" aria-label="Unread" />}</span>
          </button>)}
        </div>
        <CompactPages page={page} more={(result?.data?.threads.length ?? 0)>30} busy={!result} change={setPage} />
      </>}
    </aside>
    {showReports ? <MessageReports /> : selected ? <Conversation key={selected} id={selected} scope={scope} clubId={clubId} userId={userId} back={() => choose('')} />
      : <section className="cm-placeholder"><ResultState kind="empty">Select a conversation.</ResultState></section>}
    {compose && <OfficialCompose close={() => setCompose(false)} open={id => { setCompose(false); choose(id) }} />}
  </section>
}

function ThreadAvatar({ thread, userId }: { thread: Thread; userId: string }) {
  if (thread.kind === 'group') return <IdentityPhotoSlot kind="club_avatar" subject={thread.subject} actorId={userId} label="Club logo">
    {photoSrc => <VisualAvatar name={thread.name} photoSrc={photoSrc} className="cm-group-avatar" />}
  </IdentityPhotoSlot>
  return thread.kind==='university' && thread.name==='University Administration' ?
    <span className="cm-official-avatar"><ShieldCheck size={20} aria-hidden="true" /></span> : <VisualAvatar name={thread.name} />
}
type Cursor = { before?: string; after?: string }
function Conversation({ id, scope, clubId, userId, back }: { id: string; scope: Scope; clubId?: string; userId: string; back: () => void }) {
  const [cursor, setCursor] = useState<Cursor>({})
  const [draft, setDraft] = useState('')
  const [reply, setReply] = useState<Message>()
  const [edit, setEdit] = useState<Message>()
  const [report, setReport] = useState<Message>()
  const [marketplaceReport,setMarketplaceReport]=useState<ReportTarget>()
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const [retry, refresh] = useState(0)
  const [entryMarker, setEntryMarker] = useState<string|null>()
  const revision = useMessageRevision()
  const request = useRef<{ value: string; parent: string | null; id: string } | null>(null)
  const dialog = useConfirmation()
  const history = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const readInProgress = useRef(new Set<string>())
  const load = useCallback((signal: AbortSignal) => messagesRpc<History>('campuslink_message_history',
    { p_scope:scope,p_club:clubId??null,p_thread:id,p_before:cursor.before??null,p_after:cursor.after??null },signal),[scope,clubId,id,cursor])
  const result = useAsyncLoad(load,'Conversation unavailable.',revision+retry,0,undefined,true,false)
  const data = result?.data
  const messages = data?.messages
  const avatarMessageIds = data?.thread.kind !== 'university'
    ? messages?.filter(message => !message.own && !message.removed).map(message => message.id).join(',') : undefined
  const loadAvatars = useCallback((signal: AbortSignal) =>
    readMessagePeerAvatars(scope, clubId, id, avatarMessageIds?.split(',').filter(Boolean) ?? [], signal),
  [scope, clubId, id, avatarMessageIds])
  const avatars = usePeerAvatarLoad(showClubMessagingPeerAvatars && Boolean(avatarMessageIds) && scope !== 'administrator', loadAvatars, revision + retry)
  const mutate = useCallback((action:string, values: Record<string,unknown> = {}) => messagesRpc<string|null>('campuslink_message_mutation',
    { p_scope:scope,p_club:clubId??null,p_thread:id,p_action:action,...values }),[scope,clubId,id])

  useEffect(() => {
    if (!data || entryMarker !== undefined) return
    const marker = data.first_unread
    const frame = window.requestAnimationFrame(() => {
      setEntryMarker(marker)
      const list = history.current
      if (marker && list) {
        const item=list.querySelector('[data-message="'+marker+'"]')
        if (item) list.scrollTop += item.getBoundingClientRect().top-list.getBoundingClientRect().top
      }
      else if (list) list.scrollTop = list.scrollHeight
      if (!cursor.after && !cursor.before && data.messages[0]) setCursor({after:(BigInt(data.messages[0].id)-1n).toString()})
    })
    return () => window.cancelAnimationFrame(frame)
  },[data,entryMarker,cursor])

  useEffect(() => { if (reply || edit) field.current?.focus() }, [reply,edit])

  useEffect(() => {
    const list = history.current
    if (!messages || !list || typeof IntersectionObserver === 'undefined') return
    const timers = new Map<string,number>()
    const observer = new IntersectionObserver(entries => {
      for (const item of entries) {
        const messageId = (item.target as HTMLElement).dataset.message
        if (!messageId) continue
        const timer = timers.get(messageId)
        if (timer !== undefined) window.clearTimeout(timer)
        if (item.isIntersecting && item.intersectionRatio >= 0.6 && !readInProgress.current.has(messageId)) {
          timers.set(messageId,window.setTimeout(() => {
            if (document.hidden || readInProgress.current.has(messageId)) return
            readInProgress.current.add(messageId)
            void mutate('read',{p_seen:[messageId]}).then(messageChanged,() => undefined).finally(() => readInProgress.current.delete(messageId))
          },450))
        }
      }
    },{root:list,threshold:0.6})
    list.querySelectorAll('[data-unread="true"]').forEach(node => observer.observe(node))
    return () => { observer.disconnect(); timers.forEach(timer => window.clearTimeout(timer)) }
  },[messages,mutate])

  function move(value: Cursor) {
    setEntryMarker(undefined)
    setCursor(value)
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const value = draft.trim()
    if (!value || sending || !data?.can_write) return
    const parent = reply?.id ?? null
    if (!request.current || request.current.value !== value || request.current.parent !== parent) {
      request.current = { value,parent,id:crypto.randomUUID() }
    }
    setSending(true); setProblem(''); setNotice('')
    try {
      if (edit) await mutate('edit',{p_id:edit.id,p_version:edit.version,p_body:value})
      else await mutate('send',{p_request:request.current.id,p_body:value,p_parent:parent})
      setDraft(''); setReply(undefined); setEdit(undefined); request.current=null
      setNotice(edit ? 'Changes saved' : 'Sent')
      if (!edit) move({})
      messageChanged()
    } catch { setProblem('Could not save the message. Your text is ready to retry.') }
    finally { setSending(false) }
  }
  function actions(message: Message): ContextAction[] {
    const options: ContextAction[] = []
    if (scope==='student' && data?.thread.kind==='marketplace' && !message.own) {
      options.push({label:'Report message',icon:<Flag size={16}/>,run:()=>setMarketplaceReport({
        kind:'message',scope:id,item:message.id,revision:String(message.version),excerpt:message.body,
        messages:messages?.filter(row=>row.id!==message.id&&!row.removed),
      })})
    }
    if (message.removed) return options
    if (data?.can_write) options.push({label:'Reply',icon:<Reply size={16} />,run:()=>{setEdit(undefined);setReply(message)}})
    if (data?.can_write && message.own) options.push(
      {label:'Edit',icon:<Pencil size={16} />,run:()=>{setReply(undefined);setEdit(message);setDraft(message.body??'')}},
      {label:'Delete message',icon:<Trash2 size={16} />,destructive:true,run:()=>void confirmRemoval(message,false)},
    )
    if (!message.own && data?.can_moderate && data.can_write) options.push(
      {label:'Remove message',icon:<Trash2 size={16} />,destructive:true,run:()=>void confirmRemoval(message,true)},
    )
    if (!message.own && scope==='student' && data?.thread.kind!=='group' && data?.thread.kind!=='marketplace') options.push(
      {label:'Report message',icon:<Flag size={16} />,run:()=>setReport(message)},
    )
    return options
  }
  function confirmRemoval(message: Message, moderate: boolean) {
    return dialog.confirm({
      title:moderate?'Remove message':'Delete message',description:'The original message will be removed from the conversation.',
      confirmLabel:moderate?'Remove message':'Delete message',destructive:true,requiredReason:moderate?'Reason':undefined,
    },async (reason) => {
      try { await mutate(moderate?'moderate':'delete',{p_id:message.id,p_version:message.version,p_body:reason??null}); messageChanged() }
      catch { throw new Error('Could not remove the message. Refresh and try again.') }
    })
  }
  const goBack = <IconButton label="Back to inbox" className="cm-back" onClick={back}><ArrowLeft size={19} /></IconButton>
  if (!data) return <section className="cm-conversation"><header className="cm-conversation-header">{goBack}<h2>Conversation</h2></header>
    {result?.error ? <ResultState kind="error" retry={() => refresh(value=>value+1)}>{result.error}</ResultState> : <ResultState kind="loading">Loading messages…</ResultState>}
  </section>
  const thread = data.thread
  return <section className="cm-conversation" aria-label={thread.name}>
    <header className="cm-conversation-header">{goBack}<ThreadAvatar thread={thread} userId={userId} /><div><h2>{thread.name}</h2><small>{labels[thread.kind]}</small></div>
      {thread.kind==='group' && <ContextMenu label="Club conversation actions" actions={[{label:'Open club',to:'/clubs/'+thread.subject}]} />}
      {scope==='student' && thread.kind==='marketplace' && <ContextMenu label="Marketplace conversation actions" actions={[
        {label:'Report conversation',icon:<Flag size={16}/>,run:()=>setMarketplaceReport({
          kind:'conversation',scope:id,excerpt:thread.context,messages:messages?.filter(row=>!row.removed),
        })},
        ...(thread.seller!==userId ? [{label:'Report listing',run:()=>setMarketplaceReport({kind:'listing',scope:thread.subject,excerpt:thread.context})}] : []),
      ]}/>}
    </header>
    {thread.kind==='marketplace' && <div className="cm-context">
      {thread.seller && thread.cover_path && safePhotoPaths(thread.seller,[thread.cover_path]).length>0 && <ListingPhoto path={thread.cover_path} alt="" />}
      <div><strong>{thread.context}</strong><small>{typeof thread.price==='number' && formatPrice(thread.price)+' · '}{thread.listing_status}</small>
        {data.meetup?.location && <small>{data.meetup.location}{data.meetup.instructions && ` · ${data.meetup.instructions}`}</small>}
        {data.can_write && <small>Meet on campus. Inspect the item before payment and never pay in advance.</small>}</div>
      {thread.listing_status!=='Deleted' && <Link className="cl-button" to={'/marketplace/'+thread.subject}>Open listing</Link>}
    </div>}
    {scope==='club' && data.invitee && <div className="cm-context"><span>{thread.context}</span><Link className="cl-button"
      state={{membershipContact:{id:data.invitee,name:thread.name}}} to={'/clubs/'+thread.subject+'/invitations'}>Invite to club</Link></div>}
    <div className="cm-history" ref={history} tabIndex={0} aria-label="Message history">
      {data.earlier && messages?.[0] && <ActionButton onClick={()=>move({before:messages[0].id})}>Earlier messages</ActionButton>}
      {!messages?.length && <ResultState kind="empty">No messages yet.</ResultState>}
      {messages?.map((message,index) => {
        const menu = actions(message)
        const day = localDate.format(new Date(message.created))
        const grouped = index>0 && messages[index-1].own===message.own && messages[index-1].author===message.author &&
          Date.parse(message.created)-Date.parse(messages[index-1].created)<120_000
        return <Fragment key={message.id}>
          {(index===0 || day!==localDate.format(new Date(messages[index-1].created))) && <p className="cm-day">{day}</p>}
          {entryMarker===message.id && <p className="cm-day cm-marker">New messages</p>}
          <article className="cm-message" data-message={message.id} data-own={message.own} data-unread={message.unread && !message.removed}
            aria-label={message.own?'Your message':'Message from '+message.author}>
            {!message.own && <PeerAvatar name={message.author} className={grouped?'cm-avatar-spacer':''}
              photo={grouped || message.removed ? undefined : avatars?.get(message.id)} />}
            <div className="cm-bubble">
              {!message.own && !grouped && <strong>{thread.kind==='university' && scope==='student' ? 'University Administration' : message.author}{message.author_role && <small> · {message.author_role}</small>}</strong>}
              {message.has_quote && <blockquote>{message.quote && !message.quote.removed ? <><strong>{message.quote.author}</strong><span>{message.quote.body}</span></> : 'Original message unavailable.'}</blockquote>}
              <p>{unavailable(message)}</p><small><time dateTime={message.created}>{localTime.format(new Date(message.created))}</time>{message.edited && !message.removed && ' · Edited'}</small>
            </div>
            {!!menu.length && <ContextMenu label={'Actions for '+(message.own?'your message':message.author+'’s message')} actions={menu} />}
          </article>
        </Fragment>
      })}
      {data.later && messages?.length && <ActionButton onClick={()=>move({after:messages[messages.length-1].id})}><ArrowDown size={16} />Newer messages</ActionButton>}
    </div>
    {data.can_write ? <form className="cm-composer" onSubmit={event=>void submit(event)}>
      {(reply||edit) && <div className="cm-compose-context"><span>{edit?'Editing message':'Reply to '+reply?.author}{reply && <small>{reply.body}</small>}</span>
        <IconButton label={edit?'Cancel edit':'Cancel reply'} onClick={()=>{ if(edit) setDraft(''); setEdit(undefined); setReply(undefined) }}><X size={17} /></IconButton></div>}
      <div className="cm-compose-row"><textarea ref={field} value={draft} onChange={event=>setDraft(event.target.value)} aria-label="Message"
        placeholder="Write a message" rows={1} maxLength={4000} disabled={sending} />
        <IconButton type="submit" label={edit?'Save changes':'Send message'} disabled={!draft.trim()||sending}><Send size={18} /></IconButton></div>
      {problem && <small role="alert">{problem}</small>}{(sending || notice) && <small role="status">{sending?'Sending…':notice}</small>}
    </form> : <p className="cm-read-only">This conversation is read-only.</p>}
    {dialog.dialog}
    {report && <ReportDialog message={report} close={()=>setReport(undefined)} submit={(reason, explanation)=>mutate('report',{p_id:report.id,p_body:reason,p_explanation:explanation})} />}
    {marketplaceReport && <ContentReportDialog target={marketplaceReport} close={()=>setMarketplaceReport(undefined)}/>}
  </section>
}

function MessageDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() },[])
  return <dialog ref={ref} className="cl-confirmation cm-dialog" aria-label={title} onCancel={event=>{event.preventDefault();close()}}>
    <header><h2>{title}</h2><IconButton label="Close" onClick={close}><X size={18} /></IconButton></header>{children}
  </dialog>
}

function OfficialCompose({ close, open }: { close:()=>void;open:(id:string)=>void }) {
  const [query,setQuery]=useState('')
  const [page,setPage]=useState(0)
  const [target,setTarget]=useState<Recipient>()
  const [draft,setDraft]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(false)
  const key=useRef('')
  const load=useCallback((signal:AbortSignal)=>query.trim().length<2 ? Promise.resolve([]) :
    messagesRpc<Recipient[]>('lookup_official_message_students',{p_search:query,p_offset:page*15},signal),[query,page])
  const results=useAsyncLoad(load,'Could not look up students.',0,200)
  async function submit(event:FormEvent) {
    event.preventDefault()
    if(!target||!draft.trim()||busy) return
    if(!key.current) key.current=crypto.randomUUID()
    setBusy(true);setError(false)
    try {
      const id=await openMessage('university',target.id,target.id)
      await messagesRpc('campuslink_message_mutation',{p_scope:'administrator',p_club:null,p_thread:id,p_action:'send',p_body:draft,p_request:key.current})
      messageChanged();open(id)
    } catch {setError(true)}
    finally {setBusy(false)}
  }
  return <MessageDialog close={close} title="New official message"><form onSubmit={event=>void submit(event)}>
    <label className="cl-field">Student name or exact Student ID<input value={query} onChange={event=>{setQuery(event.target.value);setPage(0);setTarget(undefined);key.current=''}} maxLength={120} /></label>
    {results?.error && <p role="alert">{results.error}</p>}
    {target ? <p>To <strong>{target.name}</strong> <ActionButton onClick={()=>setTarget(undefined)}>Change recipient</ActionButton></p> :
      <div className="cm-recipient-list">{results?.data?.slice(0,15).map(row=><button key={row.id} type="button" onClick={()=>{setTarget(row);key.current=''}}><VisualAvatar name={row.name} /><span><strong>{row.name}</strong><small>{[row.student_id,row.course].filter(Boolean).join(' · ')}</small></span></button>)}</div>}
    {!target && query.trim().length>=2 && results?.data?.length===0 && <p>No matching students.</p>}
    {!target && <CompactPages page={page} more={(results?.data?.length??0)>15} change={setPage} />}
    <label className="cl-field">Message<textarea value={draft} onChange={event=>{setDraft(event.target.value);key.current=''}} maxLength={4000} /></label>
    {error && <p role="alert">Could not send the message. Your text is ready to retry.</p>}
    <div className="cl-confirmation-actions"><ActionButton onClick={close}>Cancel</ActionButton><ActionButton type="submit" variant="primary" disabled={!target||!draft.trim()||busy}>{busy?'Sending…':'Send'}</ActionButton></div>
  </form></MessageDialog>
}
function ReportDialog({ message,close,submit }: { message:Message; close:()=>void; submit:(reason:string,explanation:string)=>Promise<unknown> }) {
  const [status,setStatus]=useState<'idle'|'busy'|'error'|'done'>('idle')
  const [reason,setReason]=useState('')
  const [explanation,setExplanation]=useState('')
  async function send(event:FormEvent) {
    event.preventDefault()
    if (!reason||status==='busy') return
    setStatus('busy')
    try {await submit(reason,explanation);setStatus('done')} catch {setStatus('error')}
  }
  return <MessageDialog close={close} title="Report message">{status==='done' ? <p role="status">Report submitted.</p> : <form onSubmit={event=>void send(event)}>
    <blockquote>{message.body}</blockquote>
    <label className="cl-field">Reason<select required value={reason} onChange={event=>setReason(event.target.value)}>
      <option value="">Choose a reason</option>{['Harassment','Unwanted contact','Scam or impersonation','Other harmful content'].map(value=><option key={value}>{value}</option>)}</select></label>
    <label className="cl-field">Explanation (optional)<textarea value={explanation} maxLength={2000} onChange={event=>setExplanation(event.target.value)} /></label>
    {status==='error' && <p role="alert">Could not submit the report.</p>}
    <div className="cl-confirmation-actions"><ActionButton onClick={close}>Cancel</ActionButton><ActionButton type="submit" variant="primary" disabled={status==='busy'||!reason}>Submit report</ActionButton></div>
  </form>}</MessageDialog>
}
function MessageReports() {
  const [search,setSearch]=useState('')
  const [page,setPage]=useState(0)
  const [revision,refresh]=useState(0)
  const [active,setActive]=useState<Report>()
  const load=useCallback((signal:AbortSignal)=>messagesRpc<Report[]>('campuslink_message_reports',{p_search:search,p_offset:page*30},signal),[search,page])
  const read=useAsyncLoad(load,'Could not load reports.',revision,160)
  return <section className="cm-reports"><header><h2>Message Reports</h2><CompactSearch label="Search report reasons" change={value=>{setSearch(value);setPage(0)}} value={search} /></header>
    <p><Link to="/clubs/admin/reports?module=marketplace">Marketplace reports and investigations</Link></p>
    {!read && <ResultState kind="loading">Loading reports…</ResultState>}
    {read?.error && <ResultState kind="error" retry={()=>refresh(value=>value+1)}>{read.error}</ResultState>}
    {read?.data?.length===0 && <ResultState kind="empty">No reports found.</ResultState>}
    {read?.data?.slice(0,30).map(row=><button type="button" className="cm-report-record" key={row.id} onClick={()=>setActive(row)}><strong>{row.reason}</strong><small>{labels[row.kind as Thread['kind']]} · {localDate.format(new Date(row.created_at))}</small></button>)}
    <CompactPages page={page} more={(read?.data?.length??0)>30} change={setPage} />
    {active && <MessageDialog title={active.reason} close={()=>setActive(undefined)}><p>{localDate.format(new Date(active.created_at))}</p>
      <blockquote>{active.body??'Message unavailable.'}</blockquote>{active.explanation && <p>{active.explanation}</p>}</MessageDialog>}
  </section>
}
