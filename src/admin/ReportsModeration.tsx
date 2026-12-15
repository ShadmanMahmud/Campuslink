import { useCallback,useState,type FormEvent } from 'react'
import { ArrowLeft,Filter,RefreshCw } from 'lucide-react'
import { Link,Route,Routes,useLocation,useParams,useSearchParams } from 'react-router-dom'
import { messagesRpc } from '../messaging/messagingApi'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ActionButton,ResultState,StatusBadge,TabNavigation } from '../ui/InteractionControls'
import { CompactPages,CompactSearch,CompactToolbar,IconButton } from '../ui/CompactControls'
import { useConfirmation } from '../ui/useConfirmation'
import ListingPhoto from '../marketplace/ListingPhoto'
import { safePhotoPaths } from '../marketplace/marketplaceApi'
import { forumReasons,marketplaceReasons,reportError,type ReportKind } from '../moderation/reportingModel'
import { governanceAccountsEnabled } from '../auth/accountContext'
import { GovernanceDecisionForm, type DecisionInput } from '../governance/GovernanceControls'
import { appealsPath } from '../governance/governanceApi'
import AdministratorAppeals from './AdministratorAppeals'
import './ReportsModeration.css'

const root='/clubs/admin/reports'
const statuses={pending:'Pending',under_review:'Under review',resolved:'Resolved',dismissed:'Dismissed'} as const
type Status=keyof typeof statuses
const targetLabels:Record<ReportKind,string>={listing:'Listing',conversation:'Marketplace conversation',message:'Marketplace message',question:'Forum thread',reply:'Forum reply'}
type RecordRow={id:string;title:string;status:Status;target_kind:ReportKind;updated_at:string}
type CaseRow=RecordRow & {student:string;report_count:number;reviewer_name:string|null;awaiting_evidence:number}
type Queue={cases:CaseRow[];counts:Partial<Record<Status,number>>;reviewers:{id:string;name:string}[]}
type Decision={id:string;action:string;entity_type:string;reason:string|null;actor_name:string|null;actor_authority:string;
  recorded_at:string;protected:boolean;reverses_id:string|null;investigation_id:string|null;after_values:Snapshot}
type Snapshot={title?:string;body?:string;description?:string;author?:string;version?:string|number;course?:string;module?:string;
  question?:string;locked_at?:string|null;archived_at?:string|null;hidden_at?:string|null;removed_at?:string|null;
  removed?:string|null;status?:string;listing_status?:string;moderation_state?:string;available?:boolean;case_outcome?:string;
  meetup_location_name?:string|null;participant_role?:'reporting_participant'|'reported_participant'}
type Report={id:string;reason:string;recorded_at:string;has_snapshot:boolean;awaiting_review:boolean}
type MarketplaceCaseState={listing_id:string;listing_revision:string;status:string;moderation:string;meetup_ready:boolean;
  restricted:boolean;listing_protected:boolean;seller?:string;selling_decision?:string|null;selling_protected?:boolean;
  restricted_at?:string|null;expires_at?:string|null}
type CaseDetail={id:string;kind:ReportKind;title:string;status:Status;revision:string;student:string|null;student_id:string;
  protected:boolean;can_override:boolean;target:string;scope:string;reports:Report[];related:RecordRow[];
  awaiting_evidence:number;marketplace:MarketplaceCaseState|null;
  decisions:Decision[];current:Snapshot|null;forum_participation:{revision:string;restricted_at:string|null;expires_at:string|null;
    protected:boolean;restricted:boolean}|null}
type Evidence={reason:string;date:string;explanation:string;captured:Snapshot|null;listing:Snapshot|null;
  listing_evidence_source:'current_listing'|'conversation_opening'|'legacy_capture'|'unavailable'|null;
  listing_recorded_at:string|null;
  conversation:{message:(Snapshot&{id:string})|null;support:(Snapshot&{id:string})[]}|null;
  image_paths:string[]|null;seller:string|null}

