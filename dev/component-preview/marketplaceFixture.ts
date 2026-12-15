import type { Listing, ListingFields } from '../../src/marketplace/listing'
import type { ListingQuery } from '../../src/marketplace/marketplaceApi'

export const previewSeller = '10000000-0000-4000-8000-000000000001'
export const previewListing = '10000000-0000-4000-8000-000000000010'
export const searchDelay = 120
const otherSeller = '10000000-0000-4000-8000-000000000002'
const scene = new URLSearchParams(window.location.search).get('surface')
const fixtureLocation={id:'10000000-0000-4000-8000-000000000099',name:'Synthetic public campus entrance'}
const sellers = [
  { id: previewSeller, fullName: 'Aisha Tan', university: 'Taylor’s University' },
  { id: otherSeller, fullName: 'Jamie Lee', university: 'Taylor’s University' },
]

const records: Listing[] = [
  { ...common(10, 'Wireless headphones', 'Electronics', 85, ['headphones', 'headphones-side']), description: 'Over-ear wireless headphones with a soft travel case. The ear cushions and controls are in good condition. Available for collection on campus.', is_negotiable: true },
  { ...common(11, 'Design fundamentals, second edition', 'Textbooks', 32, ['book'], otherSeller), item_condition: 'Good' },
  { ...common(12, 'Canvas weekend tote', 'Fashion', 24, ['tote']), status: 'Reserved' },
  { ...common(13, 'Adjustable study lamp', 'Furniture', 45, ['lamp']), status: 'Sold' },
]

