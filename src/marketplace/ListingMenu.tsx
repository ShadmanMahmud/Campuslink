import { BadgeCheck, Bookmark, CircleCheck, Pencil, Trash2 } from 'lucide-react'
import { ContextMenu } from '../ui/ContextMenu'

import { statuses, type Listing } from './listing'

const statusIcons = { Available: CircleCheck, Reserved: Bookmark, Sold: BadgeCheck }

export default function ListingMenu({ id, busy = false, remove, restore, status, change }: { id: string; busy?: boolean; remove?: () => void; restore?:()=>void; status?: Listing['status']; change?: (value: Listing['status']) => void }) {
  return <ContextMenu label="Listing actions" actions={[
    { label: 'Edit listing', to: '/marketplace/' + id + '/edit', icon: <Pencil aria-hidden="true" />, disabled: busy,
      disabledReason: busy ? 'Wait for the update to finish.' : undefined },
    ...(change && status!=='Sold' ? statuses.filter(value => value !== status).map(value => {
      const Icon = statusIcons[value]
      return { label: 'Mark as ' + value, disabled: busy, run: () => change(value), icon: <Icon aria-hidden="true" /> }
    }) : []),
    ...(restore ? [{label:'Restore availability',run:restore,disabled:busy}] : []),
    ...(remove ? [{ label: 'Archive listing', run: remove, separator: true, disabled: busy,
      icon: <Trash2 aria-hidden="true" /> }] : []),
  ]} />
}
