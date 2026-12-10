import { RefreshCw, SquarePen, Settings } from 'lucide-react'
import { CompactPages, CompactSearch, IconButton, CompactToolbar } from './ActivityControls'
import AnnouncementInteractions from './AnnouncementInteractions'
import PostOptions from './PostOptions'
import PostEditor from './PostEditor'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import useClubRefresh from './usePostRefresh'
import { authorizationLost } from './events/eventErrors'
import { getOfficerPermissions } from './officersApi'
import { authoredPostLabels, loadPosts, pageSize, postError, rpc, type Actions, type AuthoredPost, type Post, type PostAuthor } from './postsApi'
import { ResultState } from '../ui/InteractionControls'
import './posts.css'
import './clubs.css'
import PostCard, { StudentPostIdentity } from './PostCard'
import AuthoredPostActions from './AuthoredPostActions'
import RichPostText from './RichPostText'
import PostImages, { PostImageCleanupButton } from './PostImages'
import { deletePostWithImages } from './postImagesApi'
const date = (value: string) => new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(value))
function Pages({ page, more, change }: { page: number; more: boolean; change: (page: number) => void }) {
  return <div className="clubs-actions"><button className="clubs-secondary" disabled={!page} onClick={() => change(page - 1)}>Previous</button><span>Page {page + 1}</span><button className="clubs-secondary" disabled={!more} onClick={() => change(page + 1)}>Next</button></div>
}
export function PostsFeed({ events = false, embedded = false, editorial = false, management = false }: { events?: boolean; embedded?: boolean; editorial?: boolean; management?: boolean }) {
  const { clubId } = useParams()
  const [page, setPage] = useState(0)
  const [params] = useSearchParams()
  const [editing, setEditing] = useState(() => management && params.get('action') === 'create')
  const [ownPosts, setOwnPosts] = useState(false)
  const [published, setPublished] = useState('')
  const [search, setSearch] = useState('')
  const [oldest, setOldest] = useState(false)
  const [author, setAuthor] = useState('')
  const refresh = useClubRefresh()
  const loadAccess = useCallback(async (signal: AbortSignal) => {
    if (events || !clubId) return { publish: false, tools: false, authors: [] as PostAuthor[] }
    const [permissions, tools, authors] = await Promise.all([
      getOfficerPermissions(clubId, signal),
      rpc<boolean>('get_my_club_post_tools', { p_club_id: clubId }, signal),
      rpc<PostAuthor[]>('get_club_post_authors', { p_club_id: clubId }, signal),
    ])
    return { publish: permissions.can_post === true, tools, authors }
  }, [events, clubId])
  const access = useAsyncLoad(loadAccess, 'Post filters and author tools could not be loaded. The discovery database update may be required.', refresh.revision, 0, undefined, true)
  const accessData = access?.error ? undefined : access?.data
  const load = useCallback(async (signal: AbortSignal) => {
    const posts = await loadPosts(events ? undefined : clubId, page, signal, { search, oldest, author })
    let actions: Actions[] = []
    try { if (posts.length) actions = await rpc<Actions[]>('get_club_post_actions', { p_post_ids: posts.map(post => post.post_id) }, signal) }
    catch (failure) { if (authorizationLost(failure)) throw failure }
    // Stamp the response scope: moderation invalidation discards retained cards.
    return { posts, actions, privacyRevision: refresh.privacyRevision }
  }, [events, clubId, page, search, oldest, author, refresh.privacyRevision])
  const result = useAsyncLoad(load, 'Could not load posts. Refresh to try again; the discovery database update may be required.', refresh.revision, 275, undefined, true, false)
  if (editing && accessData?.publish && clubId) return <section className="post-editor-panel" aria-label="Create announcement"><PostEditor clubId={clubId} cancel={() => setEditing(false)} done={warning => { setEditing(false); setPublished(warning || 'Post published.'); setPage(0); refresh.refresh() }} /></section>
  const studentClub = !events && Boolean(clubId)
  const studentVisuals = !management && (studentClub || editorial)
  return <section className={events && !embedded ? 'container clubs posts-feed activity-browse' : `posts-feed activity-browse${studentVisuals ? ' student-club-posts' : ''}${editorial ? ' student-activity-announcements' : ''}`}>
    {!events && !embedded && !management && <Link to={`/clubs/${clubId}`}>Back to club</Link>}
    <CompactToolbar className="post-feed-heading" aria-label="Announcement controls"><h2 className={events && embedded ? 'activity-sr-only' : undefined}>{management ? 'Published Posts' : events ? 'Club Announcements' : 'Announcements'}</h2><IconButton label="Refresh posts" disabled={!result} onClick={refresh.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton></CompactToolbar>

    {!events && <CompactToolbar className="post-filters" aria-label="Announcement filters">
      <CompactSearch label="Search posts by title" value={search} change={value => { setSearch(value); setPage(0) }} />
      <label>Author<select value={author} onChange={event => { setAuthor(event.target.value); setPage(0) }}>
        <option value="">All authors</option>
        {author && !accessData?.authors.some(person => person.author_id === author) && <option value={author}>Selected author unavailable</option>}
        {accessData?.authors.map(person => <option key={person.author_id} value={person.author_id}>{person.full_name || 'Name unavailable'} · {person.position_label}</option>)}
      </select></label>
      <label>Sort<select value={oldest ? 'oldest' : 'newest'} onChange={event => { setOldest(event.target.value === 'oldest'); setPage(0) }}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
      {(search || oldest || author) && <button className="clubs-secondary" onClick={() => { setSearch(''); setOldest(false); setAuthor(''); setPage(0) }}>Clear filters</button>}
    </CompactToolbar>}

    {published && <p role="status">{published}</p>}
    {access?.error && <p role="alert">{access.error}</p>}
    {((!events && clubId && accessData?.tools) || (accessData?.publish && !editing)) && <CompactToolbar aria-label="Announcement actions">
      {!events && clubId && accessData?.tools && <IconButton label={ownPosts ? 'Hide your posts' : 'Manage your posts'} aria-expanded={ownPosts} onClick={() => setOwnPosts(!ownPosts)}><Settings size={18} aria-hidden="true" /></IconButton>}
      {accessData?.publish && !editing && <IconButton label="Create Post" onClick={() => { setPublished(''); setEditing(true) }}><SquarePen size={18} aria-hidden="true" /></IconButton>}
    </CompactToolbar>}
    {!events && clubId && accessData?.tools && ownPosts && <AuthoredPosts clubId={clubId} refreshFeed={refresh.refresh} report={setPublished} management={management} />}
    {!events && clubId && <PostImageCleanupButton clubId={clubId} revision={refresh.revision} report={setPublished} />}
    {!result && (studentVisuals ? <ResultState kind="loading">Loading posts…</ResultState> : <p role="status">Loading posts…</p>)}
    {result?.error && (studentVisuals ? <ResultState kind="error" retry={refresh.refresh}>{result.error}</ResultState> : <p role="alert">{result.error}</p>)}
    {result?.data && <>{!result.data.posts.length && (studentVisuals ? <ResultState kind="empty">{search || author ? 'No accessible posts match these filters.' : 'No posts available on this page.'}</ResultState> : <p>{search || author ? 'No accessible posts match these filters.' : 'No posts available on this page.'}</p>)}
      {result.data.posts.slice(0, pageSize).map(post => <PostCard key={post.post_id} post={post} showClub={events} student={studentVisuals} management={management} interactive actions={result.data!.actions.find(action => action.post_id === post.post_id)} changed={message => { setPublished(message); refresh.refresh() }} />)}
      <CompactPages page={page} more={result.data.posts.length > pageSize} change={setPage} />
    </>}
  </section>
}
function AuthoredPosts({ clubId, refreshFeed, report, management }: { clubId: string; refreshFeed: () => void; report: (message: string) => void; management: boolean }) {
  const focus = useClubRefresh()
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async (signal: AbortSignal) => {
    const posts = await rpc<AuthoredPost[]>(
      'get_my_club_authored_posts', { p_club_id: clubId, p_limit: pageSize + 1, p_offset: page * pageSize }, signal,
    )
    let actions: Actions[] = []
    let actionError = ''
    try {
      if (posts.length) actions = await rpc<Actions[]>('get_club_post_actions', { p_post_ids: posts.map(post => post.post_id) }, signal)
    } catch (failure) { if (authorizationLost(failure)) throw failure; actionError = postError(failure) }
    return { posts, actions, actionError }
  }, [clubId, page])
  const result = useAsyncLoad(load, 'Could not load your posts. The post action read migration may be required.', focus.revision)
  return <section className="clubs-management"><h3>Your posts</h3><p>You can delete your own posts even after losing membership or officer access. Opening a post still requires its audience access.</p>
    {error && <p role="alert">{error}</p>}{!result && <p role="status">Loading your posts…</p>}{result?.error && <p role="alert">{result.error}</p>}
    {result?.data && <>{result.data.actionError && <p role="alert">{result.data.actionError}</p>}{!result.data.posts.length && <p>No posts on this page.</p>}{result.data.posts.slice(0, pageSize).map(post => <div className="post-comment clubs-card-heading" key={post.post_id}>
      <div><strong>{authoredPostLabels(post).title}</strong><small> · {authoredPostLabels(post).visibility} · {date(post.created_at)}</small></div>
      <AuthoredPostActions management={management} clubId={clubId} postId={post.post_id} canEdit={result.data!.actions.some(action => action.post_id === post.post_id && action.can_edit === true)} busy={busy} remove={async () => {
        if (busy || !window.confirm('Delete your post? It will be hidden from students.')) return
        setBusy(true); setError(''); report('')
        try { await deletePostWithImages(clubId, post.post_id) } catch (failure) { setError(postError(failure)); report(postError(failure)) }
        finally { setBusy(false); focus.refresh(); refreshFeed() }
      }} />
    </div>)}<Pages page={page} more={result.data.posts.length > pageSize} change={setPage} /></>}
  </section>
}
export function PostDetails({ management = false }: { management?: boolean }) {
  const { clubId = '', postId = '' } = useParams()
  const feed = '/clubs/' + clubId + (management ? '/manage/posts' : '/posts')
  const location = useLocation(), commentsAnchor = useRef<HTMLDivElement>(null)
  const focus = useClubRefresh()
  const [editing, setEditing] = useState(location.state?.editPost === true)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const load = useCallback(async (signal: AbortSignal) => {
    const posts = await rpc<Post[]>('get_club_post', { p_post_id: postId }, signal)
    const post = posts.find(item => item.club_id === clubId && item.post_id === postId)
    if (!post) return null
    let actions: Actions | undefined, actionError = ''
    try { actions = (await rpc<Actions[]>('get_club_post_actions', { p_post_ids: [postId] }, signal)).find(row => row.post_id === postId) }
    catch (failure) { if (authorizationLost(failure)) throw failure; actionError = postError(failure) }
    return { post, actions, actionError, privacyRevision: focus.privacyRevision }
  }, [clubId, postId, focus.privacyRevision])
  const result = useAsyncLoad(load, 'Could not load this post. Your access may have changed.', focus.revision, 0, undefined, true, false)
  const postAvailable = !!result?.data
  useEffect(() => { if (location.hash === '#comments' && postAvailable) { commentsAnchor.current?.focus(); commentsAnchor.current?.scrollIntoView?.({ block: 'start' }) } }, [location.hash, postAvailable])
  async function act(operation: () => Promise<unknown>, success: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await operation(); setNotice(success) } catch (failure) { setError(postError(failure)) }
    finally { setBusy(false); focus.refresh() }
  }
  if (!result) return <ResultState kind="loading">Loading post…</ResultState>
  if (result.error) return <ResultState kind="error" retry={focus.refresh}>{result.error}</ResultState>
  if (!result.data) return <>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}<p>This post was deleted, is unavailable, or you no longer have access. <Link to={feed}>Back to posts</Link></p></>
  const { post, actions, actionError } = result.data
  return <article className="clubs-card post-detail student-club-post">
    <div className="post-detail-navigation"><Link to={feed}>Back to announcements</Link><IconButton label="Reload post" disabled={busy} onClick={() => { focus.refresh() }}><RefreshCw size={18} aria-hidden="true" /></IconButton></div>
    <header className="post-detail-header"><StudentPostIdentity post={post} showClub />
      <PostOptions canEdit={actions?.can_edit === true && !editing} canDelete={actions?.can_delete === true} busy={busy} edit={() => setEditing(true)} remove={() => { if (window.confirm('Delete this post? It will be hidden from students.')) void act(() => deletePostWithImages(clubId, postId), 'Post deleted.') }} />
    </header>
    <h2>{post.title}</h2>
    {error && <p role="alert" className="auth-error">{error}</p>}{notice && <p role="status">{notice}</p>}{actionError && <p role="alert">{actionError}</p>}
    {editing && actions?.can_edit ? <PostEditor key={post.post_id} clubId={clubId} post={post} cancel={() => setEditing(false)} done={warning => { setEditing(false); setNotice(warning || 'Post saved.'); focus.refresh() }} /> : <><RichPostText text={post.body} /><PostImages postId={post.post_id} /></>}
    <div ref={commentsAnchor} tabIndex={-1} className="post-comments-anchor"><AnnouncementInteractions key={post.post_id} postId={post.post_id} initialOpen /></div>
  </article>
}
