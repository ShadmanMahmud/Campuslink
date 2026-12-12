import { useCallback, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Filter, Megaphone, Pencil, Plus, RefreshCw, Archive } from 'lucide-react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { listAnnouncements, saveAnnouncement as save, type Announcement } from './universityAnnouncementsApi'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ContextMenu } from '../ui/ContextMenu'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { useConfirmation } from '../ui/useConfirmation'
import './university-announcements.css'

const dateFormat=new Intl.DateTimeFormat('en-MY',{timeZone:'Asia/Kuala_Lumpur',dateStyle:'medium',timeStyle:'short'})
const date=(row:Announcement)=>dateFormat.format(new Date(row.published_at??row.created_at))
export const announcementPath='/announcements'
const adminPath='/clubs/admin/university-announcements'
const statuses=['all','draft','published','archived']
function Status({row}:{row:Announcement}) {
  return <span className="ua-status" data-status={row.status}>{row.status}</span>
}

export default function UniversityAnnouncements({admin=false}:{admin?:boolean}) {
  const base=admin?adminPath:announcementPath
  return <section className="ua-page"><Routes>
    <Route index element={<Directory admin={admin} base={base} />} />
    {admin && <Route path="new" element={<Editor base={base} />} />}
    <Route path=":id/*" element={<Record admin={admin} base={base} />} />
  </Routes></section>
}
function Directory({admin,base}:{admin:boolean;base:string}) {
  const [query,setQuery]=useState('')
  const [status,setStatus]=useState('all')
  const [page,setPage]=useState(0)
  const [revision,refresh]=useState(0)
  const load=useCallback((signal:AbortSignal)=>listAnnouncements(signal,admin,21,null,query,status,page*20),[admin,page,query,status])
  const read=useAsyncLoad(load,'Could not load official announcements.',revision,150)
  return <>
    <header className="ua-header"><h1>Official Announcements</h1>{admin && <Link to={base+'/new'} className="cl-button" data-variant="primary"><Plus size={17} />Create announcement</Link>}</header>
    <CompactToolbar aria-label="Announcement controls">
      <CompactSearch label="Search announcements" value={query} change={value=>{setPage(0);setQuery(value)}} />
      {admin && <ContextMenu label="Filter announcement status" triggerIcon={<Filter size={17} />} actions={statuses.map(value=>({label:value[0].toUpperCase()+value.slice(1),checked:value===status,run:()=>{setPage(0);setStatus(value)}}))} />}
      <IconButton label="Refresh announcements" onClick={()=>refresh(value=>value+1)}><RefreshCw size={17} /></IconButton>
    </CompactToolbar>
    {!read && <ResultState kind="loading">Loading announcements…</ResultState>}
    {read?.error && <ResultState kind="error" retry={()=>refresh(value=>value+1)}>{read.error}</ResultState>}
    {read?.data?.length===0 && <ResultState kind="empty">No announcements found.</ResultState>}
    <ul className="ua-list">{read?.data?.slice(0,20).map(row=><li key={row.id}>
      <Link to={base+'/'+row.id}><strong>{row.title}</strong><small>{date(row)}</small></Link>
      {admin && <><Status row={row} />{row.status!=='archived' && <ContextMenu label={'Actions for '+row.title} actions={[{label:'Edit announcement',to:base+'/'+row.id+'/edit',icon:<Pencil size={16} />}]} />}</>}
    </li>)}</ul>
    <CompactPages page={page} more={(read?.data?.length??0)>20} change={setPage} />
  </>
}
function Record({admin,base}:{admin:boolean;base:string}) {
  const {id='', '*':action}=useParams()
  const [revision,refresh]=useState(0)
  const dialog=useConfirmation()
  const load=useCallback((signal:AbortSignal)=>/^[a-f\d-]{36}$/i.test(id)?listAnnouncements(signal,admin,1,id):Promise.resolve([]),[admin,id])
  const read=useAsyncLoad(load,'Could not load this announcement.',revision)
  const row=read?.data?.[0]
  if(admin && action==='edit' && row && row.status!=='archived') return <Editor key={row.id} base={base} initial={row} />
  return <>
    <Link to={base} className="cl-button" data-variant="ghost"><ArrowLeft size={17} aria-hidden="true" />Announcements</Link>
    {!read && <ResultState kind="loading">Loading announcement…</ResultState>}
    {read?.error && <ResultState kind="error" retry={()=>refresh(value=>value+1)}>{read.error}</ResultState>}
    {read?.data && !row && <ResultState kind="empty">This announcement is unavailable.</ResultState>}
    {row && <article className="ua-record">
      <header className="ua-header"><small><Megaphone size={16} aria-hidden="true" />University Administration · {date(row)}</small>
        {admin && row.status!=='archived' && <ContextMenu label="Announcement actions" actions={[
          {label:'Edit announcement',to:base+'/'+row.id+'/edit',icon:<Pencil size={16} />},
          ...(row.status==='published'?[{label:'Archive announcement',icon:<Archive size={16} />,destructive:true,run:()=>void dialog.confirm({
            title:'Archive announcement',description:'This announcement will be removed from student discovery.',confirmLabel:'Archive',destructive:true,requiredReason:'Archive reason',
          },async reason=>{await save(row.id,row.version,'archive',undefined,undefined,reason);refresh(value=>value+1)})}]:[]),
        ]} />}
      </header>
      {admin && <><Status row={row} /> <Link className="cl-button" data-variant="ghost" to={'/clubs/admin/audit?announcement='+row.id}>History</Link></>}
      <h1>{row.title}</h1><p className="ua-body">{row.body}</p>
    </article>}{dialog.dialog}
  </>
}
function Editor({base,initial}:{base:string;initial?:Announcement}) {
  const navigate=useNavigate()
  const [title,setTitle]=useState(initial?.title??'')
  const [body,setBody]=useState(initial?.body??'')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const id=useRef(initial?.id)
  const confirmation=useConfirmation()
  const published=initial?.status==='published'
  async function apply(action:string) {
    if (!id.current) id.current=crypto.randomUUID()
    setBusy(true);setError('')
    try {
      const result=await save(id.current,initial?.version??0,action,title,body)
      void navigate(base+'/'+result)
    } catch {setError('Could not save the announcement. Check its current status before retrying.');return false}
    finally {setBusy(false)}
    return true
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const publish=(event.nativeEvent as SubmitEvent).submitter?.getAttribute('data-publish')==='true'
    if (title.trim().length<3||body.trim().length<3) {setError('Enter a title and announcement content.');return}
    if (publish) void confirmation.confirm({
      title:'Publish announcement',description:'This announcement will be visible to verified CampusLink students.',confirmLabel:'Publish announcement',
    },async()=>{if(!await apply('publish')) throw new Error('Could not publish.')})
    else void apply(published?'edit':'draft')
  }
  return <div className="ua-editor">
    <h1>{initial?'Edit announcement':'Create announcement'}</h1>
    <form onSubmit={submit}>
      <label className="cl-field">Announcement title<input autoComplete="off" value={title} onChange={event=>setTitle(event.target.value)} maxLength={160} required /></label>
      <label className="cl-field">Announcement content<textarea rows={8} value={body} onChange={event=>setBody(event.target.value)} maxLength={12000} required /></label>
      {error && <p role="alert">{error}</p>}
      <div className="ua-actions"><Link to={initial?base+'/'+initial.id:base} className="cl-button" data-variant="ghost">Cancel</Link>
        <ActionButton type="submit" disabled={busy} variant={published?'primary':'secondary'}>{published?'Save changes':'Save draft'}</ActionButton>
        {!published && <ActionButton type="submit" data-publish="true" variant="primary" disabled={busy}>Publish announcement</ActionButton>}</div>
    </form>{confirmation.dialog}
  </div>
}
