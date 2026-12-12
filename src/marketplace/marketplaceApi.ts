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

export async function getMarketplaceSellers(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('get_marketplace_sellers').abortSignal(signal)
  if (error || !Array.isArray(data)) return []
  return data.filter(row => typeof row?.id === 'string').map(row => ({
    id: row.id as string,
    fullName: typeof row.full_name === 'string' ? row.full_name.trim() : '',
    university: typeof row.university === 'string' ? row.university.trim() : '',
  }))
}
export async function getSeller(id: string, signal: AbortSignal) {
  return (await getMarketplaceSellers(signal)).find(seller => seller.id === id) ?? null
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

async function removePhotos(paths: string[]) {
  if (paths.length === 0) return true
  try {
    const { data, error } = await photos.remove(paths)
    return !error && data.length === paths.length
  } catch {
    return false
  }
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
      attemptedPaths.push(path)
      const { error } = await photos.upload(path, file, { contentType: file.type, upsert: false })
      if (error) {
        // A conflicting object predates this upload and must never be removed.
        if (error.statusCode === '409' || error.statusCode === '400') attemptedPaths.pop()
        throw error
      }
      onPhotoUploaded?.(attemptedPaths.length)
    }
  } catch {
    const cleaned = await removePhotos(attemptedPaths)
    throw new MarketplaceError(cleaned
      ? 'Could not upload your photos. Please try again.'
      : 'Photo upload failed and some uploads could not be cleaned up.')
  }

  const { data, error, status } = await listings()
    .insert({ ...fields, seller_id: sellerId, status: 'Available', image_paths: attemptedPaths })
    .select('id')
    .single()
  if (!error) return data.id as string

  if (status === 0 || status >= 500 || error.code === 'PGRST116') {
    throw new MarketplaceError('Could not confirm the listing was created. Check My Listings before retrying. Uploaded photos were kept to avoid breaking a listing that may have been saved.')
  }
  const cleaned = await removePhotos(attemptedPaths)
  throw new MarketplaceError(cleaned
    ? 'Could not create the listing. Check your details and try again.'
    : 'Could not create the listing. Some uploaded photos could not be cleaned up.')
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
    .delete().eq('id', id).eq('seller_id', sellerId).select('image_paths').single()
  if (error) throw error

  const paths = safePhotoPaths(sellerId, data.image_paths)
  if (!data.image_paths?.length) return true
  if (!paths.length) return false

  // Leave photos referenced by a different listing in place.
  try {
    const unreferenced = []
    for (const path of paths) {
      const { data, error } = await listings().select('id').contains('image_paths', [path]).limit(1)
      if (error) return false
      if (!data.length) unreferenced.push(path)
    }
    const cleaned = await removePhotos(unreferenced)
    return cleaned && paths.length === new Set(data.image_paths).size
  } catch {
    return false
  }
}
