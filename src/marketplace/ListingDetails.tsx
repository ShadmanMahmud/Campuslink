import ListingMenu from './ListingMenu'
import { useCallback, useState } from 'react'
import { ActionButton, ResultState } from '../ui/InteractionControls'
import { Link, useParams } from 'react-router-dom'
import ListingPhoto from './ListingPhoto'
import { formatPrice } from './listing'
import { getListing, getSeller, safePhotoPaths } from './marketplaceApi'
import useMarketplaceLoad from './useMarketplaceLoad'

export default function ListingDetails({ userId }: { userId: string }) {
  const { listingId = '' } = useParams()
  const load = useCallback(async (signal: AbortSignal) => {
    const listing = await getListing(listingId, signal)
    if (!listing) return null
    const seller = await getSeller(listing.seller_id, signal).catch(() => null)
    return { listing, seller }
  }, [listingId])
  const result = useMarketplaceLoad(load, 'Could not load this listing. Refresh the page to try again.')

  if (!result) return <ResultState kind="loading">Loading listing…</ResultState>
  if (result.error) return <p role="alert" className="auth-error">{result.error}</p>
  if (!result.data) return <p>This listing is unavailable or has been removed.</p>

  const { listing, seller } = result.data
  const paths = safePhotoPaths(listing.seller_id, listing.image_paths)

  return (
    <article className="section-card listing-details"><Link className="listing-back" to="/marketplace">Back to Marketplace</Link>
      <header className="listing-detail-heading"><div>
        <h1>{listing.title}</h1>
        <p className="listing-price">{formatPrice(listing.price)} · {listing.is_negotiable ? 'Negotiable' : 'Fixed price'}</p>
        <p className="listing-meta">{listing.category} · {listing.item_condition}</p><span className="listing-status" data-status={listing.status}>{listing.status}</span>
      </div>{listing.seller_id === userId && <ListingMenu id={listing.id} />}</header>
      <ProductGallery key={listing.id} title={listing.title} paths={paths} />
      <div>
        <h2>Description</h2>
        <p className="listing-description">{listing.description}</p>
        <p>Listed on {new Date(listing.created_at).toLocaleDateString('en-MY')}</p>
      </div>
      <section className="listing-seller" aria-label="Seller information">
        <h2>Seller</h2>
        <p><strong>{seller?.fullName || 'CampusLink student'}</strong></p>
        {seller?.university && <p>{seller.university}</p>}
      </section>
    </article>
  )
}

function ProductGallery({ title, paths }: { title: string; paths: string[] }) {
  const [position, setPosition] = useState(0)
  const current = Math.min(position, Math.max(0, paths.length - 1))
  return <section className="listing-gallery" aria-label="Product photos">
    <ListingPhoto key={paths[current]} path={paths[current]} alt={title + ', photo ' + (current + 1)} />
    {paths.length > 1 && <>
      <nav aria-label="Photo navigation">
        <ActionButton disabled={current === 0} onClick={() => setPosition(current - 1)}>Previous photo</ActionButton>
        <span aria-live="polite">{current + 1} / {paths.length}</span>
        <ActionButton disabled={current === paths.length - 1} onClick={() => setPosition(current + 1)}>Next photo</ActionButton>
      </nav>
      <div className="listing-thumbnails">
        {paths.map((path, index) => <button type="button" key={path} aria-pressed={current === index}
          aria-label={'View photo ' + (index + 1)} onClick={() => setPosition(index)}><ListingPhoto path={path} alt="" /></button>)}
      </div>
    </>}
  </section>
}
