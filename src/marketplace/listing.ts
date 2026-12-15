export const categories = ['Textbooks', 'Electronics', 'Furniture', 'Fashion', 'Other'] as const
export const conditions = ['New', 'Like New', 'Good', 'Fair'] as const
export const statuses = ['Available', 'Reserved', 'Sold'] as const

export type ListingFields = {
  title: string
  description: string
  price: number
  is_negotiable: boolean
  category: typeof categories[number]
  item_condition: typeof conditions[number]
  meetup_location_id?: string | null
  meetup_other?: string | null
  meetup_instructions?: string | null
  meetup_acknowledged?: boolean
  meetup_custom_declared?: boolean
}

export type Listing = ListingFields & {
  id: string
  seller_id: string
  status: typeof statuses[number]
  image_paths: string[] | null
  created_at: string
  owner_archived_at?: string | null
  moderation_state?: 'clear' | 'archived' | 'blocked'
  meetup_location_name?: string | null
  trade_open?: boolean
  listing_revision?: string
  hold_revision?: string | null
  meetup_policy_version?: number | null
  can_fix_moderated_meetup?: boolean
  historical_snapshot?: boolean
}

export function listingEditPolicy(listing: Listing) {
  if (listing.status === 'Sold') return { mode: 'read' as const, explanation: 'Sold listings are retained as a record of the sale.' }
  if (listing.moderation_state === 'blocked' || listing.moderation_state === 'archived') {
    if (listing.can_fix_moderated_meetup) {
      return { mode: 'meetup' as const, explanation: 'Update the campus meetup for review. The listing stays unavailable until an administrator clears moderation.' }
    }
    return { mode: 'read' as const, explanation: 'The listing is under administrative moderation.' }
  }
  if (listing.owner_archived_at || listing.trade_open === false) {
    return { mode: 'meetup' as const, explanation: 'You can correct the campus meetup before restoring availability.' }
  }
  return { mode: 'full' as const, explanation: undefined }
}

export const meetupWarning='CampusLink does not process payments. Buyers and sellers must meet on campus, inspect the item and arrange payment directly during the meetup. Do not send advance payments or share sensitive banking information.'

export const imageExtensions = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])

export const maxPhotos = 5
const maxPhotoSize = 5 * 1024 * 1024
const ringgit = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' })
export const formatPrice = (price: number) => ringgit.format(price)

export class MarketplaceError extends Error {}

export function validatePhotos(files: File[]) {
  if (files.length > maxPhotos) throw new MarketplaceError('Choose up to 5 photos.')
  for (const file of files) {
    if (!imageExtensions.has(file.type)) throw new MarketplaceError('Choose JPEG, PNG, or WebP photos.')
    if (file.size === 0 || file.size > maxPhotoSize) {
      throw new MarketplaceError('Each photo must be larger than 0 bytes and at most 5 MB.')
    }
  }
}

export function listingFields(form: FormData): ListingFields {
  const title = String(form.get('title') ?? '').trim()
  const description = String(form.get('description') ?? '').trim()
  const price = String(form.get('price') ?? '').trim()
  const category = categories.find((value) => value === form.get('category'))
  const condition = conditions.find((value) => value === form.get('condition'))

  if (title.length < 3 || title.length > 120) throw new MarketplaceError('Enter a title between 3 and 120 characters.')
  if (description.length < 10 || description.length > 3000) {
    throw new MarketplaceError('Enter a description between 10 and 3,000 characters.')
  }
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(price)) {
    throw new MarketplaceError('Enter a price from RM 0 to RM 99,999,999.99 with up to two decimal places.')
  }
  if (!category || !condition) throw new MarketplaceError('Choose a category and condition.')
  return {
    title,
    description,
    price: Number(price),
    category,
    item_condition: condition,
    is_negotiable: form.get('negotiable') === 'on',
  }
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof MarketplaceError ? error.message : fallback
}
