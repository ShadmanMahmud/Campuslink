import MessageAction from '../messaging/MessageAction'
import ListingMenu from './ListingMenu'
import { useCallback, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../ui/CompactControls'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { useParams } from 'react-router-dom'
import ListingPhoto from './ListingPhoto'
import { ListingAvailability, ListingSeller, ListingStatus, MarketplaceBack } from './ListingPresentation'
import { formatPrice } from './listing'
import { getListing, getSeller, safePhotoPaths } from './marketplaceApi'
import useMarketplaceLoad from './useMarketplaceLoad'
import { readMarketplacePeerAvatar, showMarketplacePeerAvatars } from '../photos/identityPhotoApi'
import usePeerAvatarLoad from '../photos/usePeerAvatarLoad'
import usePhotoUrl from '../photos/usePhotoUrl'
import ContentReportDialog from '../moderation/ContentReportDialog'

export default function ListingDetails({ userId }: { userId: string }) {
  const { listingId = '' } = useParams()
  const load = useCallback(async (signal: AbortSignal) => {
    const listing = await getListing(listingId, signal)
    if (!listing) return null
    const seller = await getSeller(listing.id, listing.seller_id, signal).catch(() => null)
    return { listing, seller }
  }, [listingId])
  const [revision, setRevision] = useState(0)
  const [reporting,setReporting] = useState(false)
  const result = useMarketplaceLoad(load, 'Could not load this listing. Please try again.', revision)
  const loadAvatar = useCallback((signal: AbortSignal) => readMarketplacePeerAvatar(listingId, signal), [listingId])
  const isPeer = Boolean(result?.data && result.data.listing.seller_id !== userId)
  const sellerPhoto = usePhotoUrl(usePeerAvatarLoad(showMarketplacePeerAvatars && isPeer, loadAvatar, revision))

  if (!result) return <><MarketplaceBack /><ResultState className="marketplace-state" kind="loading">Loading listing…</ResultState></>
  if (result.error) return <><MarketplaceBack /><ResultState className="marketplace-state" kind="error" retry={() => setRevision(value => value + 1)}>{result.error}</ResultState></>
  if (!result.data) return <><MarketplaceBack /><ResultState className="marketplace-state" kind="empty">This listing is unavailable or has been removed.</ResultState></>

  const { listing, seller } = result.data
  const paths = safePhotoPaths(listing.seller_id, listing.image_paths)

  return (
    <>
      <MarketplaceBack />
      <article className="listing-details">
        <header className="listing-detail-heading">
          <div>
            <ListingStatus status={listing.status} />
            <ListingAvailability listing={listing}/>
            <h1>{listing.title}</h1>
            <p className="listing-detail-price"><span className="listing-price">{formatPrice(listing.price)}</span>
              <span className="listing-negotiable">{listing.is_negotiable ? 'Negotiable' : 'Fixed price'}</span></p>
          </div>
          {listing.seller_id === userId && <ListingMenu listing={listing} />}
        </header>
        <ProductGallery key={listing.id} title={listing.title} paths={paths} />
        <div className="listing-detail-info">
          <section className="listing-detail-section">
            <h2>Description</h2>
            {listing.historical_snapshot && <p className="listing-meta">Listing details retained when your conversation opened.</p>}
            <p className="listing-description">{listing.description}</p>
            <dl className="listing-specs"><div><dt>Campus meetup</dt><dd>{listing.meetup_location_name??'Location not recorded'}</dd></div>
              {listing.meetup_instructions && <div><dt>Meetup instructions</dt><dd>{listing.meetup_instructions}</dd></div>}</dl>
            <dl className="listing-specs">
              <div><dt>Condition</dt><dd>{listing.item_condition}</dd></div>
              <div><dt>Category</dt><dd>{listing.category}</dd></div>
            </dl>
            <p className="listing-meta">Listed on {new Date(listing.created_at).toLocaleDateString('en-MY')}</p>
          </section>
          <section className="listing-detail-section" aria-label="Seller information">
            <h2>Seller</h2>
            <ListingSeller name={seller?.fullName} university={seller?.university} photoSrc={sellerPhoto} />
            {listing.seller_id !== userId && listing.status === 'Available' && listing.trade_open===true && <MessageAction kind="marketplace" subject={listing.id} label="Message seller" />}
            {listing.seller_id !== userId && <ActionButton variant="ghost" onClick={()=>setReporting(true)}>Report listing</ActionButton>}
          </section>
        </div>
      </article>
      {reporting && <ContentReportDialog target={{kind:'listing',scope:listing.id,revision:listing.listing_revision,excerpt:listing.title}}
        close={()=>setReporting(false)}/>}
    </>
  )
}

function ProductGallery({ title, paths }: { title: string; paths: string[] }) {
  const [position, setPosition] = useState(0)
  const current = Math.min(position, Math.max(0, paths.length - 1))
  return <section className="listing-gallery" aria-label="Product photos">
    <ListingPhoto key={paths[current]} path={paths[current]} alt={title + ', photo ' + (current + 1)} />
    {paths.length > 1 && <>
      <nav aria-label="Photo navigation">
        <IconButton label="Previous photo" disabled={current === 0} onClick={() => setPosition(current - 1)}><ChevronLeft size={18} aria-hidden="true" /></IconButton>
        <span aria-live="polite">{current + 1} / {paths.length}</span>
        <IconButton label="Next photo" disabled={current === paths.length - 1} onClick={() => setPosition(current + 1)}><ChevronRight size={18} aria-hidden="true" /></IconButton>
      </nav>
      <div className="listing-thumbnails">
        {paths.map((path, index) => <button type="button" key={path} aria-pressed={current === index}
          aria-label={'View photo ' + (index + 1)} onClick={() => setPosition(index)}><ListingPhoto path={path} alt="" /></button>)}
      </div>
    </>}
  </section>
}
