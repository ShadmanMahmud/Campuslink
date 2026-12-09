import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ThumbsUp, ThumbsDown, MessageCircle, RefreshCw, Trash2, UserRound, ArrowUpRight } from 'lucide-react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { rpc, postError, type Actions, type Comment, type Post } from './postsApi'
import usePostRefresh, { notifyAnnouncementModeration } from './usePostRefresh'
import { boolean, integer, nullable, object, oneOf } from './events/contracts'
import { CommentComposer, CompactPages, IconButton } from './ActivityControls'

const interactionSchema = object({ comments_enabled: boolean, can_engage: boolean, like_count: integer, dislike_count: integer, comment_count: integer, reaction: nullable(oneOf('like', 'dislike')) })
const missingRpc = (e: unknown) => !!e && typeof e === 'object' && 'code' in e && ['42883', 'PGRST202'].includes(String(e.code))
const denied = (e: unknown) => !!e && typeof e === 'object' && 'code' in e && String(e.code) === '42501'
const date = (value: string) => new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(value))
type ThreadComment = Comment & { can_delete: boolean }

export default function AnnouncementInteractions({ postId, feed = false, commentPath, initialOpen = false }: { postId: string; feed?: boolean; commentPath?: string; initialOpen?: boolean }) {
  const focus = usePostRefresh()
  const [open, setOpen] = useState(initialOpen)
  const composer = useRef<HTMLDivElement>(null)
  useEffect(() => { if (feed && open) composer.current?.querySelector('textarea')?.focus() }, [feed, open])
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [blocked, setBlocked] = useState(false)
  const lock = useRef(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [postId])
  const accessNotified = useRef(false)
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      try { const data = interactionSchema(await rpc('get_club_post_interactions', { p_post_id: postId }, signal)); accessNotified.current = false; return { enhanced: true as const, ...data } }
      catch (e) { if (!missingRpc(e)) throw e }
      const posts = await rpc<Post[]>('get_club_post', { p_post_id: postId }, signal)
      const p = posts.find(p => p.post_id === postId)
      if (!p) throw { code: '42501' }
      const flags = await rpc<Actions[]>('get_club_post_actions', { p_post_ids: [postId] }, signal)
      return { enhanced: false as const, comments_enabled: true, can_engage: flags.some(f => f.post_id === postId && f.can_engage), like_count: p.like_count, dislike_count: null, comment_count: p.comment_count, reaction: p.liked_by_me ? 'like' as const : null }
    } catch (e) { if (!signal.aborted && denied(e) && !accessNotified.current) { accessNotified.current = true; notifyAnnouncementModeration() } throw e }
  }, [postId])
  const read = useAsyncLoad(load, 'Interactions are unavailable. Reload to check your access.', focus.revision, 0, undefined, true, false)
  async function mutate(work: (signal: AbortSignal) => Promise<unknown>) {
    if (lock.current || blocked) return false
    lock.current = true; setBusy(true); setError('')
    const request = new AbortController(); active.current = request
    try { await work(request.signal); return !request.signal.aborted }
    catch (e) { if (!request.signal.aborted) { if (denied(e)) notifyAnnouncementModeration(); setError(`${postError(e)} Check the refreshed reaction or comments before trying again.`); setBlocked(true) } return false }
    finally { lock.current = false; if (!request.signal.aborted) { setBusy(false); focus.refresh() } }
  }
  async function react(reaction: 'like' | 'dislike') {
    await mutate(async signal => {
      const current = await load(signal)
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      if (!current.can_engage) throw { code: '42501' }
      const next = current.reaction === reaction ? null : reaction
      if (current.enhanced) await rpc('set_club_post_reaction', { p_post_id: postId, p_reaction: next }, signal)
      else if (reaction === 'like') await rpc(next ? 'like_club_post' : 'unlike_club_post', { p_post_id: postId }, signal)
      else throw { code: 'PGRST202' }
    })
  }
  const data = read?.data
  return <section className="announcement-interactions" aria-label="Announcement interactions">
    {!read && <p role="status">Loading interactions…</p>}
    {(read?.error || error) && <p role="alert">{error || read?.error}</p>}
    {data && <>
      <div className="activity-reactions" aria-live="polite">
        <IconButton label="Like" aria-pressed={data.reaction === 'like'} disabled={busy || blocked || !data.can_engage} onClick={() => void react('like')}><ThumbsUp size={18} aria-hidden="true" /><span className="activity-count">{data.like_count}</span></IconButton>
        {data.enhanced && <IconButton label="Dislike" aria-pressed={data.reaction === 'dislike'} disabled={busy || blocked || !data.can_engage} onClick={() => void react('dislike')}><ThumbsDown size={18} aria-hidden="true" /><span className="activity-count">{data.dislike_count}</span></IconButton>}
        <IconButton label="Comment" aria-expanded={open} onClick={() => { setOpen(v => !v) }}><MessageCircle size={18} aria-hidden="true" /><span className="activity-count">{data.comment_count}</span></IconButton>
        {feed && open && commentPath && <Link className="activity-icon-button post-thread-link" to={`${commentPath}#comments`} aria-label="View comments" title="Open full discussion"><ArrowUpRight size={16} aria-hidden="true" /></Link>}
        <IconButton className="post-interaction-reload" label="Reload interactions" disabled={busy} onClick={() => { void load(new AbortController().signal).then(() => { setBlocked(false); setError('') }, e => setError(postError(e))).finally(focus.refresh) }}><RefreshCw size={16} aria-hidden="true" /></IconButton>
      </div>
      {!data.enhanced && <small>Dislikes and replies are unavailable until the announcement interactions update is installed.</small>}
      {!data.comments_enabled && <p className="post-read-only">Comments are turned off for this announcement.</p>}
      {feed ? data.can_engage && data.comments_enabled ? <div ref={composer} hidden={!open}><CommentComposer busy={busy} disabled={blocked} send={body => mutate(async signal => {
        const current = await load(signal)
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        if (!current.can_engage || !current.comments_enabled) throw { code: '42501' }
        await rpc('comment_on_club_post', { p_post_id: postId, p_body: body }, signal)
      })} /></div> : data.comments_enabled && <small>Commenting is unavailable for your current access.</small> : open && <Discussion postId={postId} enhanced={data.enhanced} canComment={data.can_engage && data.comments_enabled} revision={focus.revision} changed={focus.refresh} />}
    </>}
  </section>
}

