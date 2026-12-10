import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, GraduationCap, MessageCircle, MessageSquareText, Plus, ShieldCheck } from 'lucide-react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { CompactSearch } from '../../../src/ui/CompactControls'
import { ResultState, TabNavigation } from '../../../src/ui/InteractionControls'
import { Toast } from '../../../src/ui/Toast'
import AccountMenu from '../../../src/workspaces/AccountMenu'
import { studentDestinations } from '../../../src/workspaces/workspaceNavigation'
import { Conversation } from './Conversation'
import { AdminCompose, AdminGroups, AdminReports, Directory, MarketplacePage, MembershipPage } from './Directories'
import { admin, adminInbox, inbox, messagingFixture, student } from './fixtures'
import { apply, canOpen, person, readThread, summary, unreadCount, type Command, type Scope, type State } from './model'
import { Identity, MessageTime } from './presentation'
import { campusDay, threadIdentity } from './presentationData'
import './messaging.css'

function PreviewFrame({ actor, adminMode, thread, state, children }: {
  actor: string; adminMode: boolean; thread: boolean; state: State; children: ReactNode
}) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    main.current?.querySelector<HTMLElement>(thread ? '.msg-thread-header h2, .msg-denied h2' : 'h1')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [pathname, thread])
  return <div className="workspace-shell msg-shell" data-workspace={adminMode ? 'administrator' : 'student'}
    data-sidebar={adminMode ? 'hidden' : 'expanded'} data-chat={thread || undefined}>
    <header className="workspace-header">
      <Link to={adminMode ? adminInbox : inbox} className="wordmark"><span className="workspace-mark"><GraduationCap aria-hidden="true" /></span>CampusLink</Link>
      <AccountMenu studentWorkspace={false} pathname={pathname} verifiedStudent={false} profileName={person(state, actor)?.name}
        mode={adminMode ? 'administrator' : 'student'} onWorkspaceChange={mode => void navigate(mode === 'administrator' ? adminInbox : inbox)}>{null}</AccountMenu>
    </header>
    {!adminMode && <nav className="workspace-navigation" aria-label="Campus destinations in preview">
      {studentDestinations.map(({ to, label, mobileLabel, icon: Icon }) =>
        <span key={to} className="msg-scaffold-link" data-short={mobileLabel} aria-disabled="true" aria-label={label}>
          <Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span>
        </span>)}
    </nav>}
    <div className="workspace-content"><main className="msg-preview" ref={main}>{children}</main></div>
  </div>
}

function InboxHeader({ adminMode }: { adminMode: boolean }) {
  if (adminMode) return <header className="msg-admin-heading"><ShieldCheck size={18} aria-hidden="true" /><h1 tabIndex={-1}>University messages</h1></header>
  return <>
    <div className="msg-preview-label">{adminMode ? 'Administrator design preview' : 'Design preview'} · Fictional data</div>
    <header className="msg-banner">
      <div className="msg-banner-copy">
        {adminMode ? <ShieldCheck size={19} aria-hidden="true" /> : <MessageSquareText size={19} aria-hidden="true" />}
        <h1 tabIndex={-1}>{adminMode ? 'University messages' : 'Messages'}</h1>
        <p>{adminMode ? 'Official communication and moderation' : 'University, clubs and Marketplace'}</p>
      </div>
      <svg className="msg-banner-art" viewBox="0 0 220 144" aria-hidden="true" focusable="false">
        <circle cx="155" cy="80" r="77" fill="currentColor" opacity=".13" />
        <path d="M57 41h106a13 13 0 0 1 13 13v39a13 13 0 0 1-13 13h-31l-22 16v-16H57a13 13 0 0 1-13-13V54a13 13 0 0 1 13-13z" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M79 67h64M79 83h45M190 34v19m-10-9h19M41 109v12m-6-6h12" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    </header>
  </>
}

function InboxList({ state, actor, base, selected, fixture, retry }: {
  state: State; actor: string; base: string; selected?: string; fixture: string | null; retry: () => void
}) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const threads = state.threads.filter(thread => canOpen(state, actor, thread))
    .map(thread => {
      const identity = threadIdentity(state, actor, thread)
      const last = readThread(state, actor, thread).at(-1)
      return { thread, identity, last, unread: unreadCount(state, actor, thread) }
    }).filter(item => !term || [item.identity.name, item.identity.detail, item.last ? summary(item.last) : ''].some(value => value.toLowerCase().includes(term)))
    .sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0))
  const list = fixture === 'empty' ? [] : threads
  return <>
    <div className="msg-section-head">
      <h2>Chats</h2>
      <CompactSearch label="Search conversations" value={query} change={setQuery} />
    </div>
    {fixture === 'loading' ? <ResultState kind="loading">Loading conversations…</ResultState> :
      fixture === 'error' ? <ResultState kind="error" retry={retry}>Couldn’t load conversations.</ResultState> :
        list.length ? <nav className="msg-inbox-rows" aria-label="Conversations">{list.map(({ thread, identity, last, unread }) =>
          <Link to={base + '/chat/' + thread.id} className="msg-inbox-row" key={thread.id} aria-current={selected === thread.id ? 'page' : undefined}>
            <Identity {...identity} />
            <span className="msg-inbox-meta">{last && <MessageTime date={last.at} day={campusDay(last.at) !== campusDay(state.now)} />}
              {unread > 0 && <span className="msg-unread" aria-label={unread + ' unread messages'}>{unread}</span>}</span>
            <span className="msg-inbox-excerpt">{last ? summary(last) : 'No messages yet'}</span>
          </Link>)}</nav> : <ResultState kind="empty">{term ? 'No conversations match your search.' : 'No conversations yet.'}</ResultState>}
  </>
}

