import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight, Bookmark, BookOpen, CornerDownRight, GraduationCap, LayoutGrid, MessageCircle, PenLine, Plus } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { CompactSearch, CompactToolbar } from '../../src/ui/CompactControls'
import { ContextMenu } from '../../src/ui/ContextMenu'
import { ActionButton, ResultState, TabNavigation } from '../../src/ui/InteractionControls'
import { VisualAvatar } from '../../src/ui/VisualMedia'
import AccountMenu from '../../src/workspaces/AccountMenu'
import { studentDestinations } from '../../src/workspaces/workspaceNavigation'
import { forumCategories, forumDiscussions, forumPath, forumStudent, type Author, type Category, type Discussion, type DiscussionKind, type Reply } from './forumFixture'
import './forums-preview.css'

const dateFormat = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric' })
type CategoryFilter = 'all' | Category
type FeedState = 'ready' | 'empty' | 'loading' | 'error'

function DateStamp({ date }: { date: string }) {
  return <time dateTime={date}>{dateFormat.format(new Date(date))}</time>
}

function Identity({ author, date, programme = false }: { author: Author; date: string; programme?: boolean }) {
  return <div className="forum-identity">
    <VisualAvatar name={author.name} />
    <div><strong>{author.name}</strong>{programme && <span className="forum-programme">{author.programme}</span>}</div>
    <DateStamp date={date} />
  </div>
}

function CategoryLabel({ category }: { category: Category }) {
  const item = forumCategories.find(entry => entry.id === category)!
  return <span className="forum-category" data-tone={item.tone}>{item.name}</span>
}

function ForumIllustration() {
  return <svg className="forum-art" viewBox="0 0 380 176" aria-hidden="true" focusable="false">
    <circle cx="266" cy="92" r="119" fill="currentColor" opacity=".07" />
    <circle cx="266" cy="92" r="81" fill="none" stroke="currentColor" opacity=".3" />
    <path d="M98 132h271M144 62h190M237 16v144" fill="none" stroke="currentColor" opacity=".23" />
    <path d="M155 48c30-5 56 1 82 17 27-16 53-22 83-17v70c-30-5-56 1-83 17-26-16-52-22-82-17z" fill="var(--cl-editorial-media-surface)" stroke="currentColor" strokeWidth="1.5" />
    <path d="M237 65v70m-69-71c20-2 38 1 54 9m-54 3c20-2 38 1 54 9m-54 3c20-2 38 1 54 9m31-24c16-8 34-11 54-9m-54 21c16-8 34-11 54-9m-54 21c16-8 34-11 54-9M344 28v20m-10-10h20M121 102v12m-6-6h12" fill="none" stroke="currentColor" strokeWidth="1.4" />
  </svg>
}

function DiscoveryHeader() {
  return <header className="forum-banner cl-editorial-header">
    <div className="forum-banner-copy">
      <BookOpen size={20} aria-hidden="true" />
      <h1 tabIndex={-1}>Academic Forums</h1>
      <p>Ask a coursework question, share a method or find a study group.</p>
    </div>
    <ForumIllustration />
  </header>
}

function DiscussionCard({ discussion }: { discussion: Discussion }) {
  const { id, category, kind, title, body, author, date, replies } = discussion
  return <article className="forum-card">
    <div className="forum-card-top"><CategoryLabel category={category} /><span className="forum-kind">{kind}</span></div>
    <h3><Link to={forumPath + '/discussion/' + id}>{title}<ArrowUpRight size={16} aria-hidden="true" /></Link></h3>
    <p className="forum-excerpt">{body.split('\n')[0]}</p>
    <footer className="forum-card-footer">
      <Identity author={author} date={date} />
      <span className="forum-count"><MessageCircle size={15} aria-hidden="true" />{replies.length} {replies.length === 1 ? 'reply' : 'replies'}</span>
    </footer>
  </article>
}

