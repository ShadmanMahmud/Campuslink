import { useConfirmation } from '../ui/useConfirmation'
import { ResultState } from '../ui/InteractionControls'
import { Toast } from '../ui/Toast'
import ListingMenu from './ListingMenu'
import { ListingSeller, ListingStatus, MarketplaceHeading } from './ListingPresentation'
import { CompactPages, CompactToolbar, IconButton } from '../ui/CompactControls'
import { ChevronDown, FilterX } from 'lucide-react'
import { useCallback, useState, type ReactNode } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import ListingPhoto from './ListingPhoto'
import MarketplaceSearch from './MarketplaceSearch'
import { categories, errorMessage, formatPrice, type Listing } from './listing'
import { browseListings, deleteListing, getMarketplaceSellers, safePhotoPaths, searchDelay, updateListing } from './marketplaceApi'
import useMarketplaceLoad from './useMarketplaceLoad'

function ListingCard({ listing, seller, children }: { listing: Listing; seller?: string; children?: ReactNode }) {
  const cover = safePhotoPaths(listing.seller_id, listing.image_paths)[0]
  return (
    <article className="listing-card">
      <Link to={`/marketplace/${listing.id}`} className="listing-card-link">
        <ListingPhoto key={cover} path={cover} alt="" />
        <div className="listing-card-body">
          <p className="listing-meta">{listing.category} · {listing.item_condition}</p>
          <h2>{listing.title}</h2>
          <p className="listing-card-price"><span className="listing-price">{formatPrice(listing.price)}</span>
            {listing.is_negotiable && <span className="listing-negotiable">Negotiable</span>}</p>
        </div>
      </Link>
      <div className="listing-card-footer"><ListingSeller name={seller} /><ListingStatus status={listing.status} /></div>
      {children}
    </article>
  )
}

export default function ListingsPage({ userId, mine = false }: { userId: string; mine?: boolean }) {
  const confirmation = useConfirmation()
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const urlSearch = mine ? '' : params.get('q') ?? ''
  const [draft, setDraft] = useState({ source: urlSearch, value: urlSearch })
  const searchInput = draft.source === urlSearch ? draft.value : urlSearch
  const search = searchInput.trim()
  const category = mine ? '' : params.get('category') ?? ''
  const sort = mine ? '' : params.get('sort') ?? ''
  const requestedPage = search === urlSearch.trim() ? Number(params.get('page') ?? 1) : 1
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage < 1000000 ? requestedPage - 1 : 0
  const [revision, setRevision] = useState(0)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<string>(typeof state?.notice === 'string' ? state.notice : '')
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [listings, sellers] = await Promise.all([browseListings({ search, category, sort, page, seller: mine ? userId : undefined }, signal), getMarketplaceSellers(signal).catch(() => [])])
      return { ...listings, sellers }
    },
    [search, category, sort, page, mine, userId],
  )
  const result = useMarketplaceLoad(load, 'Could not load listings. Please try again.', revision, mine ? 0 : searchDelay)

  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(params)
    next.delete('page')
    if (search) next.set('q', search)
    else next.delete('q')
    if (value) next.set(name, value)
    else next.delete(name)
    if (next.toString() !== params.toString()) setParams(next, { replace: name === 'q' })
  }

  function setPage(nextPage: number) {
    const next = new URLSearchParams(params)
    if (!mine && search) next.set('q', search)
    else if (!mine) next.delete('q')
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    else next.delete('page')
    setParams(next)
  }

  async function changeStatus(listing: Listing, status: Listing['status']) {
    if (busyId || status === listing.status) return
    setBusyId(listing.id)
    setNotice('')
    setError('')
    try {
      await updateListing(userId, listing.id, { status })
      setNotice(`Listing marked ${status.toLowerCase()}.`)
      setRevision((value) => value + 1)
    } catch (failure) {
      setError(errorMessage(failure, 'Could not change the listing status. Please try again.'))
    } finally {
      setBusyId('')
    }
  }

  async function remove(listing: Listing) {
    if (busyId) return
    setBusyId(listing.id)
    setError('')
    setNotice('')
    try {
      const cleaned = await deleteListing(userId, listing.id)
      setNotice('Listing deleted.')
      if (!cleaned) setError('Some listing photos could not be cleaned up.')
      if (page > 0 && result?.data?.items.length === 1) setPage(page - 1)
      setRevision((value) => value + 1)
    } catch (failure) {
      setError(errorMessage(failure, 'Could not confirm deletion. Refresh My Listings to check before retrying.'))
    } finally {
      setBusyId('')
    }
  }

  return (
    <>
      {confirmation.dialog}
      <MarketplaceHeading mine={mine} />
      {!mine && (
        <CompactToolbar className="marketplace-filters" aria-label="Listing filters">
          <MarketplaceSearch
            value={searchInput}
            category={category}
            onSearch={(value) => setDraft({ source: urlSearch, value })}
            onCommit={(value) => {
              setDraft({ source: urlSearch, value })
              setFilter('q', value)
            }}
          />
          <span className="marketplace-filter-select">
            <select aria-label="Category" value={category} onChange={(event) => setFilter('category', event.target.value)}>
              <option value="">Category</option>
              {categories.map((value) => <option key={value}>{value}</option>)}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </span>
          <span className="marketplace-filter-select">
            <select aria-label="Sort by" value={sort} onChange={(event) => setFilter('sort', event.target.value)}>
              <option value="">Sort by</option>
              <option value="low">Price: low to high</option>
              <option value="high">Price: high to low</option>
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </span>
          {(search || category || sort) && <IconButton label="Clear filters" onClick={() => {
            setDraft({ source: '', value: '' })
            setParams({})
          }}><FilterX size={16} aria-hidden="true" /></IconButton>}
        </CompactToolbar>
      )}
      {notice && <Toast message={notice} dismiss={() => setNotice('')} />}
      {error && <p className="marketplace-error" role="alert">{error}</p>}
      {!result && <ResultState className="marketplace-state" kind="loading">Loading listings…</ResultState>}
      {result?.error && <ResultState className="marketplace-state" kind="error" retry={() => setRevision(value => value + 1)}>{result.error}</ResultState>}
      {result?.data && (
        <>
          {result.data.items.length === 0 ? (
            <section className="marketplace-empty" aria-label="Listing results">
              <ResultState className="marketplace-state" kind="empty">
                {page > 0 ? 'No listings on this page.' : mine ? 'You haven’t created any listings yet.' : search || category ? 'No listings match your search.' : 'There are no listings yet.'}
              </ResultState>
              {mine && page === 0 && <Link to="/marketplace/new" className="cl-button" data-variant="primary">Sell an Item</Link>}
            </section>
          ) : (
            <div className="marketplace-grid">
              {result.data.items.map((listing) => (
                <ListingCard key={listing.id} listing={listing} seller={result.data?.sellers.find(seller => seller.id === listing.seller_id)?.fullName}>
                  {mine && (
                    <div className="listing-actions">
                      <ListingMenu id={listing.id} busy={Boolean(busyId)} status={listing.status} change={value => void changeStatus(listing,value)} remove={() => void confirmation.confirm({ title: "Delete this listing?", description: listing.title + " will be permanently removed.", confirmLabel: "Delete", destructive: true }, () => remove(listing))} />
                      {busyId === listing.id && <p role="status">Updating listing…</p>}
                    </div>
                  )}
                </ListingCard>
              ))}
            </div>
          )}
          <CompactPages page={page} more={result.data.hasNext} change={setPage} label="Listing pages" />
        </>
      )}
    </>
  )
}
