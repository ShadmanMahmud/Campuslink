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
import { StudentHomeView } from '../../src/profile/StudentHomeView'
import { VisualAvatar } from '../../src/ui/VisualMedia'
import { ProfilePreview } from './ProfilePreview'
import { AuthPreview } from './AuthPreview'
import { BrandShowcase } from './BrandShowcase'
import { OnboardingPreview } from './OnboardingPreview'
import { MarketplacePreview } from './MarketplacePreview'
import { ClubsPreview } from './ClubsPreview'
import { ForumsPreview } from './ForumsPreview'
import { forumPreviewPath } from './forumFixture'
import { batch2Path } from './prototypeBatch2Fixture'
import { completionPreviewPath } from './prototypeCompletionFixture'
import { governancePreviewPath } from './studentGovernanceFixture'
import App from '../../src/App'
import { MessagingPreview } from './messaging/MessagingPreview'
import { messagingPreviewPath } from './messaging/fixtures'
import { clubPreviewPath, restrictedClub } from './clubFixture'
import { managementPreviewPath } from './managementFixture'
import { AdministratorPreview } from './AdministratorPreview'
import { adminPreviewPath } from './administratorFixture'
import { previewListing } from './marketplaceFixture'
import '../../src/ui/tokens.css'
import '../../src/index.css'
import '../../src/ui/foundations.css'
import '../../src/App.css'
import './home-preview.css'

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

export function HomePreview() {
  const { appearance, selectAppearance } = useAppearance()
  const [scenario, selectScenario] = useState('activity')
  const [rail, selectRail] = useState('expanded')
  const populated = scenario === 'activity'
  return <>
    <header className="container">
      <CompactToolbar aria-label="Home preview settings">
        <VisualAvatar name="Aisha Tan" />
        <SegmentedControl label="Appearance" value={appearance} options={[
          { value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' },
        ]} change={value => selectAppearance(parseAppearance(value))} />
        <label>Fixture <select value={scenario} onChange={event => selectScenario(event.target.value)}>
          <option value="activity">With activity</option><option value="empty">Empty</option>
          <option value="loading">Loading</option><option value="error">Error</option>
        </select></label>
        <label>Desktop sidebar width <select value={rail} onChange={event => selectRail(event.target.value)}>
          <option value="expanded">Expanded</option><option value="collapsed">Collapsed</option>
        </select></label>
      </CompactToolbar>
    </header>
    <div className="home-preview-content" data-rail={rail}>
      <StudentHomeView greeting="Good morning, Aisha" date="Tuesday, 8 December 2026"
        invitations={populated ? [{ id: 'invite', title: 'Respond to invitation · Campus volunteer day', to: '#preview-invitation' }] : []}
        events={populated ? [{ id: 'event', title: 'Student Makers Showcase', detail: 'Confirmed · Scheduled 12 Dec 2026, 2:00 pm · Main Atrium', to: '#preview-event' }] : []}
        updates={populated ? [
          { id: 'notice', kind: 'event', title: 'Student Makers Showcase', detail: 'The venue has moved to the Main Atrium.', to: '#preview-event' },
          { id: 'update', kind: 'announcement', title: 'December studio sessions', detail: 'Creative Arts Club', to: '#preview-update' },
          { id: 'update-2', kind: 'announcement', title: 'January open studio', detail: 'Creative Arts Club', to: '#preview-update-2' },
        ] : []}
        loading={scenario === 'loading'} failed={scenario === 'error'} retry={() => selectScenario('activity')} />
    </div>
  </>
}

if (import.meta.env.DEV && import.meta.env.MODE === 'component-preview' && location.hostname === 'localhost') {
  const params = new URLSearchParams(location.search)
  const view = params.get('view')
  const fixture = params.get('fixture')
  const authEntry = params.get('mode') === 'signup' ? '/signup' : '/login'
  const marketplacePaths: Record<string, string> = { details: '/' + previewListing, new: '/new', edit: '/' + previewListing + '/edit', 'moderated-meetup': '/' + previewListing + '/edit', mine: '/mine', restricted:'/mine' }
  const initialEntry = view === 'student-governance' ? governancePreviewPath(params.get('surface')) : (view === 'prototype-batch-2' || view === 'prototype-batch-3') ? batch2Path(params,restrictedClub) : view === 'prototype-completion' ? completionPreviewPath(params.get('surface'),params.get('question')) : view === 'auth'
    ? authEntry + (fixture === 'expired' ? '#error=access_denied' : '')
    : view === 'marketplace' ? '/marketplace' + (marketplacePaths[params.get('surface') ?? ''] ?? '')
      : view === 'clubs' ? clubPreviewPath(params.get('surface'))
        : view === 'management' ? managementPreviewPath(params.get('surface'), params.get('club'))
          : view === 'administrator' ? adminPreviewPath(params.get('surface'))
          : view === 'forums' ? forumPreviewPath(params.get('surface'))
          : view === 'messages' ? messagingPreviewPath(params.get('surface'))
            : view === 'profile' ? '/profile' : '/'
  createRoot(document.getElementById('root')!).render(
    <MemoryRouter initialEntries={[initialEntry]}>
      {view === 'student-governance' || view === 'prototype-completion' || view === 'prototype-batch-2' || view === 'prototype-batch-3' ? <App /> : view === 'home' ? <HomePreview /> : view === 'profile' ? <ProfilePreview /> :
        view === 'auth' ? <AuthPreview fixture={fixture} /> :
        view === 'marketplace' ? <MarketplacePreview /> : view === 'clubs' ? <ClubsPreview /> :
          view === 'management' ? <ClubsPreview management /> :
          view === 'administrator' ? <AdministratorPreview fixture={fixture} /> :
          view === 'forums' ? <ForumsPreview fixture={fixture} /> :
            view === 'messages' ? <MessagingPreview fixture={fixture} /> :
              view === 'brand' ? <BrandShowcase params={params} /> :
                view === 'onboarding' ? <OnboardingPreview params={params} /> : <Preview />}
    </MemoryRouter>,
  )
}
