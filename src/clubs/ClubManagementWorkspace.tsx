import { Building2, CalendarClock, CalendarDays, ChevronDown, ClipboardList, House, Mail, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Settings, ShieldCheck, SquarePen, UserRoundPlus, Users, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { IconButton } from '../ui/CompactControls'
import { ResultState } from '../ui/InteractionControls'
import { VisualAvatar } from '../ui/VisualMedia'
import useAsyncLoad from '../lib/useAsyncLoad'
import { clubsPageSize } from './clubsApi'
import { readManagementAccess, readManagementClubs, type ManagementAccess } from './clubManagementAccess'
import { dashboardPath, getLeaderEventDashboard } from './events/eventDashboardApi'
import { getPendingInvitations } from './invitationsApi'
import { getManagedOfficers, getRoleDirectory } from './officersApi'
import useClubRefresh from './useClubRefresh'
import ClubManagementEvents from './ClubManagementEvents'
import './management-workspace.css'

export type ManagementPreviews = { messages?: ReactNode; settings?: ReactNode; postApprovals?: ReactNode }

function MenuItems({ access, selected, onSelect, previews, eventContext }: {
  access: ManagementAccess; selected: string; onSelect?: () => void; previews?: ManagementPreviews; eventContext: boolean
}) {
  const base = '/clubs/' + access.club.id
  const leader = access.role === 'Leader'
  const items = [
    { id: 'overview', to: base + '/manage', label: 'Overview', icon: House, show: true },
    { id: 'members', to: base + '/manage/members', label: 'Members', icon: Users, show: true },
    { id: 'invitations', to: base + '/invitations', label: 'Invitations', icon: Mail, show: access.invitationTools },
    { id: 'officers', to: base + '/officers', label: 'Officers', icon: ShieldCheck, show: leader },
    { id: 'events', to: leader ? dashboardPath(access.club.id, 'published') : base + '/manage/events', label: 'Events', icon: CalendarDays, show: leader || access.proposals || eventContext },
    { id: 'posts', to: base + '/manage/posts', label: 'Posts', icon: SquarePen, show: access.posts },
    { id: 'messages', to: base + '/manage/messages', label: 'Messages', icon: MessageSquare, show: true },
    { id: 'settings', to: base + '/settings', label: 'Club Settings', icon: Settings, show: leader },
  ]
  return <nav className="management-nav" aria-label="Club Management destinations">
    {items.filter(item => item.show).map(({ id, to, label, icon: Icon }) => id === 'messages' && !previews?.messages ?
      <span className="management-disabled" key={id} aria-disabled="true" aria-label="Messages, preview only" title="Messages · Preview only"><Icon size={17} aria-hidden="true" /><span>{label}</span><small>Preview</small></span> :
      <Link key={id} to={to} aria-current={selected === id ? 'page' : undefined} aria-label={label} title={label} onClick={onSelect}>
        <Icon size={17} aria-hidden="true" /><span>{label}</span></Link>)}
    <Link className="management-exit" to={base}><Building2 size={17} aria-hidden="true" /><span>Club Home</span></Link>
  </nav>
}

function ClubSelector({ access, roster, loading, error, retry }: {
  access: ManagementAccess; roster: Awaited<ReturnType<typeof readManagementClubs>>;
  loading: boolean; error?: string; retry: () => void
}) {
  const navigate = useNavigate()
  const choices = roster.filter(club => club.id !== access.club.id)
  const label = useId()
  return <div className="management-selector">
    <VisualAvatar name={access.club.name} />
    <div className="management-selector-info"><strong id={label}>{access.club.name}</strong><small>{access.role}</small></div>
    <ChevronDown size={14} aria-hidden="true" />
    <select aria-label="Switch managed club" value={access.club.id}
      onChange={event => {
        if (document.dispatchEvent(new Event('campuslink:before-management-navigation', { cancelable: true }))) {
          void navigate('/clubs/' + event.currentTarget.value + '/manage')
        } else event.currentTarget.value = access.club.id
      }}>
      <option value={access.club.id}>{access.club.name} · {access.role}</option>
      {choices.map(club => <option key={club.id} value={club.id}>{club.name} · {club.role}</option>)}
    </select>
    {loading && <span className="activity-sr-only" role="status">Loading managed clubs…</span>}
    {error && <button className="management-selector-retry" type="button" onClick={retry}>Retry club list</button>}
  </div>
}

export default function ClubManagementWorkspace({ userId, clubId, section, explicit, previews, legacyNavigation, children }: {
  userId: string; clubId: string; section: string; explicit: boolean; previews?: ManagementPreviews; legacyNavigation?: ReactNode; children: ReactNode
}) {
  const { pathname } = useLocation()
  const focus = useClubRefresh()
  const load = useCallback((signal: AbortSignal) => readManagementAccess(clubId, userId, signal), [clubId, userId])
  const current = useAsyncLoad(load, 'Could not verify club management access.', focus.revision, 0, undefined, true, false)
  // Existing deep links still resolve through each page's original role or Event gate.
  // Discovery of workspace navigation must never replace an Event-specific capability check.
  if (!current?.data) {
    if (!explicit) return <main className="management-legacy">{legacyNavigation}{children}</main>
    return <main className="management-legacy">
      <Link to={'/clubs/' + clubId}>Back to club</Link>
      <h1>Club Management</h1>
      {!current ? <ResultState kind="loading">Checking club management access…</ResultState> :
        current.error ? <ResultState kind="error" retry={focus.refresh}>{current.error}</ResultState> :
          <ResultState kind="error">This management workspace is unavailable for this club or account.</ResultState>}
    </main>
  }
  const access = current.data
  return <Workspace active={access} section={section} userId={userId} revision={focus.revision} previews={previews}>
    {explicit && section === 'overview' ? <Overview key={clubId} access={access} revision={focus.revision} /> :
      explicit && section === 'members' ? children :
        explicit && section === 'posts' && !access.posts ? <ResultState kind="error">Post management is unavailable for your role.</ResultState> :
          explicit && section === 'messages' ? previews?.messages ?? <ResultState kind="empty">Messaging is available in the isolated design preview.</ResultState> :
            explicit && section === 'events' ? <ClubManagementEvents key={clubId} clubId={clubId} proposals={access.proposals} /> : children}
    {access.role === 'Leader' && explicit && section === 'posts' && pathname.replace(/\/$/, '').endsWith('/manage/posts') && previews?.postApprovals}
  </Workspace>
}

function Workspace({ active, section, userId, revision, previews, children }: {
  active: ManagementAccess; section: string; userId: string; revision: number; previews?: ManagementPreviews; children: ReactNode
}) {
  const { pathname } = useLocation()
  const [compact, setCompact] = useState(() => window.matchMedia?.('(min-width: 769px) and (max-width: 1010px)')?.matches ?? false)
  const [listRevision, setListRevision] = useState(0)
  const panel = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  const submitted = useRef(false)
  const dialogId = useId()
  const load = useCallback((signal: AbortSignal) => readManagementClubs(userId, signal), [userId])
  const roster = useAsyncLoad(load, 'Club list unavailable.', revision + listRevision, 0, undefined, true, false)
  const selector = { access: active, roster: roster?.data ?? [], error: roster?.error, loading: !roster,
    retry: () => setListRevision(value => value + 1) }
  const items = { access: active, selected: section, previews, eventContext: /\/events\/[^/]+\/manage\/?$/.test(pathname) }
  useEffect(() => {
    if (panel.current?.open) panel.current.close()
    if (submitted.current) { submitted.current = false; content.current?.focus() }
  }, [pathname])

  return <div className="management-workspace" data-compact={compact || undefined}>
    <aside className="management-rail">
      <div className="management-rail-top"><ClubSelector {...selector} />
        <IconButton label={compact ? 'Expand management sidebar' : 'Collapse management sidebar'} onClick={() => setCompact(value => !value)}>
          {compact ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </IconButton></div>
      <MenuItems {...items} />
    </aside>
    <div className="management-mobile">
      <IconButton label="Open management navigation" aria-haspopup="dialog" aria-controls={dialogId}
        onClick={event => { trigger.current = event.currentTarget; panel.current?.showModal() }}><Menu size={18} aria-hidden="true" /></IconButton>
      <span><strong>{active.club.name}</strong><small>{active.role}</small></span>
    </div>
    <dialog ref={panel} id={dialogId} className="management-drawer" aria-labelledby={dialogId + '-title'}
      onClose={() => { if (!submitted.current && document.activeElement !== content.current) trigger.current?.focus() }}
      onClick={event => { if (event.target === panel.current && event.clientX >= panel.current.getBoundingClientRect().right) panel.current.close() }}>
      <header><h2 id={dialogId + '-title'}>Club Management</h2><IconButton label="Close management navigation" onClick={() => panel.current?.close()}><X size={18} aria-hidden="true" /></IconButton></header>
      <ClubSelector {...selector} />
      <MenuItems {...items} onSelect={() => { submitted.current = true; panel.current?.close(); content.current?.focus() }} />
    </dialog>
    <main ref={content} tabIndex={-1} className="management-workspace-content" aria-label="Management content">{previews && <p className="management-preview-label">Design preview · fictional data</p>}{children}</main>
  </div>
}

const shortPageCount = (rows: unknown[], count = rows.length) => rows.length <= clubsPageSize ? count : undefined

function Overview({ access, revision }: { access: ManagementAccess; revision: number }) {
  const { club, role, invitationTools, proposals, posts } = access
  const base = '/clubs/' + club.id
  const leader = role === 'Leader'
  const load = useCallback(async (signal: AbortSignal) => {
    const [members, officers, invitations, published, pendingOfficers, pendingEvents, attention] = await Promise.allSettled([
      Promise.all((['leader', 'officer', 'member'] as const).map(role => getRoleDirectory(club.id, role, true, 0, null, signal))),
      leader ? getManagedOfficers(club.id, 'accepted', 0, signal) : Promise.resolve(undefined),
      invitationTools ? getPendingInvitations(club.id, 0, signal) : Promise.resolve(undefined),
      leader ? getLeaderEventDashboard(club.id, 'published', '', { limit: clubsPageSize + 1, offset: 0 }, signal) : Promise.resolve(undefined),
      leader ? getManagedOfficers(club.id, 'pending', 0, signal) : Promise.resolve(undefined),
      leader ? getLeaderEventDashboard(club.id, 'pending_approval', '', { limit: 1, offset: 0 }, signal) : Promise.resolve(undefined),
      leader ? getLeaderEventDashboard(club.id, 'needs_attention', '', { limit: 1, offset: 0 }, signal) : Promise.resolve(undefined),
    ])
    const value = <T,>(result: PromiseSettledResult<T>) => result.status === 'fulfilled' ? result.value : undefined
    const directory = value(members), accepted = value(officers), offers = value(invitations), events = value(published)
    return {
      memberCount: directory?.every(rows => rows.length <= clubsPageSize) ? directory.flat().length : undefined,
      officerCount: accepted && shortPageCount(accepted, accepted.filter(row => row.eligible_now).length),
      invitationCount: offers && shortPageCount(offers),
      eventCount: events && shortPageCount(events, events.filter(row => row.effective_status === 'active').length),
      hasInvitations: Boolean(offers?.length), hasOfficers: Boolean(value(pendingOfficers)?.length),
      hasApproval: Boolean(value(pendingEvents)?.length), hasAttention: Boolean(value(attention)?.length),
    }
  }, [club.id, invitationTools, leader])
  const overview = useAsyncLoad(load, 'Could not load club activity.', revision, 0, undefined, true, false)
  const data = overview?.data
  const metrics = [
    ['Active members', data?.memberCount, Users, base + '/manage/members'],
    ['Pending invitations', data?.invitationCount, Mail, base + '/invitations/pending'],
    ['Upcoming Events', data?.eventCount, CalendarDays, dashboardPath(club.id, 'published')],
    ['Current officers', data?.officerCount, ShieldCheck, base + '/officers'],
  ] as const
  const tasks = [
    [data?.hasInvitations, 'Pending membership invitations', base + '/invitations/pending', Mail],
    [data?.hasApproval, 'Events awaiting university approval', dashboardPath(club.id, 'pending_approval'), CalendarClock],
    [data?.hasAttention, 'Events requiring attention', dashboardPath(club.id, 'needs_attention'), CalendarDays],
    [data?.hasOfficers, 'Pending officer appointments', base + '/officers#pending-officers', ShieldCheck],
  ] as const

  return <section className="management-overview" aria-labelledby="management-overview-title">
    <header className="management-heading"><VisualAvatar name={club.name} /><div><span>Overview · Club {role}</span><h1 id="management-overview-title">{club.name}</h1></div></header>
    {metrics.some(([, count]) => count !== undefined) && <div className="management-metrics" aria-label="Club statistics">
      {metrics.map(([label, count, Icon, to]) => count === undefined ? null :
        <Link key={label} to={to}><Icon size={17} aria-hidden="true" /><strong>{count}</strong><span>{label}</span></Link>)}
    </div>}
    {(invitationTools || proposals || posts || leader) && <section className="management-section"><h2>Quick actions</h2>
      <div className="management-quick">
        {invitationTools && <Link to={base + '/invitations'}><UserRoundPlus size={16} aria-hidden="true" />Invite Member</Link>}
        {proposals && <Link to={base + (leader ? '/event-plans/new' : '/event-proposals/new')}><Plus size={16} aria-hidden="true" />{leader ? 'Create Event' : 'Propose Event'}</Link>}
        {posts && <Link to={base + '/manage/posts?action=create'}><SquarePen size={16} aria-hidden="true" />Create Post</Link>}
        {leader && <Link to={base + '/officers?action=appoint'}><ShieldCheck size={16} aria-hidden="true" />Appoint Officer</Link>}
      </div>
    </section>}
    <section className="management-section"><h2>Needs attention</h2>
      {!overview && <ResultState kind="loading">Loading club activity…</ResultState>}
      {overview?.error && <ResultState kind="error">{overview.error}</ResultState>}
      {tasks.some(([shown]) => shown) ? <ul className="management-attention">
        {tasks.map(([shown, label, to, Icon]) => shown ? <li key={label}><Link to={to}><Icon size={17} aria-hidden="true" />{label}</Link></li> : null)}
      </ul> : data && <ResultState kind="empty">No action items in the available records.</ResultState>}
    </section>
    {leader && <section className="management-section management-event-links"><h2>Event planning</h2>
      <Link to={base + '/event-proposals'}><ClipboardList size={16} aria-hidden="true" />Officer proposals</Link>
      <Link to={dashboardPath(club.id, 'drafts')}>Draft Event plans</Link>
      <Link to={dashboardPath(club.id, 'history')}>Event history</Link>
    </section>}
  </section>
}