const dateFormat=new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'})
const date=(value:string)=>dateFormat.format(new Date(value))
const caseStatus=(state:Status)=><StatusBadge state={state}>{statuses[state]}</StatusBadge>
const reasons=[...new Set([...marketplaceReasons,...forumReasons])]
const filterKeys=['module','reason','status','from','to','target','student','reviewer','awaiting'] as const
const evidenceLabel=(count:number)=>`${count} ${count===1?'report':'reports'} awaiting review`
const listingSources={current_listing:'Listing visible at the time of reporting',
  conversation_opening:'Listing snapshot from when the conversation opened',legacy_capture:'Retained listing snapshot'}

function FilterSelect({name,label,values,value}:{name:string;label:string;values:readonly (readonly [string,string])[];value:string}) {
  return <label className="cl-field">{label}<select name={name} defaultValue={value}><option value="">Any</option>
    {values.map(([key,copy])=><option key={key} value={key}>{copy}</option>)}
  </select></label>
}

function CaseQueue() {
  const [params,setParams]=useSearchParams()
  const [showFilters,setShowFilters]=useState(false)
  const [revision,refresh]=useState(0)
  const filter=params.toString()
  const search=(params.get('q')??'').slice(0,160)
  const requested=Number(params.get('page')??0)
  const page=Number.isInteger(requested)&&requested>=0&&requested<=33333?requested:0
  const active=filterKeys.some(key=>params.has(key))
  const load=useCallback((signal:AbortSignal)=>{
    const values=new URLSearchParams(filter)
    const reviewer=values.get('reviewer')
    const dateValue=(key:string)=>{const value=values.get(key);return value&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:null}
    return messagesRpc<Queue>('list_moderation_cases',{
      p_module:values.get('module'),p_reason:values.get('reason'),p_status:values.get('status'),
      p_from:dateValue('from'),p_to:dateValue('to'),p_target:values.get('target'),p_student:values.get('student'),
      p_reviewer:reviewer&&/^[0-9a-f-]{36}$/i.test(reviewer)?reviewer:null,
      p_search:(values.get('q')??'').slice(0,160),p_offset:page*30,p_awaiting:values.get('awaiting')==='yes',
    },signal)
  },[filter,page])
  const data=useAsyncLoad(load,'Could not load moderation cases.',revision,150,reportError)
  function change(key:string,value:string) {
    setParams(prior=>{const next=new URLSearchParams(prior);next.delete('page');if(value)next.set(key,value);else next.delete(key);return next},{replace:true})
  }
  function submitFilters(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    setParams(prior=>{
      const next=new URLSearchParams(prior)
      next.delete('page')
      for(const key of filterKeys) { const value=String(form.get(key)??'').trim();if(value)next.set(key,value);else next.delete(key) }
      return next
    })
    setShowFilters(false)
  }
  return <section className="rm-page">
    <header className="rm-heading"><h1>Reports &amp; Moderation</h1><div className="sg-actions">
      {governanceAccountsEnabled && <Link className="cl-button" data-variant="ghost" to={appealsPath}>Student Appeals</Link>}
      <Link to="/clubs/admin/announcements">Club moderation</Link></div></header>
    {data?.data && <ul className="rm-counts" aria-label="Global case counts">{Object.entries(statuses).map(([key,label])=><li key={key}>
      <button type="button" className="cl-button" aria-pressed={params.get('status')===key} onClick={()=>change('status',params.get('status')===key?'':key)}>
        {label} <strong>{data.data?.counts[key as Status]??0}</strong></button>
    </li>)}</ul>}
    <CompactToolbar aria-label="Case search and filters">
      <CompactSearch label="Search cases" value={search} change={value=>change('q',value.slice(0,160))}/>
      <IconButton label={active?'Filters applied':'Filter cases'} aria-expanded={showFilters} onClick={()=>setShowFilters(value=>!value)}><Filter size={17}/></IconButton>
      <IconButton label="Refresh cases" onClick={()=>refresh(value=>value+1)}><RefreshCw size={17}/></IconButton>
    </CompactToolbar>
    {showFilters && <form className="rm-filters" onSubmit={submitFilters}>
      <FilterSelect name="module" label="Module" values={ [['marketplace','Marketplace'],['forums','Academic Forums']] } value={params.get('module')??''}/>
      <FilterSelect name="reason" label="Reason" values={reasons.map(reason=>[reason,reason])} value={params.get('reason')??''}/>
      <FilterSelect name="status" label="Status" values={Object.entries(statuses)} value={params.get('status')??''}/>
      <FilterSelect name="target" label="Content type" values={Object.entries(targetLabels)} value={params.get('target')??''}/>
      <label className="cl-field">From date<input name="from" type="date" defaultValue={params.get('from')??''}/></label>
      <label className="cl-field">Through date<input name="to" type="date" defaultValue={params.get('to')??''}/></label>
      <label className="cl-field">Reported student<input name="student" maxLength={160} defaultValue={params.get('student')??''}/></label>
      <FilterSelect name="reviewer" label="Reviewing administrator" values={data?.data?.reviewers.map(row=>[row.id,row.name])??[]} value={params.get('reviewer')??''}/>
      <FilterSelect name="awaiting" label="Evidence review" values={ [['yes','Reports awaiting review']] } value={params.get('awaiting')??''}/>
      <ActionButton type="submit" variant="primary">Apply filters</ActionButton>
      {active && <ActionButton onClick={()=>{setParams(search?{q:search}:{});setShowFilters(false)}}>Clear filters</ActionButton>}
    </form>}
    {!data && <ResultState kind="loading">Loading cases…</ResultState>}
    {data?.error && <ResultState kind="error" retry={()=>refresh(value=>value+1)}>{data.error}</ResultState>}
    {data?.data?.cases.length===0 && <ResultState kind="empty">No cases match these filters.</ResultState>}
    <ul className="rm-records">{data?.data?.cases.slice(0,30).map(row=><li key={row.id}>
      <Link to={{pathname:root+'/'+row.id,search:filter}}><span><strong>{row.title}</strong>
        <small>{targetLabels[row.target_kind]} · {row.student} · {row.report_count} {row.report_count===1?'report':'reports'}</small>
        <small>{date(row.updated_at)}{row.reviewer_name && ' · '+row.reviewer_name}</small>
        {row.awaiting_evidence>0 && <StatusBadge state="awaiting" tone="info">{evidenceLabel(row.awaiting_evidence)}</StatusBadge>}
      </span>{caseStatus(row.status)}</Link>
    </li>)}</ul>
    {data?.data && <CompactPages label="Case pages" page={page} more={data.data.cases.length>30}
      change={value=>setParams(prior=>{const next=new URLSearchParams(prior);if(value)next.set('page',String(value));else next.delete('page');return next})}/>}
  </section>
}

