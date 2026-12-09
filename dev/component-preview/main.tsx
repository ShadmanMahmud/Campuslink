import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, NavLink, useLocation } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { ContextMenu } from '../../src/ui/ContextMenu'
import { CompactPages, CompactSearch, CompactToolbar } from '../../src/ui/CompactControls'
import { ActionButton, ResultState, SegmentedControl, StatusBadge, TabNavigation } from '../../src/ui/InteractionControls'
import { Toast } from '../../src/ui/Toast'
import { useConfirmation } from '../../src/ui/useConfirmation'
import { parseAppearance, useAppearance } from '../../src/workspaces/appearance'
import '../../src/ui/tokens.css'
import '../../src/index.css'
import '../../src/ui/foundations.css'
import '../../src/App.css'

export function Preview() {
  const { appearance, selectAppearance } = useAppearance()
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const { confirm, dialog } = useConfirmation()
  const { pathname } = useLocation()

  function askRemoval() {
    void confirm({
      title: 'Remove this preview item?',
      description: 'Only the local preview state is affected.',
      requiredReason: 'Removal reason',
      confirmLabel: 'Remove',
      destructive: true,
    }, async () => { setNotice('Preview item removed.') })
  }

  return <main className="container">
    <h1>Component preview</h1>
    <p>Local examples with fictional data.</p>
    <CompactToolbar aria-label="Preview controls">
      <SegmentedControl label="Appearance" value={appearance} options={[
        { value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' },
      ]} change={value => selectAppearance(parseAppearance(value))} />
      <StatusBadge state="pending" tone="warning">Pending</StatusBadge>
      <CompactSearch label="Search preview items" value={query} change={setQuery} />
      <select aria-label="Filter preview items" value={filter} onChange={event => { setFilter(event.target.value); setPage(0) }}>
        <option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option>
      </select>
      <ActionButton variant="primary" onClick={() => setNotice('Preview changes saved.')}>Save</ActionButton>
      <ActionButton pending>Save</ActionButton>
      <ContextMenu label="Preview item actions" actions={[
        { label: 'Edit', icon: <Pencil aria-hidden="true" />, run: () => setNotice('Preview item selected.') },
        { label: 'Archive', disabled: true, disabledReason: 'Available after review.', run: () => {} },
        { label: 'Remove', icon: <Trash2 aria-hidden="true" />, separator: true, destructive: true, run: askRemoval },
      ]} />
    </CompactToolbar>
    <TabNavigation aria-label="Preview sections">
      <NavLink end to="/">Results</NavLink><NavLink to="/loading">Loading</NavLink><NavLink to="/error">Error</NavLink>
    </TabNavigation>
    {pathname === '/loading' ? <ResultState kind="loading">Loading preview results…</ResultState> :
      pathname === '/error' ? <ResultState kind="error" retry={() => setNotice('Preview retried.')}>Could not load this preview.</ResultState> :
        <ResultState kind="empty">{query || filter !== 'all' ? 'No preview items match these filters.' : 'No preview items.'}</ResultState>}
    <CompactPages page={page} more={page === 0} change={setPage} />
    <Toast message={notice} dismiss={() => setNotice('')} />
    {dialog}
  </main>
}

if (import.meta.env.DEV && import.meta.env.MODE === 'component-preview' && location.hostname === 'localhost') {
  createRoot(document.getElementById('root')!).render(<MemoryRouter><Preview /></MemoryRouter>)
}