function Discovery({ discussions, state, retry }: { discussions: Discussion[]; state: FeedState; retry: () => void }) {
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('latest')
  const search = query.trim().toLowerCase()
  const visible = discussions.filter(item =>
    (category === 'all' || item.category === category) &&
    [item.title, item.body, item.author.name].some(text => text.toLowerCase().includes(search)),
  ).sort((left, right) => (sort === 'replies' ? right.replies.length - left.replies.length : 0) || right.date.localeCompare(left.date))

  function resetFilters() {
    setCategory('all')
    setQuery('')
  }

  return <>
    <DiscoveryHeader />
    <ForumNav />
    <div className="forum-discovery">
      <aside className="forum-categories" aria-labelledby="forum-categories-heading">
        <h2 id="forum-categories-heading">Categories</h2>
        <button aria-pressed={category === 'all'} onClick={() => setCategory('all')}><LayoutGrid size={16} aria-hidden="true" />All categories</button>
        {forumCategories.map(item => <button key={item.id} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
          <span className="forum-category-dot" data-tone={item.tone} aria-hidden="true" />{item.name}
        </button>)}
      </aside>
      <section className="forum-feed" aria-labelledby="forum-feed-heading">
        <div className="forum-section-head">
          <h2 id="forum-feed-heading">Discussions</h2>
          <Link className="forum-primary" to={forumPath + '/new'}><Plus size={16} aria-hidden="true" />Create discussion</Link>
        </div>
        <CompactToolbar className="forum-toolbar" aria-label="Filter discussions">
          <CompactSearch label="Search discussions" value={query} change={setQuery} />
          <select className="forum-mobile-categories" aria-label="Academic category" value={category}
            onChange={event => setCategory(event.target.value as CategoryFilter)}>
            <option value="all">All categories</option>
            {forumCategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <select aria-label="Sort discussions" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="latest">Latest</option><option value="replies">Most replies</option>
          </select>
        </CompactToolbar>
        {state === 'loading' ? <ResultState kind="loading">Loading discussions…</ResultState> :
          state === 'error' ? <ResultState kind="error" retry={retry}>Couldn’t load discussions. Try again.</ResultState> :
          state === 'empty' || !visible.length ? <ResultState kind="empty">{state === 'empty' ? 'No discussions yet. Use Create discussion to start one.' :
            <>No discussions match these filters. <button className="forum-inline" onClick={resetFilters}>Clear filters</button></>}</ResultState> :
            <div className="forum-list">{visible.map(discussion => <DiscussionCard key={discussion.id} discussion={discussion} />)}</div>}
      </section>
    </div>
  </>
}

function ForumNav() {
  return <TabNavigation className="forum-tabs" aria-label="Academic Forums">
    <NavLink end to={forumPath}>Browse discussions</NavLink><NavLink to={forumPath + '/activity'}>My activity</NavLink>
  </TabNavigation>
}

function BackToForum() {
  return <Link className="forum-back" to={forumPath}><ArrowLeft size={16} aria-hidden="true" />All discussions</Link>
}

function ReplyCard({ reply, highlight }: { reply: Reply; highlight?: boolean }) {
  return <article id={reply.id} tabIndex={-1} className="forum-reply" data-answer={reply.kind === 'Answer' || undefined} data-highlight={highlight || undefined}>
    <div className="forum-reply-label">{reply.kind === 'Answer' && <CornerDownRight size={16} aria-hidden="true" />}{reply.kind === 'Answer' ? 'Answer' : 'Discussion reply'}</div>
    <Identity author={reply.author} date={reply.date} programme />
    <p>{reply.body}</p>
  </article>
}

function ReplyComposer({ question, add }: { question: boolean; add: (body: string, kind: Reply['kind']) => void }) {
  const [body, setBody] = useState('')
  const [kind, setKind] = useState<Reply['kind']>(question ? 'Answer' : 'Comment')
  const [error, setError] = useState(false)
  const [posted, setPosted] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!body.trim()) { setError(true); input.current?.focus(); return }
    add(body.trim(), kind)
    setBody('')
    setError(false)
    setPosted(true)
  }

  return <form className="forum-form forum-composer" onSubmit={submit} noValidate>
    <div className="forum-section-head"><h2>Write a reply</h2>
      {question && <select value={kind} aria-label="Reply type" onChange={event => setKind(event.target.value as Reply['kind'])}>
        <option value="Answer">Answer</option><option value="Comment">Discussion reply</option>
      </select>}
    </div>
    <label className="activity-sr-only" htmlFor="forum-reply-body">Reply text</label>
    <textarea ref={input} id="forum-reply-body" rows={3} maxLength={2000} required aria-invalid={error || undefined}
      aria-describedby={error ? 'forum-reply-error' : undefined} placeholder="Share an explanation or ask a follow-up."
      value={body} onChange={event => { setBody(event.target.value); setError(false); setPosted(false) }} />
    {error && <p id="forum-reply-error" className="forum-error" role="alert">Enter a reply before posting.</p>}
    <div className="forum-form-actions"><ActionButton type="submit" variant="primary">Post reply</ActionButton>
      <span role="status">{posted ? 'Reply added to this preview.' : ''}</span></div>
  </form>
}

