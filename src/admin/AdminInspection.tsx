import { useCallback, useState, type ReactNode } from 'react'
import { ArrowDownUp, ArrowLeft, CalendarDays, Filter, RefreshCw } from 'lucide-react'
import { Link, Route, Routes, useParams, useSearchParams } from 'react-router-dom'
import { CompactPages, CompactSearch, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ContextMenu } from '../ui/ContextMenu'
import { ResultState, StatusBadge } from '../ui/InteractionControls'
import { ManagementRecord } from '../ui/ManagementRecord'
import { governanceAccountsEnabled } from '../auth/accountContext'
import { VisualAvatar } from '../ui/VisualMedia'
import useAsyncLoad from '../lib/useAsyncLoad'
import MessageAction from '../messaging/MessageAction'
import { messagesRpc } from '../messaging/messagingApi'
import { categories, formatPrice, statuses, type Listing } from '../marketplace/listing'
import { ListingSeller, ListingStatus } from '../marketplace/ListingPresentation'
import ListingPhoto from '../marketplace/ListingPhoto'
import { safePhotoPaths } from '../marketplace/marketplaceApi'
import './admin-inspection.css'
import { MarketplaceGovernance, MeetupCatalog, SellerRestrictions } from './MarketplaceGovernance'
import StudentGovernanceOverview from './StudentGovernanceOverview'
import type { StudentRecord as Student } from '../governance/governanceApi'

type AdminListing = {id:string; seller_id:string; seller_name:string|null; title:string; description:string|null; category:string;
  price:number; item_condition:string; status:Listing['status']; image_paths:string[]|null; created_at:string}
type AuditRecord = {key:string; category:string; action:string; entity:string; actor:string; recorded_at:string; outcome:string; destination:string}
type Inspection = 'students'|'marketplace'|'audit'
const titles = {students:'Students',marketplace:'Marketplace',audit:'Audit Logs'} satisfies Record<Inspection,string>
const adminBase='/clubs/admin/'
const fullDate = new Intl.DateTimeFormat('en-MY',{timeZone:'Asia/Kuala_Lumpur',dateStyle:'medium',timeStyle:'short'})
const malaysiaDay = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',dateStyle:'short'})
const pageSize=30
const isId=(value:string)=>/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)

export default function AdminInspection({kind}:{kind:Inspection}) {
  return <section className="admin-inspection"><Routes>
    <Route index element={<Directory kind={kind} />} />
    {kind==='students' && <Route path=":id" element={<StudentDetail />} />}
    {kind==='marketplace' && <Route path=":id" element={<ListingDetail />} />}
    {kind==='marketplace' && <Route path="meetup" element={<MeetupCatalog />} />}
    <Route path="*" element={<ResultState kind="empty">This page is unavailable.</ResultState>} />
  </Routes></section>
}

