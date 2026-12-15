import { useCallback, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { CompactPages } from '../ui/CompactControls'
import ListingPhoto from '../marketplace/ListingPhoto'
import { safePhotoPaths } from '../marketplace/marketplaceApi'
import { messagesRpc } from '../messaging/messagingApi'
import useAsyncLoad from '../lib/useAsyncLoad'

type State={seller:string;moderation:string;revision:string;sale_status:string;protected:boolean;can_override:boolean;meetup:string|null;meetup_ready:boolean;restricted:boolean}
type Decision={id:string;action:string;recorded_at:string;actor_name?:string;reason:string|null;protected:boolean;expires_at:string|null;location?:string;location_version?:string;result?:string}
type SellerState={decision:string|null;restricted_since:string|null;restricted:boolean;expires_at:string|null;protected:boolean;can_override:boolean;history:Decision[]}
type Place={id:string;name:string;version:number;enabled:boolean}
const errorCopy='Could not save the decision. Refresh the current record before trying again.'

export function MarketplaceGovernance({listingId}:{listingId:string}) {
  const [revision,setRevision]=useState(0)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const load=useCallback((signal:AbortSignal)=>messagesRpc<State|null>('marketplace_admin_listing_state',{p_listing:listingId},signal),[listingId])
  const current=useAsyncLoad(load,'Could not load Marketplace governance.',revision)
  async function save(event:FormEvent<HTMLFormElement>,state:State) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    const action=String(fields.get('decision'))
    const reason=String(fields.get('reason')??'').trim()
    setBusy(true)
    setError('')
    try {
      await messagesRpc('moderate_marketplace_listing',{p_id:listingId,p_revision:state.revision,p_decision:action,p_reason:reason})
      setRevision(value=>value+1)
    } catch {setError(errorCopy)}
    finally {setBusy(false)}
  }
  const state=current?.data
  return <section className="ai-marketplace-governance">
    <h2>Marketplace governance</h2>
    <Link to="/clubs/admin/marketplace/meetup">Meetup locations</Link>
    {!current && <ResultState kind="loading">Loading Marketplace governance…</ResultState>}
    {current?.error && <ResultState kind="error" retry={()=>setRevision(value=>value+1)}>{current.error}</ResultState>}
    {error && <ResultState kind="error">{error}</ResultState>}
    {state && <>
      <p>Moderation · {state.moderation}</p>
      {state.meetup && <p>Campus meetup · {state.meetup}</p>}
      {state.protected && <p>This moderation decision is protected.</p>}
      {state.moderation!=='clear' && state.sale_status!=='Sold' && !state.meetup_ready &&
        <p>The seller must update the campus meetup and acknowledge the current guidelines before restoration.</p>}
      {state.moderation!=='clear' && state.sale_status!=='Sold' && state.restricted &&
        <p>The active selling restriction must end before moderation can be cleared.</p>}
      {(!state.protected || state.can_override) && <form className="ai-audit-filters" onSubmit={event=>void save(event,state)}>
        <label>Decision<select name="decision" required defaultValue=""><option value="" disabled>Choose an action</option>
          {state.moderation!=='archived' && <option value="archived">Archive listing</option>}
          {state.moderation!=='blocked' && <option value="blocked">Block listing</option>}
          {state.moderation!=='clear' && state.sale_status!=='Sold' && state.meetup_ready && !state.restricted &&
            <option value="clear">Clear moderation</option>}
        </select></label>
        <label>Administrative reason<input name="reason" required maxLength={2000} /></label>
        <ActionButton type="submit" variant="primary" pending={busy}>Save decision</ActionButton>
      </form>}
      <Link to={'/clubs/admin/students/' + state.seller}>Manage seller restrictions</Link>
      <ListingEvidence key={revision} listingId={listingId} sellerId={state.seller}/>
    </>}
  </section>
}

