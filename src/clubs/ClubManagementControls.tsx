import { ContextMenu } from '../ui/ContextMenu'
import { CompactPages } from '../ui/CompactControls'
import { clubsPageSize } from './clubsApi'

export function ManagementPages({ page, count, disabled, onPage }: { page: number; count: number; disabled?: boolean; onPage: (page: number) => void }) {
  return <CompactPages page={page} more={count > clubsPageSize} busy={disabled} change={onPage} />
}

export function ManagementMenu({ label, actions }: { label: string; actions: { label: string; disabled?: boolean; run: () => void }[] }) {
  return <ContextMenu label={label} actions={actions} />
}