function DiscussionDetails({ discussions, saved, toggleSave, addReply }: {
  discussions: Discussion[]; saved: string[]; toggleSave: (id: string) => void
  addReply: (id: string, body: string, kind: Reply['kind']) => void
}) {
  const { id } = useParams()
  const { hash, state } = useLocation()
  const discussion = discussions.find(item => item.id === id)
  const newlyCreated = state === 'created'
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!hash) return
    const reply = document.getElementById(hash.slice(1))
    reply?.focus({ preventScroll: true })
    reply?.scrollIntoView({ block: 'nearest' })
  }, [hash])

  if (!discussion) return <><BackToForum /><h1 tabIndex={-1}>Discussion unavailable</h1><ResultState kind="empty">This discussion isn’t in the preview.</ResultState></>

  const isSaved = saved.includes(discussion.id)
  const answers = discussion.replies.filter(reply => reply.kind === 'Answer')
  const comments = discussion.replies.filter(reply => reply.kind === 'Comment')
  return <div className="forum-reading">
    <BackToForum />
    <article className="forum-thread">
      <div className="forum-thread-top"><div className="forum-card-top"><CategoryLabel category={discussion.category} /><span className="forum-kind">{discussion.kind}</span></div>
        <ContextMenu label="Discussion actions" actions={[{ label: isSaved ? 'Remove bookmark' : 'Bookmark discussion',
          icon: <Bookmark size={16} aria-hidden="true" />, run: () => { toggleSave(discussion.id); setNotice(isSaved ? 'Bookmark removed.' : 'Discussion bookmarked for this preview.') } }]} />
      </div>
      <h1 tabIndex={-1}>{discussion.title}</h1>
      <Identity author={discussion.author} date={discussion.date} programme />
      <p className="forum-thread-body">{discussion.body}</p>
      <span role="status" className="forum-thread-notice">{notice || (newlyCreated ? 'Discussion created in this preview.' : '')}</span>
    </article>
    <section className="forum-replies" aria-labelledby="forum-replies-heading">
      <h2 id="forum-replies-heading">Replies <span>{discussion.replies.length}</span></h2>
      {!discussion.replies.length && <ResultState kind="empty">No replies yet. Add the first reply below.</ResultState>}
      {[...answers, ...comments].map(reply => <ReplyCard key={reply.id} reply={reply} highlight={hash === '#' + reply.id} />)}
    </section>
    <ReplyComposer key={discussion.id} question={discussion.kind === 'Question'} add={(body, kind) => addReply(discussion.id, body, kind)} />
  </div>
}