function ContentSnapshot({data}:{data:Snapshot|null}) {
  if (!data) return <p>Content snapshot unavailable.</p>
  return <div className="rm-snapshot">
    {data.title && <strong>{data.title}</strong>}
    <small>{[data.participant_role==='reporting_participant'?'Reporting participant':
      data.participant_role==='reported_participant'?'Reported participant':data.author,
      data.module,data.course,data.version!==null&&data.version!==undefined?'Version '+data.version:null].filter(Boolean).join(' · ')}</small>
    {(data.body||data.description) && <p>{data.body??data.description}</p>}
    {data.meetup_location_name && <p>Meetup · {data.meetup_location_name}</p>}
    {data.removed||data.removed_at ? <StatusBadge state="removed">Removed</StatusBadge> : null}
    {data.hidden_at && <StatusBadge state="hidden">Hidden</StatusBadge>}
    {data.archived_at && <StatusBadge state="archived">Archived</StatusBadge>}
    {data.locked_at && <StatusBadge state="locked">Replies locked</StatusBadge>}
    {(data.status||data.listing_status) && <StatusBadge state="content">{data.status??data.listing_status}</StatusBadge>}
    {data.moderation_state && data.moderation_state!=='clear' && <StatusBadge state="blocked">{data.moderation_state}</StatusBadge>}
    {data.available===false && <p>Unavailable for sale</p>}
  </div>
}

