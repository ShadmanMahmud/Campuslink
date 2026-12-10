import { Building2, ShieldCheck, UsersRound } from 'lucide-react'
import { StatusBadge } from '../../../src/ui/InteractionControls'
import { VisualAvatar } from '../../../src/ui/VisualMedia'
import { MessageImage } from './MessageImage'
import type { Listing } from './model'

const timeFormat = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short' })
const price = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' })

export function MessageTime({ date, day = false }: { date: number; day?: boolean }) {
  return <time dateTime={new Date(date).toISOString()}>{(day ? dayFormat : timeFormat).format(date)}</time>
}

export function Identity({ name, detail, tone, heading = false }: {
  name: string; detail: string; tone?: 'official' | 'group' | 'marketplace' | 'club'; heading?: boolean
}) {
  return <div className="msg-identity" data-tone={tone}>
    {tone === 'official' ? <span className="msg-identity-icon"><ShieldCheck size={20} aria-hidden="true" /></span> :
      tone === 'group' ? <span className="msg-identity-icon"><UsersRound size={19} aria-hidden="true" /></span> :
        <VisualAvatar name={name} />}
    <span>{heading ? <h2 tabIndex={-1}>{name}</h2> : <strong>{name}</strong>}<small>{detail}</small></span>
  </div>
}

export function ListingContext({ listing: item, compact = false }: { listing: Listing; compact?: boolean }) {
  return <div className="msg-listing-context" data-compact={compact || undefined}>
    <MessageImage image={item.photo} />
    <div><strong>{item.title}</strong><span>{price.format(item.price)}</span></div>
    <StatusBadge state={item.status.toLowerCase()} tone={item.status === 'Available' ? 'success' : item.status === 'Reserved' ? 'warning' : 'neutral'}>{item.status}</StatusBadge>
  </div>
}

export function ClubMark() { return <span className="msg-identity-icon" aria-hidden="true"><Building2 size={19} /></span> }
