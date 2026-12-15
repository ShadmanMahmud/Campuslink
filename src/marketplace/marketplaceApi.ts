import { supabase } from '../lib/supabase'
import { loadStudentProfile } from '../profile/studentProfile'
import { imageExtensions, MarketplaceError, maxPhotos, validatePhotos, type Listing, type ListingFields } from './listing'

const columns = 'id, seller_id, title, description, price, is_negotiable, category, item_condition, status, image_paths, created_at, owner_archived_at, moderation_state, meetup_location_id, meetup_location_name, meetup_other, meetup_instructions, meetup_acknowledged, meetup_custom_declared, meetup_policy_version, listing_revision'
const listings = () => supabase.from('marketplace_listings')
export const photos = supabase.storage.from('marketplace-images')
export const pageSize = 24
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
export const searchDelay = 250

function titlePattern(search: string) {
  return `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`
}

export type ListingQuery = {
  search?: string
  category?: string
  sort?: string
  seller?: string
  status?: Listing['status']
  location?: string
  page: number
}

export async function browseListings(filters: ListingQuery, signal: AbortSignal) {
  if (!filters.seller) {
    const {data,error}=await supabase.rpc('browse_marketplace_listings',{
      p_search:filters.search??'',p_category:filters.category||null,p_sort:filters.sort||null,
      p_location:filters.location==='other'?null:filters.location||null,p_offset:filters.page*pageSize,
      ...(filters.location==='other'?{p_other:true}:{}),
    }).abortSignal(signal)
    if(error) throw error
    return {items:data.slice(0,pageSize) as Listing[],hasNext:data.length>pageSize}
  }
  const query = listings().select(columns)
  if (filters.search?.trim()) query.ilike('title', titlePattern(filters.search))
  if (filters.category) query.eq('category', filters.category)
  if (filters.seller) query.eq('seller_id', filters.seller)
  if (filters.status) query.eq('status', filters.status)
  if (filters.sort === 'low' || filters.sort === 'high') {
    query.order('price', { ascending: filters.sort === 'low' })
  }
  const start = filters.page * pageSize
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id')
    .range(start, start + pageSize)
    .abortSignal(signal)
  if (error) throw error
  const items=data.slice(0,pageSize) as Listing[]
  const availability=items.length ? await listingAvailability(items.map(row=>row.id),signal) : new Map()
  return { items:items.map(row=>({...row,...availability.get(row.id)})), hasNext: data.length > pageSize }
}

export async function getListing(id: string, signal: AbortSignal, sellerId?: string) {
  if (!uuid.test(id)) return null
  const query = listings().select(columns).eq('id', id)
  if (sellerId) query.eq('seller_id', sellerId)
  const { data, error } = await query.abortSignal(signal).maybeSingle()
  if (error) throw error
  if (!data) {
    if (sellerId) return null
    const history = await supabase.rpc('marketplace_participant_listing', { p_listing: id }).abortSignal(signal)
    if (history.error) throw history.error
    return history.data as Listing | null
  }
  return {...data,...(await listingAvailability([id],signal)).get(id)} as Listing
}

async function listingAvailability(ids:string[],signal:AbortSignal) {
  const {data,error}=await supabase.rpc('marketplace_listing_availability',{p_listings:ids}).abortSignal(signal)
  if(error) throw error
  return new Map((data as Array<{id:string} & Pick<Listing,'trade_open'|'hold_revision'|'can_fix_moderated_meetup'>>).map(
    ({id,...availability})=>[id,availability]))
}

export async function getMarketplaceSellers(listingIds: string[], signal: AbortSignal) {
  const ids = [...new Set(listingIds.filter(id => uuid.test(id)))]
  if (!ids.length) return []
  const { data, error } = await supabase.rpc('get_marketplace_sellers_for_listings', { p_listings: ids }).abortSignal(signal)
  if (error || !Array.isArray(data)) return []
  return data.filter(row => typeof row?.id === 'string').map(row => ({
    id: row.id as string,
    fullName: typeof row.full_name === 'string' ? row.full_name.trim() : '',
    university: typeof row.university === 'string' ? row.university.trim() : '',
  }))
}
export async function getSeller(listingId: string, sellerId: string, signal: AbortSignal) {
  return (await getMarketplaceSellers([listingId], signal)).find(seller => seller.id === sellerId) ?? null
}

export async function suggestListingTitles(search: string, category: string, signal: AbortSignal) {
  const term = search.trim().toLowerCase()
  if (!term) return []

  const { data, error } = await supabase.rpc('browse_marketplace_listings',{p_search:term,p_category:category||null,p_limit:30}).abortSignal(signal)
  if (error) throw error

  const titles = new Map<string, string>()
  for (const { title } of data) {
    const normalized = title.trim().toLowerCase()
    if (normalized && !titles.has(normalized)) titles.set(normalized, title.trim())
  }
  const rank = (title: string) => title === term ? 0 : title.startsWith(term) ? 1 : 2
  return [...titles.entries()]
    .sort(([left], [right]) => rank(left) - rank(right))
    .slice(0, 5)
    .map(([, title]) => title)
}