function Discussion({ postId, enhanced, canComment, changed, revision, parent = null }: { postId: string; enhanced: boolean; canComment: boolean; changed: () => void; revision: number; parent?: string | null }) {
  const [page, setPage] = useState(0), [localRevision, setLocalRevision] = useState(0)
  const [reply, setReply] = useState<string | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [blocked, setBlocked] = useState(false)
  const lock = useRef(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [postId, parent])
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      if (enhanced) return await rpc<ThreadComment[]>('get_club_post_thread', { p_post_id: postId, p_parent_comment_id: parent, p_limit: 11, p_offset: page * 10 }, signal)
      const comments = await rpc<Comment[]>('get_club_post_comments', { p_post_id: postId, p_limit: 11, p_offset: page * 10 }, signal)
      const flags = comments.length ? await rpc<{ comment_id: string; can_delete: boolean }[]>('get_club_comment_actions', { p_comment_ids: comments.map(c => c.comment_id) }, signal) : []
      return comments.map(c => ({ ...c, can_delete: flags.some(f => f.comment_id === c.comment_id && f.can_delete) }))
    } catch (e) { if (!signal.aborted && denied(e)) notifyAnnouncementModeration(); throw e }
  }, [postId, parent, page, enhanced])
  const read = useAsyncLoad(load, 'Comments unavailable. Your access may have changed.', revision + localRevision, 0, undefined, true, false)
  async function mutate(work: (signal: AbortSignal) => Promise<unknown>) {
    if (lock.current || blocked) return false
    lock.current = true; setBusy(true); setError('')
    const request = new AbortController(); active.current = request
    try { await work(request.signal); if (request.signal.aborted) return false; changed(); setPage(0); return true }
    catch (e) { if (!request.signal.aborted) { setError(`${postError(e)} Reload and check before sending again.`); setBlocked(true); if (denied(e)) notifyAnnouncementModeration() } return false }
    finally { lock.current = false; if (!request.signal.aborted) { setBusy(false); setLocalRevision(v => v + 1) } }
  }
  return <section id={parent ? undefined : 'comments'} className={parent ? 'announcement-replies' : 'announcement-discussion'} aria-label={parent ? 'Comment replies' : 'Announcement comments'}>
    {(error || read?.error) && <p role="alert">{error || read?.error}</p>}{!read && <p role="status">Loading comments…</p>}
    {blocked && <IconButton label="Reload comments" disabled={busy} onClick={() => { void load(new AbortController().signal).then(() => { setBlocked(false); setError('') }, e => setError(postError(e))).finally(() => setLocalRevision(v => v + 1)) }}><RefreshCw size={18} aria-hidden="true" /></IconButton>}
    {read?.data && <>
      {canComment && <CommentComposer label={parent ? 'Write a reply' : 'Write a comment'} busy={busy} disabled={blocked} send={body => mutate(async signal => {
        // Recheck the settings at submission; UI capability flags are hints only.
        if (enhanced) { const settings = interactionSchema(await rpc('get_club_post_interactions', { p_post_id: postId }, signal)); if (!settings.can_engage || !settings.comments_enabled) throw { code: '42501' } }
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        await (parent ? rpc('reply_to_club_post_comment', { p_post_id: postId, p_parent_comment_id: parent, p_body: body }, signal) : rpc('comment_on_club_post', { p_post_id: postId, p_body: body }, signal))
      })} />}
      {!read.data.length && <p className="post-read-only">{parent ? 'No replies yet.' : 'No comments yet.'}</p>}
      {read.data.slice(0, 10).map(c => <article className="post-comment" key={c.comment_id}><UserRound className="post-person-icon" size={24} aria-hidden="true" /><div className="post-comment-content"><header><div><strong>{c.author_name || 'Name unavailable'}</strong><time dateTime={c.created_at}>{date(c.created_at)}</time></div>{c.can_delete && <IconButton label="Delete comment" disabled={busy || blocked} onClick={() => { if (window.confirm('Delete this comment?')) void mutate(() => rpc('delete_club_post_comment', { p_comment_id: c.comment_id })) }}><Trash2 size={16} aria-hidden="true" /></IconButton>}</header><p className="post-body">{c.body}</p>
        {enhanced && !parent && <><IconButton label="Replies" aria-expanded={reply === c.comment_id} onClick={() => setReply(reply === c.comment_id ? null : c.comment_id)}><MessageCircle size={16} aria-hidden="true" /></IconButton>{reply === c.comment_id && <Discussion postId={postId} parent={c.comment_id} enhanced canComment={canComment} revision={revision} changed={changed} />}</>}
      </div></article>)}
      <CompactPages page={page} more={read.data.length > 10} busy={busy} change={setPage} label="Comment pages" previous="Previous comments" next="Next comments" />
    </>}
  </section>
}
