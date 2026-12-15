import { useCallback, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { CompactPages } from '../ui/CompactControls'
import ListingPhoto from '../marketplace/ListingPhoto'
import { safePhotoPaths } from '../marketplace/marketplaceApi'
import { messagesRpc } from '../messaging/messagingApi'
import useAsyncLoad from '../lib/useAsyncLoad'

type State={seller:string;moderation:string;decision:string|null;restricted_since:string|null;restricted:boolean;
  expires_at:string|null;restriction_reason:string|null;meetup:string|null}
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
    const expiry=String(fields.get('expiry')??'')
    const reason=String(fields.get('reason')??'').trim()
    setBusy(true)
    setError('')
    try {
      if(action==='restrict'||action==='lift') {
        await messagesRpc('marketplace_selling_decision',{p_seller:state.seller,p_restrict:action==='restrict',
          p_expires:action==='restrict' && expiry?new Date(expiry).toISOString():null,p_reason:reason,p_expected:state.decision})
      } else {
        await messagesRpc('moderate_marketplace_listing',{p_id:listingId,p_expected:state.moderation,p_decision:action,p_reason:reason})
      }
      setRevision(value=>value+1)
    } catch {setError(errorCopy)}
    finally {setBusy(false)}
  }
  const state=current?.data
  return <section>
    <h2>Marketplace governance</h2>
    <Link to="/clubs/admin/marketplace/meetup">Meetup locations</Link>
    {!current && <ResultState kind="loading">Loading Marketplace governance…</ResultState>}
    {current?.error && <ResultState kind="error" retry={()=>setRevision(value=>value+1)}>{current.error}</ResultState>}
    {error && <ResultState kind="error">{error}</ResultState>}
    {state && <>
      <p>Moderation {state.moderation}. {state.restricted?'Selling restricted.':'No active selling restriction.'}</p>
      {state.meetup && <p>Campus meetup · {state.meetup}</p>}
      {state.restricted && <p>{state.restriction_reason} {state.expires_at ? new Date(state.expires_at).toLocaleString('en-MY') : 'Indefinite restriction'}</p>}
      <form className="ai-audit-filters" onSubmit={event=>void save(event,state)}>
        <label>Decision<select name="decision" required defaultValue=""><option value="" disabled>Choose an action</option>
          <option value="restrict">Restrict selling</option>{state.restricted_since && <option value="lift">Lift selling restriction</option>}
          {state.moderation!=='archived' && <option value="archived">Archive listing</option>}
          {state.moderation!=='blocked' && <option value="blocked">Block listing</option>}
          {state.moderation!=='clear' && <option value="clear">Clear moderation</option>}
        </select></label>
        <label>Restriction expiration (optional)<input type="datetime-local" name="expiry" /></label>
        <label>Administrative reason<input name="reason" required maxLength={2000} /></label>
        <ActionButton type="submit" variant="primary" pending={busy}>Save decision</ActionButton>
      </form>
      <ListingEvidence listingId={listingId} sellerId={state.seller}/>
    </>}
  </section>
}

function ListingEvidence({listingId,sellerId}:{listingId:string;sellerId:string}) {
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const load=useCallback((signal:AbortSignal)=>open ? messagesRpc<{recorded_at:string;details:Record<string,unknown>;image_paths:string[]}[]>(
    'marketplace_listing_history',{p_listing:listingId,p_offset:page*30},signal):Promise.resolve([]),[open,listingId,page])
  const read=useAsyncLoad(load,'Could not load retained listing evidence.')
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Retained listing history</summary>
    {open && !read && <ResultState kind="loading">Loading listing history…</ResultState>}
    {open && read?.error && <ResultState kind="error">{read.error}</ResultState>}
    {open && read?.data?.slice(0,30).map((entry,index)=><article key={entry.recorded_at+index}>
      <h3>{String(entry.details.title??'Listing revision')}</h3>
      <p>{new Date(entry.recorded_at).toLocaleString('en-MY')} · {String(entry.details.status??'')}</p>
      <p>{String(entry.details.description??'')}</p>
      <p>{String(entry.details.meetup_location_name??'Meetup location not recorded')}</p>
      <div className="ai-photos">{safePhotoPaths(sellerId,entry.image_paths).map(path=><ListingPhoto key={path} path={path} alt="Retained listing photograph"/>)}</div>
    </article>)}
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