function CreateDiscussion({ add, failFirst }: { add: (draft: Pick<Discussion, 'title' | 'body' | 'category' | 'kind'>) => void; failFirst: boolean }) {
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const [kind, setKind] = useState<DiscussionKind>('Question')
  const [body, setBody] = useState('')
  const [validated, setValidated] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const id = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  const categoryRef = useRef<HTMLSelectElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const fields = [
    { invalid: title.trim().length < 8, ref: titleRef },
    { invalid: !category, ref: categoryRef },
    { invalid: body.trim().length < 20, ref: bodyRef },
  ]

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setValidated(true)
    const firstInvalid = fields.find(field => field.invalid)
    if (firstInvalid) { firstInvalid.ref.current?.focus(); return }
    if (!category) return
    if (failFirst && !saveFailed) { setSaveFailed(true); return }
    add({ title: title.trim(), body: body.trim(), category, kind })
  }

  function validation(index: number, message: string) {
    return validated && fields[index].invalid ? <span className="forum-error" id={id + index} role="alert">{message}</span> : null
  }
  function describe(index: number) {
    const invalid = validated && fields[index].invalid
    return { 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? id + index : undefined }
  }

  return <div className="forum-reading">
    <BackToForum />
    <section className="forum-editor">
      <div className="forum-editor-heading"><PenLine size={20} aria-hidden="true" /><h1 tabIndex={-1}>Create discussion</h1><p>Give classmates enough context to respond.</p></div>
      <form className="forum-form" onSubmit={submit} noValidate>
        <label>Discussion title
          <input ref={titleRef} required maxLength={120} value={title} {...describe(0)}
            placeholder="What would you like to discuss?" onChange={event => setTitle(event.target.value)} />
          {validation(0, 'Enter a title with at least 8 characters.')}
        </label>
        <div className="forum-form-fields">
          <label>Category
            <select ref={categoryRef} required value={category} {...describe(1)} onChange={event => setCategory(event.target.value as Category | '')}>
              <option value="">Choose a category</option>
              {forumCategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {validation(1, 'Choose a category.')}
          </label>
          <label>Discussion type
            <select value={kind} onChange={event => setKind(event.target.value as DiscussionKind)}>
              <option>Question</option><option>Discussion</option>
            </select>
          </label>
        </div>
        <label>Content
          <textarea ref={bodyRef} rows={6} required maxLength={4000} value={body} {...describe(2)}
            placeholder="Include the question, what you’ve tried, or a starting point for discussion."
            onChange={event => setBody(event.target.value)} />
          {validation(2, 'Enter at least 20 characters of context.')}
        </label>
        {saveFailed && <p className="forum-error" role="alert">Couldn’t post this discussion. Your draft is still here. Try again.</p>}
        <div className="forum-form-actions"><ActionButton type="submit" variant="primary">Post discussion</ActionButton><Link to={forumPath}>Cancel</Link></div>
      </form>
    </section>
  </div>
}

function PersonalActivity({ discussions }: { discussions: Discussion[] }) {
  const { search } = useLocation()
  const showReplies = new URLSearchParams(search).get('tab') === 'replies'
  const own = discussions.filter(item => item.author === forumStudent)
  const replies = discussions.flatMap(thread => thread.replies.filter(reply => reply.author === forumStudent)
    .map(reply => ({ thread, reply }))).sort((a, b) => b.reply.date.localeCompare(a.reply.date))
  return <>
    <header className="forum-page-heading"><h1 tabIndex={-1}>My academic activity</h1><p>Find the discussions you started and the replies you contributed.</p></header>
    <ForumNav />
    <section className="forum-reading forum-personal" aria-label="My academic contributions">
      <nav className="forum-personal-switch" aria-label="Activity type">
        <Link aria-current={!showReplies ? 'page' : undefined} to={forumPath + '/activity'}>My discussions</Link>
        <Link aria-current={showReplies ? 'page' : undefined} to={forumPath + '/activity?tab=replies'}>My replies</Link>
      </nav>
      {showReplies ? replies.length ? <div className="forum-list">{replies.map(({ thread, reply }) =>
        <article key={reply.id} className="forum-card">
          <div className="forum-card-top"><CategoryLabel category={thread.category} /><DateStamp date={reply.date} /></div>
          <h2><Link to={forumPath + '/discussion/' + thread.id + '#' + reply.id}>{thread.title}<ArrowUpRight size={16} aria-hidden="true" /></Link></h2>
          <p className="forum-excerpt">{reply.body}</p>
        </article>)}</div> : <ResultState kind="empty">You haven’t replied to any discussions yet.</ResultState> :
        own.length ? <div className="forum-list">{own.map(discussion => <DiscussionCard key={discussion.id} discussion={discussion} />)}</div> :
          <ResultState kind="empty">You haven’t started any discussions yet.</ResultState>}
    </section>
  </>
}