function common(index: number, title: string, category: Listing['category'], price: number, images: string[], owner = previewSeller): Listing {
  return {
    id: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`, seller_id: owner, title, category, price,
    image_paths: images.map(image => `${owner}/${image}.png`), description: 'Fictional product for local review.',
    created_at: '2026-12-08T09:00:00.000Z', item_condition: 'Like New', is_negotiable: false, status: 'Available',
    meetup_location_id:fixtureLocation.id,meetup_location_name:fixtureLocation.name,meetup_acknowledged:true,meetup_policy_version:2,
    moderation_state:'clear',trade_open:true,
  }
}

if(scene==='moderated-meetup') Object.assign(records[0],{
  moderation_state:'blocked',trade_open:false,can_fix_moderated_meetup:true,meetup_policy_version:1,
  meetup_location_id:'10000000-0000-4000-8000-000000000098',meetup_location_name:'Synthetic former entrance',
})

function delay(milliseconds: number) {
  return new Promise<void>(resolve => setTimeout(resolve, milliseconds))
}

export async function browseListings(filters: ListingQuery, signal: AbortSignal) {
  if (scene === 'loading') await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  if (scene === 'error') throw Error('Local fixture read failed')
  if (scene === 'empty' || scene === 'quiet') return { items: [], hasNext: false }
  const items = records.filter(record =>
    (filters.seller || (record.status!=='Sold' && !record.owner_archived_at)) &&
    (!filters.location || record.meetup_location_id===filters.location) &&
    (!filters.seller || record.seller_id === filters.seller) &&
    (!filters.category || record.category === filters.category) &&
    (!filters.status || record.status === filters.status) &&
    record.title.toLowerCase().includes(filters.search?.toLowerCase() ?? ''),
  )
  if (filters.sort === 'low' || filters.sort === 'high') items.sort((a, b) => filters.sort === 'low' ? a.price - b.price : b.price - a.price)
  return { items:scene==='restricted'?items.map(item=>({...item,trade_open:false})):items, hasNext: false }
}

export async function getMarketplaceSellers(listingIds: string[]) {
  const owners = new Set(records.filter(record => listingIds.includes(record.id)).map(record => record.seller_id))
  return sellers.filter(seller => owners.has(seller.id))
}
export async function getSeller(listingId: string, sellerId: string) {
  return (await getMarketplaceSellers([listingId])).find(seller => seller.id === sellerId) ?? null
}
export async function suggestListingTitles(term: string, category: string, signal: AbortSignal) {
  return (await browseListings({ search: term, category, page: 0 }, signal)).items.map(record => record.title)
}
export async function getListing(id: string, _signal: AbortSignal, owner?: string) {
  return records.find(record => record.id === id && (!owner || record.seller_id === owner)) ?? null
}
export function safePhotoPaths(owner: string, paths: string[] | null) {
  return (paths ?? []).filter(path => path.startsWith(`${owner}/`)).slice(0, 5)
}
export async function updateListing(user: string, listing: Listing, fields: Partial<Listing>) {
  const record = await getListing(listing.id, new AbortController().signal, user)
  if (!record) throw Error('Local fixture denied')
  Object.assign(record, fields)
  if (scene==='moderated-meetup') record.can_fix_moderated_meetup=false
  return record
}
export async function listingAction(user:string, listing:Listing, action:string, confirmed=false) {
  const record=await getListing(listing.id,new AbortController().signal,user)
  if(!record || record.status!==listing.status) throw Error('Local fixture denied')
  if(action==='archive') {record.owner_archived_at=new Date().toISOString();record.trade_open=false}
  else if(action==='restore' && record.status!=='Sold') {record.owner_archived_at=null;record.trade_open=true}
  else if(record.status!=='Sold' && (action==='Available'||action==='Reserved'||(action==='Sold'&&confirmed))) {
    record.status=action;record.trade_open=action!=='Sold'
  } else throw Error('Local fixture denied')
  return listing.id
}
export async function meetupLocations(){return [fixtureLocation]}
export async function sellingNotice(){return scene==='restricted' ? {restricted:true,expires_at:null,reason:'Synthetic restriction for review.'} : null}
export async function createListing(user: string, fields: ListingFields, files: File[], onPhotoUploaded?: (count: number) => void) {
  for (let index = 0; index < files.length; index++) {
    await delay(350)
    onPhotoUploaded?.(index + 1)
  }
  const record = { ...common(99, fields.title, fields.category, fields.price, [], user), ...fields }
  records.unshift(record)
  return record.id
}

const art: Record<string, { background: string; shape: string }> = {
  calculator: { background: '#b8c6d6', shape: '<g transform="rotate(-12 320 230)"><rect x="244" y="70" width="152" height="302" rx="14" fill="#253850"/><rect x="258" y="88" width="124" height="67" rx="5" fill="#adc3b6"/><text x="367" y="130" fill="#263d35" font-size="24" text-anchor="end" font-family="monospace">0.00</text><path d="M265 191h105m-105 37h105m-105 37h105m-105 37h105m-105 37h105" stroke="#a5b6ca" stroke-width="16" stroke-linecap="round" stroke-dasharray="15 14"/></g>' },
  headphones: { background: '#a5b6ca', shape: '<path d="M212 304v-94a108 108 0 0 1 216 0v94" fill="none" stroke="#222c3c" stroke-width="23"/><path d="M225 188a96 96 0 0 1 190 0" fill="none" stroke="#5d6e82" stroke-width="4"/><rect x="187" y="239" width="77" height="129" rx="34" fill="#243449"/><rect x="376" y="239" width="77" height="129" rx="34" fill="#243449"/><rect x="228" y="246" width="30" height="115" rx="15" fill="#111a2a"/><rect x="382" y="246" width="30" height="115" rx="15" fill="#111a2a"/>' },
  'headphones-side': { background: '#a9b2aa', shape: '<g transform="rotate(-18 320 226)"><path d="M225 298v-80a95 114 0 0 1 190 0v80" fill="none" stroke="#28384c" stroke-width="22"/><ellipse cx="224" cy="310" rx="40" ry="61" fill="#182638"/><ellipse cx="408" cy="310" rx="51" ry="63" fill="#263748"/><ellipse cx="414" cy="309" rx="37" ry="49" fill="#3a4b61"/></g>' },
  book: { background: '#bd9c7e', shape: '<g transform="rotate(-13 320 225)"><rect x="219" y="93" width="211" height="280" rx="5" fill="#e6d4b7"/><rect x="205" y="85" width="211" height="278" rx="5" fill="#343e55"/><path d="M219 85v278m23-86h146m-146 18h95" stroke="#b7c8dd" opacity=".6"/><circle cx="311" cy="184" r="59" fill="none" stroke="#deae76" stroke-width="2"/><path d="m252 223 59-98 62 98z" fill="#e4ba83" opacity=".66"/></g>' },
  tote: { background: '#b5c0a7', shape: '<path d="M253 210v-50c0-84 134-84 134 0v50" fill="none" stroke="#b39268" stroke-width="14"/><path d="M205 190h230l29 177H176z" fill="#e8cfaa"/><path d="m205 197-22 162m252-162 22 162" fill="none" stroke="#bd9d71" stroke-width="2"/><path d="M251 268h138v47H251z" fill="#d9bb8f"/><path d="m282 301 38-23 39 23" fill="none" stroke="#5c6d59" stroke-width="3"/>' },
  lamp: { background: '#c7ad92', shape: '<ellipse cx="330" cy="366" rx="111" ry="19" fill="#2a3b4a"/><path d="m331 351 21-140-76-47" fill="none" stroke="#293945" stroke-width="13"/><circle cx="352" cy="211" r="12" fill="#4b647b"/><path d="M219 154c10-57 70-54 100-21l-40 75h-88z" fill="#536a65"/><path d="m191 208 88 0 18-34-92 9z" fill="#dcbe83"/>' },
}

export const photos = {
  async download(path: string) {
    const image = art[path.split('/').at(-1)?.replace('.png', '') ?? '']
    if (!image) return { data: null, error: new Error('Photo fixture unavailable') }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="460" viewBox="0 0 640 460"><defs>' +
      '<radialGradient id="light"><stop stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '<filter id="blur"><feGaussianBlur stdDeviation="17"/></filter></defs>' +
      `<rect width="640" height="460" fill="${image.background}"/><rect width="640" height="460" fill="url(#light)"/>` +
      '<ellipse cx="330" cy="366" rx="156" ry="22" fill="#16263a" opacity=".35" filter="url(#blur)"/>' + image.shape + '</svg>'
    const bitmap = new Image()
    bitmap.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
    await bitmap.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 460
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    const data = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    return data ? { data, error: null } : { data: null, error: new Error('Photo fixture unavailable') }
  },
}
