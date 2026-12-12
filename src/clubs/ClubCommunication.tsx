import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { MessageSquare, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { IconButton } from '../ui/CompactControls'
import { VisualAvatar } from '../ui/VisualMedia'
import { messagesRpc } from '../messaging/messagingApi'
import MessageAction from '../messaging/MessageAction'
import { formatPrice } from '../marketplace/listing'
import { clubJoiningLabel, useClubCommunication } from './clubCommunicationApi'

type Contact = { id: string; name: string; role: string; can_message: boolean }

export function ClubCommunication({ clubId }: { clubId:string }) {
  const summary=useClubCommunication(clubId)
  const [contacts,setContacts]=useState(false)
  if(!summary) return null
  return <section className="club-communication" aria-label="Club participation">
    <div className="clubs-actions"><small>{summary.member_count} active {summary.member_count===1?'member':'members'} · {clubJoiningLabel(summary)}
      {summary.fee_myr!==null&&summary.fee_myr>0?' · '+formatPrice(summary.fee_myr):''}
      {summary.duration_months?' · '+summary.duration_months+' months':''}</small>
      {summary.active_member ? <Link className="cl-button" aria-label={summary.group_unread?'Group chat, unread messages':'Group chat'}
        to={'/messages?thread='+clubId}><MessageSquare size={17} aria-hidden="true" />Group chat{summary.group_unread && <span className="cm-dot" aria-hidden="true" />}</Link>
        : summary.mode==='restricted' ? <ActionButton onClick={()=>setContacts(true)}>Get membership</ActionButton> :
          <Link className="cl-button" to={'/clubs/'+clubId+'/about#club-membership'}>Membership details</Link>}
    </div>
    {contacts && <MembershipContacts clubId={clubId} close={()=>setContacts(false)} />}
  </section>
}

export function ClubAboutContacts({clubId,fallback}:{clubId:string;fallback:ReactNode}) {
  return <ContactRows clubId={clubId} invitation={false} fallback={fallback} />
}

function MembershipContacts({clubId,close}:{clubId:string;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog ref={ref} className="cl-confirmation club-contact-dialog" aria-label="Membership contacts"
    onCancel={event=>{event.preventDefault();close()}}>
    <div className="cl-confirmation-content"><header className="clubs-card-heading"><h2>Membership contacts</h2>
      <IconButton label="Close membership contacts" onClick={close}><X size={18} /></IconButton></header>
      <p>Contact an authorized representative to enquire about membership.</p>
      <ContactRows clubId={clubId} invitation />
    </div>
  </dialog>
}
function ContactRows({clubId,invitation,fallback=null}:{clubId:string;invitation:boolean;fallback?:ReactNode}) {
  const [revision,refresh]=useState(0)
  const load=useCallback((signal:AbortSignal)=>messagesRpc<Contact[]>('campuslink_club_contacts',{p_club:clubId,p_for_invitation:invitation},signal),[clubId,invitation])
  const read=useAsyncLoad(load,'Could not load club contacts.',revision)
  if(!read) return invitation?<ResultState kind="loading">Loading membership contacts…</ResultState>:fallback
  if(read.error && !invitation) return fallback
  if(read.error) return <ResultState kind="error" retry={()=>refresh(value=>value+1)}>{read.error}</ResultState>
  const rows=invitation?read.data?.filter(row=>row.can_message):read.data
  if(!rows?.length) return invitation?<ResultState kind="empty">No membership contacts are available.</ResultState>:fallback
  return <ul className="clubs-member-list">{rows.map(row=><li key={row.id} className="clubs-member-row">
    <div className="student-club-identity-row"><VisualAvatar name={row.name} /><span className="clubs-member-identity"><strong>{row.name}</strong><small>{row.role}</small></span></div>
    {row.can_message && <MessageAction kind={invitation?'membership':'club'} subject={clubId} contact={row.id} label={'Message '+row.name} iconOnly />}
  </li>)}</ul>
}