function PreviewFrame({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation()
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (hash) return
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [pathname, hash])

  return <div className="workspace-shell" data-workspace="student" data-sidebar="expanded">
    <header className="workspace-header">
      <Link className="wordmark" to={forumPath}><span className="workspace-mark"><GraduationCap aria-hidden="true" /></span>CampusLink</Link>
      <AccountMenu studentWorkspace pathname={pathname} verifiedStudent profileName={forumStudent.name} onWorkspaceChange={() => {}}>{null}</AccountMenu>
    </header>
    <nav className="workspace-navigation" aria-label="Campus sections">
      {studentDestinations.map(({ to, label, mobileLabel, icon: Icon }) => to === forumPath
        ? <NavLink key={to} to={to} data-short={mobileLabel} aria-label={label}><Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span></NavLink>
        : <span key={to} className="forum-shell-preview-link" data-short={mobileLabel} aria-disabled="true" aria-label={label}><Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span></span>)}
    </nav>
    <div className="workspace-content"><main ref={main} className="forum-preview">
      <div className="forum-preview-label">Design preview · fictional data</div>
      {children}
    </main></div>
  </div>
}

export function ForumsPreview({ fixture }: { fixture: string | null }) {
  const [discussions, setDiscussions] = useState(fixture === 'empty' ? [] : forumDiscussions)
  const [state, setState] = useState<FeedState>(fixture === 'empty' || fixture === 'loading' || fixture === 'error' ? fixture : 'ready')
  const [saved, setSaved] = useState<string[]>([])
  const navigate = useNavigate()

  function addDiscussion(draft: Pick<Discussion, 'title' | 'body' | 'category' | 'kind'>) {
    const id = crypto.randomUUID()
    setDiscussions(items => [{ ...draft, id, author: forumStudent, date: new Date().toISOString(), replies: [] }, ...items])
    setState('ready')
    void navigate(forumPath + '/discussion/' + id, { state: 'created' })
  }

  function addReply(id: string, body: string, kind: Reply['kind']) {
    const reply = { id: crypto.randomUUID(), body, kind, date: new Date().toISOString(), author: forumStudent }
    setDiscussions(items => items.map(item => item.id === id ? { ...item, replies: [...item.replies, reply] } : item))
  }

  return <PreviewFrame><Routes>
    <Route path={forumPath} element={<Discovery discussions={discussions} state={state} retry={() => setState('ready')} />} />
    <Route path={forumPath + '/discussion/:id'} element={<DiscussionDetails discussions={discussions} saved={saved} addReply={addReply}
      toggleSave={id => setSaved(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])} />} />
    <Route path={forumPath + '/new'} element={<CreateDiscussion add={addDiscussion} failFirst={fixture === 'submit-error'} />} />
    <Route path={forumPath + '/activity'} element={<PersonalActivity discussions={discussions} />} />
    <Route path="*" element={<><BackToForum /><h1 tabIndex={-1}>Academic Forums preview</h1><ResultState kind="empty">Open Academic Forums to continue the preview.</ResultState></>} />
  </Routes></PreviewFrame>
}
