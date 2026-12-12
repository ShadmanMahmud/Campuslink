import { isStudentEmail } from '../auth/studentEmail'
import { supabase } from '../lib/supabase'
import { loadStudentProfile } from '../profile/studentProfile'
import { imageExtensions, MarketplaceError, maxPhotos, validatePhotos, type Listing, type ListingFields } from './listing'

const columns = 'id, seller_id, title, description, price, is_negotiable, category, item_condition, status, image_paths, created_at'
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
  page: number
}

export async function browseListings(filters: ListingQuery, signal: AbortSignal) {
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
  return { items: data.slice(0, pageSize) as Listing[], hasNext: data.length > pageSize }
}

export async function getListing(id: string, signal: AbortSignal, sellerId?: string) {
  if (!uuid.test(id)) return null
  const query = listings().select(columns).eq('id', id)
  if (sellerId) query.eq('seller_id', sellerId)
  const { data, error } = await query.abortSignal(signal).maybeSingle()
  if (error) throw error
  return data as Listing | null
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

  const query = listings().select('title').ilike('title', titlePattern(term))
  if (category) query.eq('category', category)
  const { data, error } = await query.order('created_at', { ascending: false }).order('id').limit(30).abortSignal(signal)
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
  if (error || user?.id !== expectedId || !user.email_confirmed_at || !isStudentEmail(user.email)) {
    throw new MarketplaceError('Could not verify your student session. Log in and try again.')
  }
  return user.id
}

export async function updateListing(expectedId: string, id: string, fields: Partial<ListingFields & Pick<Listing, 'status'>>) {
  const sellerId = await verifySeller(expectedId)
  const { data, error } = await listings().update(fields).eq('id', id).eq('seller_id', sellerId).select(columns).single()
  if (error) throw error
  return data as Listing
}

export async function deleteListing(expectedId: string, id: string) {
  const sellerId = await verifySeller(expectedId)
  const { data, error } = await listings()
    .delete().eq('id', id).eq('seller_id', sellerId).select('id').single()
  if (error) throw error
  return data.id as string
}