export function SellerRestrictions({studentId}:{studentId:string}) {
  const [revision,setRevision]=useState(0)
  const [page,setPage]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const load=useCallback((signal:AbortSignal)=>messagesRpc<SellerState|null>('marketplace_admin_seller_state',
    {p_seller:studentId,p_offset:page*30},signal),[studentId,page])
  const current=useAsyncLoad(load,'Could not load selling restrictions.',revision)
  const state=current?.data

  async function save(event:FormEvent<HTMLFormElement>,state:SellerState) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    const restrict=fields.get('decision')==='restrict'
    const expiry=String(fields.get('expiry')??'')
    setBusy(true)
    setError('')
    try {
      await messagesRpc('marketplace_selling_decision',{p_seller:studentId,p_restrict:restrict,
        p_expires:restrict&&expiry?new Date(expiry).toISOString():null,p_reason:String(fields.get('reason')??'').trim(),
        p_expected:state.decision})
      setPage(0)
      setRevision(value=>value+1)
    } catch {setError(errorCopy)}
    finally {setBusy(false)}
  }

  if (current?.data===null) return null
  return <section className="ai-marketplace-governance" aria-label="Marketplace selling restrictions">
    <h2>Marketplace selling</h2>
    {!current && <ResultState kind="loading">Loading selling restrictions…</ResultState>}
    {current?.error && <ResultState kind="error" retry={()=>setRevision(value=>value+1)}>{current.error}</ResultState>}
    {error && <ResultState kind="error">{error}</ResultState>}
    {state && <>
      <p>{state.restricted ? state.expires_at ? 'Restricted until '+new Date(state.expires_at).toLocaleString('en-MY') :
        'Restricted indefinitely' : state.restricted_since ? 'Restriction expired' : 'No active restriction'}
        {state.protected && ' · Protected decision'}</p>
      {(!state.protected||state.can_override) && <form key={state.decision??'new'} className="ai-audit-filters" onSubmit={event=>void save(event,state)}>
        <label>Decision<select name="decision" defaultValue="restrict">
          <option value="restrict">{state.restricted?'Update restriction':'Restrict selling'}</option>
          {state.restricted_since && <option value="lift">Lift selling restriction</option>}
        </select></label>
        <label>Expiration (optional)<input type="datetime-local" name="expiry"/></label>
        <label>Administrative reason<input name="reason" required maxLength={2000}/></label>
        <ActionButton type="submit" variant="primary" pending={busy}>Save decision</ActionButton>
      </form>}
      {state.history.length>0 && <details>
        <summary>Selling decision history</summary>
        {state.history.slice(0,30).map(row=><DecisionEntry key={row.id} row={row}/>)}
        <CompactPages page={page} more={state.history.length>30} change={setPage} label="Selling decision pages"/>
      </details>}
    </>}
  </section>
}

const decisionLabels:Record<string,string>={
  selling_restricted:'Selling restricted',selling_restored:'Selling restriction lifted',
  owner_archived:'Archived by seller',availability_restored:'Availability restored',
  meetup_changed:'Campus meetup updated',moderation_changed:'Administrative moderation',
  status_changed:'Sale status changed',
}

function DecisionEntry({row}:{row:Decision}) {
  return <div className="ai-marketplace-history-entry">
    <strong>{decisionLabels[row.action]??row.action.replaceAll('_',' ')}{row.result && ' · '+row.result}{row.protected && ' · Protected'}</strong>
    <p>{new Date(row.recorded_at).toLocaleString('en-MY')}{row.actor_name && ' · '+row.actor_name}</p>
    {row.reason && <p>{row.reason}</p>}
    {row.expires_at && <p>Expiration · {new Date(row.expires_at).toLocaleString('en-MY')}</p>}
    {row.location && <p>{row.location}{row.location_version && ' · Version '+row.location_version}</p>}
  </div>
}