function CaseEvidence({caseId,report}:{caseId:string;report:Report}) {
  const [opened,setOpened]=useState(false)
  const [revision,refresh]=useState(0)
  const load=useCallback((signal:AbortSignal)=>opened ? messagesRpc<Evidence>('read_moderation_evidence',{p_case:caseId,p_report:report.id},signal) :
    Promise.resolve(null),[opened,caseId,report.id])
  const result=useAsyncLoad(load,'Could not load case evidence.',revision,0,reportError)
  const data=result?.data
  return <article className="rm-panel">
    <h3>{report.reason}</h3><small>{date(report.recorded_at)}</small>
    {report.awaiting_review && <StatusBadge state="awaiting" tone="info">Awaiting review</StatusBadge>}
    {!opened && <ActionButton onClick={()=>setOpened(true)}>View report evidence</ActionButton>}
    {opened && !result && <ResultState kind="loading">Loading report evidence…</ResultState>}
    {result?.error && <ResultState kind="error" retry={()=>refresh(value=>value+1)}>{result.error}</ResultState>}
    {data && <>
      <h4>Allegation</h4><p>{data.explanation||'No explanation was supplied.'}</p>
      {data.captured && <ContentSnapshot data={data.captured}/>}
      {data.listing && <><h4>Captured listing</h4>
        {data.listing_evidence_source && data.listing_evidence_source!=='unavailable' && <small>
          {listingSources[data.listing_evidence_source]}{data.listing_recorded_at && ' · '+date(data.listing_recorded_at)}
        </small>}
        <ContentSnapshot data={data.listing}/>
        {data.seller && <div className="rm-photos">{safePhotoPaths(data.seller,data.image_paths).map(path=><ListingPhoto key={path} path={path} alt="Captured listing photo"/>)}</div>}
      </>}
      {data.listing_evidence_source==='unavailable' && <p>No listing snapshot was available for this report.</p>}
      {data.conversation?.message && <><h4>Reported message</h4><ContentSnapshot data={data.conversation.message}/></>}
      {data.conversation?.support?.length ? <><h4>Supporting messages</h4>
        {data.conversation.support.map(message=><ContentSnapshot key={message.id} data={message}/>)}</> : null}
      {!report.has_snapshot && <p>No version was captured when this report was submitted.</p>}
    </>}
  </article>
}

function useCaseDecision(refresh:()=>void) {
  const confirmation=useConfirmation()
  function decide(label:string,execute:(reason:string)=>Promise<unknown>) {
    void confirmation.confirm({title:label,description:'This decision is recorded in the case history.',confirmLabel:label,requiredReason:'Administrative reason'},async reason=>{
      if(!reason) return false
      try {await execute(reason);refresh();return true} catch (error) {throw new Error(reportError(error))}
    })
  }
  return {decide,dialog:confirmation.dialog}
}