function InboxTabs({ adminMode, area, base }: { adminMode: boolean; area: string; base: string }) {
  return <TabNavigation className="msg-tabs" aria-label="Messaging sections">
    <Link to={base} aria-current={!area || area === 'chat' ? 'page' : undefined}>Chats</Link>
    {adminMode ? <>
      <NavLink to={base + '/new'}>New Message</NavLink><NavLink to={base + '/moderation'}>Group moderation</NavLink><NavLink to={base + '/reports'}>Reports</NavLink>
    </> : <>
      <Link to={base + '/clubs'} aria-current={area === 'clubs' || area === 'club' ? 'page' : undefined}>Clubs</Link>
      <Link to={base + '/marketplace'} aria-current={area === 'marketplace' || area === 'listing' ? 'page' : undefined}>Marketplace</Link>
    </>}
  </TabNavigation>
}

export function MessagingPreview({ fixture, adminBase = adminInbox, embedded = false }: { fixture: string | null; adminBase?: string; embedded?: boolean }) {
  const [state, setState] = useState(() => messagingFixture(fixture))
  const [result, setResult] = useState(fixture)
  const [notice, setNotice] = useState('')
  const current = useRef(state)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const adminMode = pathname.startsWith(adminBase)
  const base = adminMode ? adminBase : inbox
  const actor = adminMode ? admin : student
  const [area = '', id] = pathname.slice(base.length).split('/').filter(Boolean)
  const selected = area === 'chat' ? state.threads.find(thread => thread.id === id) : undefined
  const thread = selected && canOpen(state, actor, selected) ? selected : undefined
  function mutate(command: Command) {
    const next = apply(current.current, actor, command)
    current.current = next.state
    setState(next.state)
    return next.threadId
  }

  useEffect(() => {
    if (!thread) return
    const next = apply(current.current, actor, { type: 'seen', thread: thread.id })
    current.current = next.state
    setState(next.state)
  }, [thread, actor])

  function start(target: string, scope: Scope) {
    try {
      const next = mutate({ type: 'start', target, scope })
      if (next) void navigate(base + '/chat/' + next)
    } catch (failure) { setNotice(failure instanceof Error ? failure.message : 'Could not start the conversation.') }
  }

  const content = <>
    <div className="msg-workspace" data-open={area === 'chat' || undefined}>
      <aside className="msg-inbox">
        <InboxHeader adminMode={adminMode} />
        <InboxTabs adminMode={adminMode} area={area} base={base} />
        <InboxList state={state} actor={actor} base={base} selected={thread?.id} fixture={result} retry={() => setResult(null)} />
      </aside>
      <div className="msg-content">
        {area === 'chat' ? thread
          ? <Conversation key={actor + '/' + thread.id} state={state} actor={actor} thread={thread} home={base} mutate={mutate} failFirst={fixture === 'send-error'} />
          : <section className="msg-panel msg-denied"><h2 tabIndex={-1}>Conversation unavailable</h2>
            <Link className="msg-inline" to={base}><ArrowLeft size={16} />Back to inbox</Link>
            <ResultState kind="error">You don’t have access to this conversation.</ResultState>
          </section>
          : <section className="msg-panel" data-landing={!area || undefined}>
            {adminMode ? area === 'new' ? <AdminCompose state={state} actor={actor} start={start} /> :
              area === 'moderation' ? <AdminGroups state={state} actor={actor} id={id} mutate={mutate} base={base} /> :
                area === 'reports' ? <AdminReports state={state} actor={actor} /> :
                  <div className="msg-landing"><span><ShieldCheck size={26} /></span><h2>Official messages</h2>
                    <p>Select a conversation or contact a student.</p><Link to={base + '/new'} className="msg-link-primary"><Plus size={16} />New Message</Link></div>
              : area === 'clubs' ? <Directory key={id} state={state} actor={actor} id={id} start={start} /> :
                area === 'club' ? <MembershipPage state={state} actor={actor} id={id} start={start} /> :
                  area === 'marketplace' || area === 'listing' ? <MarketplacePage state={state} actor={actor} id={id} start={start} /> :
                    <div className="msg-landing"><span><MessageCircle size={26} /></span><h2>Select a conversation</h2><p>Open a chat or find a contact in Clubs or Marketplace.</p></div>}
          </section>}
      </div>
    </div>
    <Toast message={notice} dismiss={() => setNotice('')} />
  </>
  return embedded ? <div className="msg-preview msg-admin-embedded">{content}</div> :
    <PreviewFrame actor={actor} adminMode={adminMode} thread={area === 'chat'} state={state}>{content}</PreviewFrame>
}