function ListingEvidence({listingId,sellerId}:{listingId:string;sellerId:string}) {
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const [decisionPage,setDecisionPage]=useState(0)
  const load=useCallback((signal:AbortSignal)=>open ? messagesRpc<{recorded_at:string;details:Record<string,unknown>;image_paths:string[]}[]>(
    'marketplace_listing_history',{p_listing:listingId,p_offset:page*30},signal):Promise.resolve([]),[open,listingId,page])
  const read=useAsyncLoad(load,'Could not load retained listing evidence.')
  const decisions=useCallback((signal:AbortSignal)=>open ? messagesRpc<Decision[]>('marketplace_listing_decisions',
    {p_listing:listingId,p_offset:decisionPage*30},signal):Promise.resolve([]),[open,listingId,decisionPage])
  const lifecycle=useAsyncLoad(decisions,'Could not load listing decisions.')
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Retained listing history</summary>
    {open && <>
      <h3>Lifecycle decisions</h3>
      {lifecycle?.error && <ResultState kind="error">{lifecycle.error}</ResultState>}
      {lifecycle?.data?.length===0 && <p>No lifecycle decisions recorded.</p>}
      {lifecycle?.data?.slice(0,30).map(row=><DecisionEntry key={row.id} row={row}/>)}
      <CompactPages page={decisionPage} more={(lifecycle?.data?.length??0)>30} change={setDecisionPage} label="Lifecycle pages"/>
    </>}
    {open && !read && <ResultState kind="loading">Loading listing history…</ResultState>}
    {open && read?.error && <ResultState kind="error">{read.error}</ResultState>}
    {open && read?.data?.slice(0,30).map((entry,index)=><div className="ai-marketplace-history-entry" key={entry.recorded_at+index}>
      <h3>{String(entry.details.title??'Listing revision')}</h3>
      <p>{new Date(entry.recorded_at).toLocaleString('en-MY')} · {String(entry.details.status??'')}</p>
      <p>{String(entry.details.description??'')}</p>
      <p>{String(entry.details.meetup_location_name??'Meetup location not recorded')}{entry.details.meetup_location_version ? ' · Version '+String(entry.details.meetup_location_version) : ''}</p>
      <div className="ai-photos">{safePhotoPaths(sellerId,entry.image_paths).map(path=><ListingPhoto key={path} path={path} alt="Retained listing photograph"/>)}</div>
    </div>)}
    {open && <CompactPages page={page} more={(read?.data?.length??0)>30} change={setPage}/>}
  </details>
}

async function allPlaces(signal:AbortSignal) {
  return messagesRpc<Place[]>('marketplace_meetup_locations',{p_all:true},signal)
}

export function MeetupCatalog() {
  const [revision,setRevision]=useState(0)
  const [editing,setEditing]=useState<Place|null>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const read=useAsyncLoad(allPlaces,'Could not load the location catalog.',revision)
  async function save(event:FormEvent<HTMLFormElement>,place:Place) {
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await messagesRpc('save_marketplace_meetup_location',{p_id:place.id,p_version:place.version,p_name:fields.get('name'),
        p_enabled:fields.has('enabled'),p_reason:fields.get('reason')})
      setEditing(null)
      setRevision(value=>value+1)
    } catch {setError(errorCopy)}
    finally {setBusy(false)}
  }
  return <>
    <Link to="/clubs/admin/marketplace">Marketplace</Link>
    <header className="ai-header"><h1>Campus meetup locations</h1>
      <ActionButton onClick={()=>setEditing({id:crypto.randomUUID(),name:'',version:0,enabled:false})}>Add location</ActionButton>
    </header>
    {read?.error && <ResultState kind="error">{read.error}</ResultState>}
    {!read && <ResultState kind="loading">Loading campus meetup locations…</ResultState>}
    {read?.data?.length===0 && <ResultState kind="empty">No named locations are in the catalog.</ResultState>}
    {read?.data?.map(row=><div className="ai-header" key={row.id}><p>{row.name} · {row.enabled?'Enabled':'Disabled'}</p>
      <ActionButton onClick={()=>setEditing(row)}>Edit</ActionButton></div>)}
    {error && <ResultState kind="error">{error}</ResultState>}
    {editing && <form key={editing.id} className="ai-audit-filters" onSubmit={event=>void save(event,editing)}>
      <label>Location name<input name="name" required minLength={2} maxLength={120} defaultValue={editing.name}/></label>
      <label><input type="checkbox" name="enabled" defaultChecked={editing.enabled}/> Enable verified public campus location</label>
      <label>Administrative reason<input name="reason" required maxLength={2000}/></label>
      <ActionButton type="submit" variant="primary" pending={busy}>Save location</ActionButton>
      <ActionButton onClick={()=>setEditing(null)} disabled={busy}>Cancel</ActionButton>
    </form>}
  </>
}