function Directory({kind}:{kind:Inspection}) {
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState('')
  const [status,setStatus]=useState('')
  const [date,setDate]=useState('')
  const [course,setCourse]=useState('')
  const [sort,setSort]=useState(kind==='students'?'name':'recent')
  const [page,setPage]=useState(0)
  const [revision,refresh]=useState(0)
  const [params]=useSearchParams()
  const requestedAnnouncement=params.get('announcement')??''
  const announcement=isId(requestedAnnouncement)?requestedAnnouncement:null
  const load=useCallback(async (signal:AbortSignal)=>{
    const base={p_search:search,p_offset:page*pageSize}
    if(kind==='students') return {students:await messagesRpc<Student[]>('campuslink_admin_students',{...base,p_course:course||null,p_sort:sort},signal)}
    if(kind==='marketplace') return {listings:await messagesRpc<AdminListing[]>('campuslink_admin_marketplace',{...base,p_category:category||null,p_status:status||null,p_sort:sort},signal)}
    const lower=date?malaysiaDay.format(Date.now()-(Number(date)-1)*86_400_000)+'T00:00:00+08:00':null
    return {audit:await messagesRpc<AuditRecord[]>('campuslink_admin_audit',{...base,p_category:category||null,p_from:lower,p_announcement:announcement},signal)}
  },[kind,search,page,course,sort,category,status,date,announcement])
  const programmeLoad=useCallback((signal:AbortSignal)=>kind==='students'?messagesRpc<string[]>('campuslink_admin_programmes',{},signal):Promise.resolve([]),[kind])
  const programmes=useAsyncLoad(programmeLoad,'Could not load programmes.',revision)
  const read=useAsyncLoad(load,'Could not load '+titles[kind].toLowerCase()+'.',revision,150)
  const count=read?.data?.students?.length??read?.data?.listings?.length??read?.data?.audit?.length??0
  const retry=()=>refresh(value=>value+1)
  const select=(set:(value:string)=>void)=>(value:string)=>{set(value);setPage(0)}
  const heading=announcement?'Announcement history':kind==='audit' && params.has('legacy')?'Legacy audit history':titles[kind]
  return <>
    <header className="ai-header"><h1>{heading}</h1>{announcement && governanceAccountsEnabled &&
      <Link to={`/clubs/admin/audit?history_type=university_announcement&history_id=${announcement}`}>Full history</Link>}
      <IconButton label={'Refresh '+titles[kind].toLowerCase()} onClick={retry}><RefreshCw size={18} /></IconButton></header>
    <CompactToolbar aria-label={heading+' controls'}>
      {kind==='marketplace' && <Link to={adminBase+'marketplace/meetup'}>Meetup locations</Link>}
      <CompactSearch label={kind==='students'?'Search name or exact Student ID':'Search '+titles[kind].toLowerCase()} value={search} change={select(setSearch)} />
      {kind==='students' && <>
        <Menu label="Filter programmes" icon={<Filter size={17} />} values={[['','All programmes'],...(programmes?.data??[]).map(name=>[name,name] as const)]}
          current={course} change={select(setCourse)} />
        <Menu label="Sort students" icon={<ArrowDownUp size={17} />} values={ [['name','Name A–Z'],['name_desc','Name Z–A']] } current={sort} change={select(setSort)} />
      </>}
      {kind==='marketplace' && <>
        <Menu label="Filter listing categories" icon={<Filter size={17} />} values={[['','All categories'],...categories.map(name=>[name,name] as const)]} current={category} change={select(setCategory)} />
        <Menu label="Filter listing status" icon={<Filter size={17} />} values={[['','All statuses'],...statuses.map(name=>[name,name] as const)]} current={status} change={select(setStatus)} />
        <Menu label="Sort listings" icon={<ArrowDownUp size={17} />} values={ [['recent','Newest first'],['price_asc','Lowest price'],['price_desc','Highest price']] } current={sort} change={select(setSort)} />
      </>}
      {kind==='audit' && <>
        {!announcement && <Menu label="Filter audit categories" icon={<Filter size={17} />} values={[['','All categories'],...['Clubs','Leadership','Events','Venues','Moderation','Forums','Announcements'].map(name=>[name,name] as const)]} current={category} change={select(setCategory)} />}
        <Menu label="Filter audit dates" icon={<CalendarDays size={17} />} values={ [['','All dates'],['1','Today (Malaysia)'],['7','Last 7 days'],['30','Last 30 days']] } current={date} change={select(setDate)} />
      </>}
    </CompactToolbar>
    {kind==='audit' && params.has('legacy') && <p className="ai-audit-legacy">Historical authority and original actor names are unavailable for some legacy records.</p>}
    {kind==='students'&&programmes?.error && <small role="status">Programme filters are temporarily unavailable.</small>}
    {!read && <ResultState kind="loading">Loading {titles[kind].toLowerCase()}…</ResultState>}
    {read?.error && <ResultState kind="error" retry={retry}>{read.error}</ResultState>}
    {read?.data&&count===0 && <ResultState kind="empty">No matching records.</ResultState>}
    <div className="ai-records">
      {read?.data?.students?.slice(0,pageSize).map(row=><ManagementRecord key={row.id} heading="h2" title={studentName(row)}
        to={adminBase+'students/'+row.id} identity={<VisualAvatar name={row.name} />}
        meta={[row.student_id,row.course].filter(Boolean).join(' · ')} status={<StudentStatus row={row} />}
        actions={row.can_message && <MessageAction kind="university" subject={row.id} contact={row.id} scope="administrator" label={'Official message to '+studentName(row)} iconOnly />} />)}
      {read?.data?.listings?.slice(0,pageSize).map(row=><ManagementRecord key={row.id} heading="h2" title={row.title}
        to={adminBase+'marketplace/'+row.id} identity={<ListingPhoto path={safePhotoPaths(row.seller_id,row.image_paths)[0]} alt="" />}
        meta={row.seller_name??'Seller unavailable'} status={<><strong>{formatPrice(row.price)}</strong><ListingStatus status={row.status} /></>} />)}
      {read?.data?.audit?.slice(0,pageSize).map(row=><ManagementRecord key={row.key} heading="h2" title={row.action}
        to={row.destination} meta={<>{row.entity} · {row.actor} · <time dateTime={row.recorded_at}>{fullDate.format(new Date(row.recorded_at))}</time></>}
        status={<StatusBadge state={row.outcome.toLowerCase()}>{row.outcome}</StatusBadge>} />)}
    </div>
    <CompactPages page={page} more={count>pageSize} change={setPage} />
  </>
}
function Menu({label,icon,values,current,change}:{label:string;icon:ReactNode;values:readonly (readonly [string,string])[];current:string;change:(value:string)=>void}) {
  return <ContextMenu label={label} triggerIcon={icon} actions={values.map(([value,text])=>({label:text,checked:value===current,run:()=>change(value)}))} />
}
const studentName=(row:Student)=>row.name??'Name not provided'
function StudentStatus({row}:{row:Student}) {
  return <StatusBadge state={row.account_state} tone={row.account_state==='verified'?'success':row.account_state==='suspended'?'error':'warning'}>
    {row.account_state==='verified'?'Verified student':row.account_state==='suspended'?'Suspended':
      row.account_state==='incomplete'?'Profile incomplete':'Email unverified'}
  </StatusBadge>
}
function StudentDetail() {
  const {id=''}=useParams()
  if (governanceAccountsEnabled) return <div className="ai-detail"><Back kind="students" />
    {isId(id) ? <StudentGovernanceOverview key={id} studentId={id} identity={row => <StudentIdentity row={row} />} /> :
      <ResultState kind="empty">This record is unavailable.</ResultState>}
  </div>
  return <LegacyStudentDetail id={id} />
}
function LegacyStudentDetail({id}:{id:string}) {
  const [revision,refresh]=useState(0)
  const load=useCallback((signal:AbortSignal)=>isId(id)?messagesRpc<Student[]>('campuslink_admin_students',{p_id:id},signal):Promise.resolve([]),[id])
  const read=useAsyncLoad(load,'Could not load this student.',revision)
  const row=read?.data?.[0]
  return <div className="ai-detail"><Back kind="students" />
    <ReadState read={read} refresh={()=>refresh(value=>value+1)} />
    {row && <article><StudentIdentity row={row} />
      <SellerRestrictions key={row.id} studentId={row.id}/>
    </article>}
  </div>
}
function StudentIdentity({row}:{row:Student}) {
  return <div><header className="ai-detail-header"><VisualAvatar name={row.name} /><div><h1>{studentName(row)}</h1><StudentStatus row={row} /></div>
    {row.can_message&&<MessageAction kind="university" subject={row.id} contact={row.id} scope="administrator" label="Official message" />}</header>
    <dl className="ai-facts">
      <div><dt>Student ID</dt><dd>{row.student_id??'Unavailable'}</dd></div>
      <div><dt>University email</dt><dd>{row.email??'Unavailable'}</dd></div>
      <div><dt>Programme</dt><dd>{row.course??'Unavailable'}</dd></div>
      <div><dt>University</dt><dd>{row.university??'Unavailable'}</dd></div>
    </dl></div>
}
function ListingDetail() {
  const {id=''}=useParams()
  const [revision,refresh]=useState(0)
  const load=useCallback((signal:AbortSignal)=>isId(id)?messagesRpc<AdminListing[]>('campuslink_admin_marketplace',{p_id:id},signal):Promise.resolve([]),[id])
  const read=useAsyncLoad(load,'Could not load this listing.',revision)
  const row=read?.data?.[0]
  const paths=row?safePhotoPaths(row.seller_id,row.image_paths):[]
  return <div className="ai-detail"><Back kind="marketplace" />
    <ReadState read={read} refresh={()=>refresh(value=>value+1)} />
    {row && <article>
      <header className="ai-detail-header"><div><h1>{row.title}</h1><strong className="ai-price">{formatPrice(row.price)}</strong></div><ListingStatus status={row.status} /></header>
      {paths.length>0 && <div className="ai-photos" aria-label="Listing photographs">{paths.map((path,index)=>
        <ListingPhoto key={path} path={path} alt={row.title+' · Photo '+(index+1)} />)}</div>}
      <h2>Description</h2><p className="ai-description">{row.description}</p>
      <MarketplaceGovernance listingId={row.id}/>
      <dl className="ai-facts">
        <div><dt>Category</dt><dd>{row.category}</dd></div><div><dt>Condition</dt><dd>{row.item_condition}</dd></div>
        <div><dt>Seller</dt><dd><ListingSeller name={row.seller_name??undefined} /></dd></div>
        <div><dt>Listing created</dt><dd><time dateTime={row.created_at}>{fullDate.format(new Date(row.created_at))}</time></dd></div>
      </dl>
    </article>}
  </div>
}
function Back({kind}:{kind:'students'|'marketplace'}) {
  return <Link to={adminBase+kind} className="cl-button" data-variant="ghost"><ArrowLeft size={17} aria-hidden="true" />{titles[kind]}</Link>
}
function ReadState({read,refresh}:{read:{data?:unknown[];error?:string}|undefined;refresh:()=>void}) {
  if(!read) return <ResultState kind="loading">Loading record…</ResultState>
  if(read.error) return <ResultState kind="error" retry={refresh}>{read.error}</ResultState>
  if(!read.data?.length) return <ResultState kind="empty">This record is unavailable.</ResultState>
  return null
}