function CaseActions({record,refresh}:{record:CaseDetail;refresh:()=>void}) {
  const {decide,dialog}=useCaseDecision(refresh)
  const [expiration,setExpiration]=useState('')
  const [governanceAction,setGovernanceAction]=useState<{label:string;expires?:boolean;save:(input:DecisionInput)=>Promise<unknown>}>()
  const {id,status,revision,current}=record
  const open=status==='pending'||status==='under_review'
  const forum=record.kind==='question'||record.kind==='reply'
  const participation=record.forum_participation
  const marketplace=record.marketplace
  const caseAction=(action:string,label:string)=>decide(label,reason=>messagesRpc('decide_moderation_case',
    {p_case:id,p_revision:revision,p_action:action,p_reason:reason}))
  const forumAction=(action:string,label:string)=>decide(label,reason=>messagesRpc('moderate_forum_content',
    {p_case:id,p_question:record.scope,p_reply:record.kind==='reply'?record.target:null,p_action:action,p_version:current?.version,p_reason:reason}))
  const marketplaceAction=(action:string,label:string)=>decide(label,reason=>messagesRpc('moderate_marketplace_listing',
    {p_case:id,p_id:marketplace?.listing_id,p_revision:marketplace?.listing_revision,p_decision:action,p_reason:reason}))
  const runSelling=(restrict:boolean,reason:string,expires:string|null,explanation?:string)=>messagesRpc('marketplace_selling_decision',{
    p_case:id,p_seller:marketplace?.seller,p_restrict:restrict,p_reason:reason,p_expected:marketplace?.selling_decision??null,
    p_expires:expires,...(explanation ? {p_student_reason:explanation} : {}),
  })
  const runForum=(action:string,reason:string,expires:string|null,explanation?:string)=>messagesRpc('decide_forum_participation',{
    p_case:id,p_student:record.student_id,p_revision:participation?.revision??null,p_action:action,p_reason:reason,
    p_expires:expires,...(explanation ? {p_student_reason:explanation} : {}),
  })
  function sellingAction(restrict:boolean,label:string) {
    if (governanceAccountsEnabled) setGovernanceAction({label,expires:restrict,save:({reason,expires,explanation})=>runSelling(restrict,reason,expires,explanation)})
    else decide(label,reason=>runSelling(restrict,reason,restrict&&expiration?new Date(expiration).toISOString():null))
  }
  function studentAction(action:string,label:string) {
    if (governanceAccountsEnabled) setGovernanceAction({label,expires:action==='restrict',save:({reason,expires,explanation})=>runForum(action,reason,expires,explanation)})
    else decide(label,reason=>runForum(action,reason,action==='restrict'&&expiration?new Date(expiration).toISOString():null))
  }
  const caseResolution=record.decisions.find(entry=>entry.action==='case_resolved' && entry.investigation_id===id)
  const finding=caseResolution && record.decisions.find(entry=>entry.action==='student_violation_confirmed' &&
    entry.investigation_id===id && entry.after_values.case_outcome===caseResolution.id)
  const withdrawn=finding && record.decisions.some(entry=>entry.reverses_id===finding.id)
  const canRecordFinding=status==='resolved' && record.awaiting_evidence===0 && !finding && (!record.protected||record.can_override)
  return <section className="rm-panel" aria-label="Moderation actions">
    <h3>Case outcome</h3>
    {record.protected && <p>This outcome is protected.</p>}
    {governanceAccountsEnabled && status==='resolved' && <p>{finding ? withdrawn ? 'The confirmed finding was withdrawn.' : 'A policy violation was confirmed.' :
      record.awaiting_evidence>0 ? 'Review new evidence before recording a violation.' : 'No confirmed violation is recorded for this outcome.'}</p>}
    <div className="rm-actions">
      {status==='pending' && <ActionButton onClick={()=>caseAction('review','Start review')}>Start review</ActionButton>}
      {open && <><ActionButton onClick={()=>caseAction('resolve','Resolve case')}>Resolve case</ActionButton>
        <ActionButton onClick={()=>caseAction('dismiss','Dismiss case')}>Dismiss case</ActionButton></>}
      {!open&&(!record.protected||record.can_override)&&<ActionButton onClick={()=>caseAction('reopen','Reopen case')}>Reopen case</ActionButton>}
      {governanceAccountsEnabled && canRecordFinding && <ActionButton onClick={()=>setGovernanceAction({label:'Record confirmed violation',
        save:({reason,explanation})=>messagesRpc('confirm_student_case_violation',{p_case:id,p_revision:revision,p_reason:reason,p_student_reason:explanation})})}>
        Record confirmed violation</ActionButton>}
    </div>
    {open && forum && current && !current.removed_at && <>
      <h3>Forum content</h3>
      <div className="rm-actions">{record.kind==='question' ? <>
        <ActionButton onClick={()=>forumAction(current.archived_at?'restore_thread':'archive',current.archived_at?'Restore thread':'Archive thread')}>
          {current.archived_at?'Restore thread':'Archive thread'}</ActionButton>
        <ActionButton onClick={()=>forumAction(current.locked_at?'unlock':'lock',current.locked_at?'Unlock replies':'Lock replies')}>
          {current.locked_at?'Unlock replies':'Lock replies'}</ActionButton>
      </> : <ActionButton onClick={()=>forumAction(current.hidden_at?'restore_reply':'hide_reply',current.hidden_at?'Restore reply':'Hide reply')}>
        {current.hidden_at?'Restore reply':'Hide reply'}</ActionButton>}</div>
    </>}
    {open && marketplace && <>
      <h3>Marketplace listing</h3>
      {marketplace.listing_protected && !record.can_override ? <p>Super Administrator review is required for listing moderation.</p> : <div className="rm-actions">
        {marketplace.moderation!=='archived' && <ActionButton onClick={()=>marketplaceAction('archived','Archive listing')}>Archive listing</ActionButton>}
        {marketplace.moderation!=='blocked' && <ActionButton onClick={()=>marketplaceAction('blocked','Block listing')}>Block listing</ActionButton>}
        {marketplace.moderation!=='clear' && marketplace.status!=='Sold' && marketplace.meetup_ready && !marketplace.restricted &&
          <ActionButton onClick={()=>marketplaceAction('clear','Clear moderation')}>Clear moderation</ActionButton>}
      </div>}
      {marketplace.moderation!=='clear' && marketplace.status!=='Sold' && (!marketplace.meetup_ready||marketplace.restricted) &&
        <p>Restoration requires a current meetup acknowledgement and an unrestricted seller.</p>}
      {marketplace.seller && <>
        <h3>Selling restrictions</h3>
        <p>{marketplace.restricted ? marketplace.expires_at ? 'Restricted until '+date(marketplace.expires_at) : 'Restricted indefinitely' : 'No active selling restriction'}</p>
        {marketplace.selling_protected && !record.can_override ? <p>Super Administrator review is required for a selling decision.</p> :
          <div className="rm-actions">
            {!governanceAccountsEnabled && <label className="cl-field">Selling restriction expiration (optional)<input type="datetime-local" value={expiration} onChange={event=>setExpiration(event.target.value)}/></label>}
            <ActionButton onClick={()=>sellingAction(true,'Restrict selling')}>Restrict selling</ActionButton>
            {marketplace.restricted_at && <ActionButton onClick={()=>sellingAction(false,'Lift selling restriction')}>Lift selling restriction</ActionButton>}
          </div>}
      </>}
    </>}
    {open && forum && <>
      <h3>Student participation</h3>
      <p>{participation?.restricted ? participation.expires_at?'Restricted until '+date(participation.expires_at):'Restricted indefinitely':'No active Forum restriction'}
        {participation?.protected && ' · Protected decision'}</p>
      <div className="rm-actions">
        <ActionButton onClick={()=>studentAction('warn','Record warning')}>Record warning</ActionButton>
        {(!participation?.protected||record.can_override) && <>
          {!governanceAccountsEnabled && <label className="cl-field">Restriction expiration (optional)<input type="datetime-local" value={expiration} onChange={event=>setExpiration(event.target.value)}/></label>}
          <ActionButton onClick={()=>studentAction('restrict','Restrict Forum participation')}>Restrict Forum participation</ActionButton>
          {participation?.restricted_at && <ActionButton onClick={()=>studentAction('lift','Lift restriction')}>Lift restriction</ActionButton>}
        </>}
      </div>
    </>}
    {governanceAction && <GovernanceDecisionForm key={governanceAction.label} title={governanceAction.label} submitLabel={governanceAction.label}
      expiration={governanceAction.expires} save={governanceAction.save} close={()=>setGovernanceAction(undefined)} refresh={refresh} />}
    {dialog}
  </section>
}