export function safePhotoPaths(sellerId: string, paths: string[] | null): string[] {
  if (!uuid.test(sellerId)) return []
  const valid = (paths ?? []).filter((path) => {
    const [owner, ...parts] = path.split('/')
    return owner === sellerId && parts.length > 0 &&
      parts.every((part) => /^[a-z\d_-][a-z\d_.-]*$/i.test(part)) &&
      /\.(jpe?g|png|webp)$/i.test(parts.at(-1) ?? '')
  })
  return [...new Set(valid)].slice(0, maxPhotos)
}

export async function createListing(expectedId: string, fields: ListingFields, files: File[], onPhotoUploaded?: (completed: number) => void) {
  validatePhotos(files)
  let sellerId: string
  try {
    const profile = await loadStudentProfile(expectedId, new AbortController().signal)
    sellerId = profile.id
  } catch {
    throw new MarketplaceError('Could not prepare your student profile. Open Profile and try again.')
  }

  const attemptedPaths: string[] = []
  try {
    for (const file of files) {
      const path = `${sellerId}/${crypto.randomUUID()}.${imageExtensions.get(file.type)}`
      const { error } = await photos.upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw error
      attemptedPaths.push(path)
      onPhotoUploaded?.(attemptedPaths.length)
    }
  } catch {
    throw new MarketplaceError('Could not upload your photos. Please try again.')
  }

  const { data, error, status } = await listings()
    .insert({ ...fields, seller_id: sellerId, image_paths: attemptedPaths })
    .select('id')
    .single()
  if (!error) return data.id as string

  if (status === 0 || status >= 500 || error.code === 'PGRST116') {
    throw new MarketplaceError('Could not confirm the listing was created. Check My Listings before retrying. Uploaded photos were kept to avoid breaking a listing that may have been saved.')
  }
  throw new MarketplaceError('Could not create the listing. Check your details and try again.')
}

async function verifySeller(expectedId: string) {
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || user?.id !== expectedId || !user.email_confirmed_at) {
    throw new MarketplaceError('Could not verify your student session. Log in and try again.')
  }
  return user.id
}

export async function updateListing(expectedId: string, listing: Listing, fields: Partial<ListingFields>,
  images?:{retained:string[];files:File[];onUpload?:(count:number)=>void}) {
  const sellerId = await verifySeller(expectedId)
  let image_paths: string[]|undefined
  if(images) {
    validatePhotos(images.files)
    image_paths=safePhotoPaths(sellerId,images.retained)
    if(image_paths.length+images.files.length>maxPhotos) throw new MarketplaceError('Choose up to 5 photos.')
    for(const [index,file] of images.files.entries()) {
      const path = `${sellerId}/${crypto.randomUUID()}.${imageExtensions.get(file.type)}`
      const {error}=await photos.upload(path,file,{contentType:file.type,upsert:false})
      if(error) throw new MarketplaceError('Could not upload the replacement photos. The saved listing is unchanged.')
      image_paths.push(path)
      images.onUpload?.(index+1)
    }
  }
  const { data, error } = await supabase.rpc('edit_marketplace_listing', {
    p_id: listing.id, p_revision: listing.listing_revision, p_patch: { ...fields, ...(image_paths ? { image_paths } : {}) },
  })
  if (error) throw listingMutationError(error)
  return data as Listing
}

export async function listingAction(expectedId: string, listing: Listing, action: string, confirmSold = false) {
  await verifySeller(expectedId)
  const { data, error } = await supabase.rpc('marketplace_listing_action',{
    p_id:listing.id,p_action:action,p_revision:listing.listing_revision,p_confirm_sold:confirmSold,
    ...(action === 'restore' ? { p_hold_revision: listing.hold_revision ?? null } : {}),
  })
  if (error) throw listingMutationError(error)
  return data as string
}

function listingMutationError(error: { code: string; message: string }) {
  return ['PT409', 'PT422', '22023'].includes(error.code) ? new MarketplaceError(error.message) : error
}

export async function meetupLocations(signal:AbortSignal) {
  const {data,error}=await supabase.rpc('marketplace_meetup_locations').abortSignal(signal)
  if(error) throw error
  return data as {id:string;name:string}[]
}

export async function sellingNotice(signal:AbortSignal) {
  const {data,error}=await supabase.rpc('marketplace_selling_notice').abortSignal(signal)
  if(error) throw error
  return data as {restricted:boolean;expires_at:string|null;reason:string|null}|null
}
