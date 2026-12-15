import { ArrowLeft, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../ui/InteractionControls'
import { VisualAvatar } from '../ui/VisualMedia'
import type { Listing } from './listing'

export function ListingStatus({ status }: { status: Listing['status'] }) {
  const tone = status === 'Available' ? 'success' : status === 'Reserved' ? 'warning' : 'neutral'
  return <StatusBadge className="listing-status" state={status} tone={tone}>{status}</StatusBadge>
}

export function ListingAvailability({ listing }: { listing: Listing }) {
  const moderation = listing.moderation_state === 'blocked' ? 'Blocked by administration'
    : listing.moderation_state === 'archived' ? 'Archived by administration' : null
  const held = listing.trade_open === false && !listing.historical_snapshot && !moderation
    && !listing.owner_archived_at && listing.status !== 'Sold'
  return <>
    {listing.owner_archived_at && <small>Archived by seller</small>}
    {moderation && <small>{moderation}</small>}
    {held && <small>Held after selling restriction</small>}
  </>
}

export function ListingSeller({ name, university, photoSrc }: { name?: string; university?: string; photoSrc?: string }) {
  return <div className="listing-seller">
    <VisualAvatar name={name} photoSrc={photoSrc} />
    <div><span>{name || 'CampusLink student'}</span>{university && <small>{university}</small>}</div>
  </div>
}

export function MarketplaceBack({ mine = false }: { mine?: boolean }) {
  return <Link className="listing-back" to={mine ? '/marketplace/mine' : '/marketplace'}>
    <ArrowLeft size={16} aria-hidden="true" />{mine ? 'Back to My Listings' : 'Back to Marketplace'}
  </Link>
}

export function MarketplaceHeading({ mine, restricted=false }: { mine: boolean; restricted?:boolean }) {
  return <header className={mine ? 'marketplace-heading' : 'marketplace-banner'}>
    {!mine && <svg className="marketplace-banner-art" viewBox="0 0 420 200" aria-hidden="true" focusable="false">
      <circle cx="271" cy="102" r="86" fill="none" stroke="currentColor" opacity=".43" />
      <path d="M66 160h312M92 177h256M220 15v177M64 55h94m-47-47v94" stroke="currentColor" opacity=".26" />
      <path d="m154 76 75-32 76 34-76 33z" fill="currentColor" opacity=".82" />
      <path d="m154 76 75 35v78l-75-35z" fill="currentColor" opacity=".46" />
      <path d="m229 111 76-33v77l-76 34z" fill="currentColor" opacity=".24" />
      <path d="m190 61 77 33v25m-113-43 75 35 76-33m-76 33v78" stroke="currentColor" opacity=".68" />
      <path d="M327 51h23m-11-11v23M129 139h17m-8-8v17" stroke="currentColor" strokeWidth="2" />
    </svg>}
    <div>
      <h1>{mine ? 'My Listings' : 'Marketplace'}</h1>
      {!mine && <p>Find your next campus essential.</p>}
    </div>
    {!restricted && <Link className="marketplace-create" to="/marketplace/new"><Plus size={18} aria-hidden="true" />Sell an Item</Link>}
  </header>
}
