import { BadgeCheck, Bookmark, CircleCheck, Pencil, Trash2 } from 'lucide-react'
import { ContextMenu } from '../ui/ContextMenu'

import { listingEditPolicy, statuses, type Listing } from './listing'

const statusIcons = { Available: CircleCheck, Reserved: Bookmark, Sold: BadgeCheck }

export default function ListingMenu({ listing, busy = false, remove, restore, change }: { listing: Listing; busy?: boolean; remove?: () => void; restore?:()=>void; change?: (value: Listing['status']) => void }) {
  const { id, status } = listing
  const policy = listingEditPolicy(listing)
  return <ContextMenu label="Listing actions" actions={[
    { label: policy.mode === 'meetup' ? 'Update campus meetup' : 'Edit listing', to: '/marketplace/' + id + '/edit', icon: <Pencil aria-hidden="true" />,
      disabled: busy || policy.mode === 'read', disabledReason: busy ? 'Wait for the update to finish.' : policy.explanation },
    ...(change && status!=='Sold' ? statuses.filter(value => value !== status).map(value => {
      const Icon = statusIcons[value]
      return { label: 'Mark as ' + value, disabled: busy, run: () => change(value), icon: <Icon aria-hidden="true" /> }
    }) : []),
    ...(restore ? [{label:'Restore availability',run:restore,disabled:busy}] : []),
    ...(remove ? [{ label: 'Archive listing', run: remove, separator: true, disabled: busy,
      icon: <Trash2 aria-hidden="true" /> }] : []),
  ]} />
}
