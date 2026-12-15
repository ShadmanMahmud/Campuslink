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
import { browseListings, getMarketplaceSellers, listingAction, meetupLocations, safePhotoPaths, searchDelay, sellingNotice } from './marketplaceApi'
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
          {listing.meetup_location_name && <p className="listing-meta">{listing.meetup_location_name}</p>}
          <p className="listing-card-price"><span className="listing-price">{formatPrice(listing.price)}</span>
            {listing.is_negotiable && <span className="listing-negotiable">Negotiable</span>}</p>
        </div>
      </Link>
      <div className="listing-card-footer"><ListingSeller name={seller} /><ListingStatus status={listing.status} />
        {listing.owner_archived_at ? <small>Archived</small> : listing.trade_open===false && listing.status!=='Sold' && <small>Unavailable for sale</small>}</div>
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
  const location = mine ? '' : params.get('location') ?? ''
  const sort = mine ? '' : params.get('sort') ?? ''
  const requestedPage = search === urlSearch.trim() ? Number(params.get('page') ?? 1) : 1
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage < 1000000 ? requestedPage - 1 : 0
  const [revision, setRevision] = useState(0)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<string>(typeof state?.notice === 'string' ? state.notice : '')
  const load = useCallback(
    async (signal: AbortSignal) => {
      const listings = await browseListings({ search, category, location, sort, page, seller: mine ? userId : undefined }, signal)
      const sellers = await getMarketplaceSellers(listings.items.map(listing => listing.id), signal).catch(() => [])
      return { ...listings, sellers }
    },
    [search, category, location, sort, page, mine, userId],
  )
  const result = useMarketplaceLoad(load, 'Could not load listings. Please try again.', revision, mine ? 0 : searchDelay)
  const locations=useMarketplaceLoad(meetupLocations,'Could not load meetup locations.')
  const selling=useMarketplaceLoad(sellingNotice,'Could not check your selling status.')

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
      await listingAction(userId,listing,status,status==='Sold')
      setNotice(`Listing marked ${status.toLowerCase()}.`)
      setRevision((value) => value + 1)
    } catch (failure) {
      setError(errorMessage(failure, 'Could not change the listing status. Please try again.'))
    } finally {
      setBusyId('')
    }
  }

  async function archiveOrRestore(listing: Listing, action: 'archive'|'restore') {
    if (busyId) return
    setBusyId(listing.id)
    setError('')
    setNotice('')
    try {
      await listingAction(userId,listing,action)
      setNotice(action==='archive'?'Listing archived.':'Listing restored.')
      setRevision((value) => value + 1)
    } catch (failure) {
      setError(errorMessage(failure, 'Could not update listing availability. Refresh My Listings before retrying.'))
    } finally {
      setBusyId('')
    }
  }

  return (
    <>
      {confirmation.dialog}
      <MarketplaceHeading mine={mine} restricted={selling?.data?.restricted} />
      {mine && selling?.data?.restricted && <ResultState kind="error">Selling is restricted{selling.data.expires_at ? ` until ${new Date(selling.data.expires_at).toLocaleString('en-MY')}` : ''}. {selling.data.reason}</ResultState>}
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
          <span className="marketplace-filter-select">
            <select aria-label="Campus meetup location" value={location} onChange={event=>setFilter('location',event.target.value)}>
              <option value="">Meetup location</option>{locations?.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
              <option value="other">Other public on-campus location</option>
            </select><ChevronDown size={13} aria-hidden="true" />
          </span>
          {(search || category || sort || location) && <IconButton label="Clear filters" onClick={() => {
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
              {mine && page === 0 && !selling?.data?.restricted && <Link to="/marketplace/new" className="cl-button" data-variant="primary">Sell an Item</Link>}
            </section>
          ) : (
            <div className="marketplace-grid">
              {result.data.items.map((listing) => (
                <ListingCard key={listing.id} listing={listing} seller={result.data?.sellers.find(seller => seller.id === listing.seller_id)?.fullName}>
                  {mine && (
                    <div className="listing-actions">
                      <ListingMenu id={listing.id} busy={Boolean(busyId)} status={listing.status}
                        change={listing.trade_open===false ? undefined : value=>value==='Sold' ? void confirmation.confirm({title:'Mark this listing Sold?',description:'This seller declaration is irreversible and closes associated conversations. It does not verify a financial transaction.',confirmLabel:'Mark Sold',destructive:true},()=>changeStatus(listing,value)) : void changeStatus(listing,value)}
                        remove={listing.owner_archived_at ? undefined : ()=>void confirmation.confirm({title:'Archive this listing?',description:'The listing will be unavailable for sale. Its photos and history will be kept.',confirmLabel:'Archive'},()=>archiveOrRestore(listing,'archive'))}
                        restore={listing.trade_open===false && listing.status!=='Sold' && listing.moderation_state==='clear' && !selling?.data?.restricted ? ()=>void archiveOrRestore(listing,'restore') : undefined} />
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