function CasePage() {
  const {id=''}=useParams()
  const {search}=useLocation()
  const [tab,setTab]=useState('Overview')
  const [page,setPage]=useState(0)
  const [revision,refresh]=useState(0)
  const load=useCallback((signal:AbortSignal)=>messagesRpc<CaseDetail|null>('read_moderation_case',{p_case:id,p_offset:page*30},signal),[id,page])
  const read=useAsyncLoad(load,'Could not load the case.',revision,0,reportError)
  const reload=()=>refresh(value=>value+1)
  const data=read?.data
  const {decide,dialog}=useCaseDecision(()=>{setPage(0);reload()})
  return <section className="rm-page">
    <Link className="rm-back" to={{pathname:root,search}}><ArrowLeft size={16} aria-hidden="true"/>Cases</Link>
    {!read && <ResultState kind="loading">Loading investigation…</ResultState>}
    {read?.error && <ResultState kind="error" retry={reload}>{read.error}</ResultState>}
    {read?.data===null && <ResultState kind="empty">Case unavailable.</ResultState>}
    {data && <>
      <header className="rm-heading rm-case-heading"><div><h1>{data.title}</h1>
        <p>{targetLabels[data.kind]} · {data.student??'Student'} · {caseStatus(data.status)}</p>
        {data.awaiting_evidence>0 && <ActionButton variant="ghost" onClick={()=>setTab('Evidence')}>{evidenceLabel(data.awaiting_evidence)}</ActionButton>}
      </div>
        <IconButton label="Refresh case" onClick={reload}><RefreshCw size={17}/></IconButton>
      </header>
      <TabNavigation className="rm-tabs" aria-label="Investigation sections">{['Overview','Evidence','History','Actions'].map(name=>
        <button key={name} type="button" aria-current={tab===name?'page':undefined} onClick={()=>setTab(name)}>{name}</button>)}
      </TabNavigation>
      {tab==='Overview' && <section className="rm-panel"><h2>Current content</h2>
        <ContentSnapshot data={data.current}/>
        <p>Submitted reports are allegations. Review the captured evidence and recorded decisions before determining an outcome.</p>
        <Link to={'/clubs/admin/students/'+data.student_id}>Student record</Link>
        <h3>Related cases</h3>
        {data.related.length===0 && <p>No related cases.</p>}
        <ul className="rm-records">{data.related.map(row=><li key={row.id}><Link to={{pathname:root+'/'+row.id,search}}>
          <span>{row.title}<small>{targetLabels[row.target_kind]}</small></span>{caseStatus(row.status)}</Link></li>)}</ul>
      </section>}
      {tab==='Evidence' && <section className="rm-evidence" aria-label="Individual reports">
        <p>Opening report evidence is logged.</p>
        {data.awaiting_evidence>0 && <div className="rm-actions">
          <p>Open each new report before marking its evidence reviewed.</p>
          <ActionButton onClick={()=>decide('Mark evidence reviewed',reason=>messagesRpc('decide_moderation_case',
            {p_case:data.id,p_revision:data.revision,p_action:'acknowledge_evidence',p_reason:reason}))}>Mark evidence reviewed</ActionButton>
        </div>}
        {data.reports.slice(0,30).map(report=><CaseEvidence key={report.id} caseId={data.id} report={report}/>)}
        <CompactPages label="Report pages" page={page} more={data.reports.length>30} change={setPage}/>
      </section>}
      {tab==='History' && <section className="rm-panel"><h2>Decisions and lifecycle</h2>
        {!data.decisions.length && <p>No decisions recorded.</p>}
        <ol className="rm-timeline">{data.decisions.map(entry=><li key={entry.id} id={'decision-'+entry.id}>
          <strong>{entry.action.replaceAll('_',' ')}{entry.protected && ' · Protected'}</strong>
          <small>{date(entry.recorded_at)} · {entry.actor_name??'System'} · {entry.actor_authority.replaceAll('_',' ')}</small>
          {entry.reason && <p>{entry.reason}</p>}
          {entry.reverses_id && (data.decisions.some(value=>value.id===entry.reverses_id) ?
            <a href={'#decision-'+entry.reverses_id}>Original decision</a> : <small>Linked prior decision</small>)}
        </li>)}</ol>
      </section>}
      {tab==='Actions' && <CaseActions key={data.revision} record={data} refresh={reload}/>}
      {dialog}
    </>}
  </section>
}

export default function ReportsModeration() {
  const {pathname}=useLocation()
  return <Routes><Route index element={<CaseQueue/>}/>
    {governanceAccountsEnabled && <Route path="appeals" element={<AdministratorAppeals/>}/>}
    <Route path=":id" element={<CasePage key={pathname}/>}/></Routes>
}
