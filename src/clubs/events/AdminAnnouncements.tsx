import { useCallback, useEffect, useState } from 'react'
import { ManagementRecord } from '../../ui/ManagementRecord'
import { StatusBadge } from '../../ui/InteractionControls'
import { Link, useParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { CompactSearch, CompactToolbar, IconButton } from '../../ui/CompactControls'
import usePostRefresh, { notifyAnnouncementModeration } from '../usePostRefresh'
import { PrivatePostImage } from '../PostImages'
import RichPostText from '../RichPostText'
import { id } from './contracts'
import { getModerationComments, getModerationPost, getModerationPosts, getPostModerationHistory, moderatePost } from './moderationApi'
import { useAdminEventRead, useAdminEventWrite } from './useAdminEvent'
import { eventPage, eventPageSize, malaysiaDate } from './studentEventPresentation'
import { EventPages } from './StudentEventComponents'
import { AdminClubFilter } from './AdminInspectionComponents'

export default function AdminAnnouncements({ userId }: { userId: string }) {
  const { postId } = useParams()
  return postId ? <Announcement key={`${userId}:${postId}`} userId={userId} postId={postId} /> : <Queue key={userId} userId={userId} />
}
function Queue({ userId }: { userId: string }) {
  const focus = usePostRefresh()
  const [page, setPage] = useState(0), [state, setState] = useState<'all' | 'archived' | 'unarchived' | 'deleted'>('all')
  const [search, setSearch] = useState(''), [club, setClub] = useState('')
  const load = useCallback((signal: AbortSignal) => getModerationPosts({ state, search, clubId: club || null }, eventPage(page), signal), [state, search, club, page])
  const read = useAdminEventRead(userId, load, focus.revision, 275)
  return <section className="event-student-page admin-moderation-queue"><h2>Announcement Moderation</h2>
    <CompactToolbar className="management-toolbar moderation-toolbar" aria-label="Moderation filters">
      <CompactSearch label="Search announcement titles" value={search} change={value => { setSearch(value); setPage(0) }} />
      <label><span className="activity-sr-only">Post state</span><select value={state} onChange={event => { setState(event.target.value as typeof state); setPage(0) }}><option value="all">All posts</option><option value="unarchived">Unarchived</option><option value="archived">Archived</option><option value="deleted">Deleted</option></select></label>
      <AdminClubFilter compact userId={userId} value={club} change={value => { setClub(value); setPage(0) }} revision={focus.revision} />
      <IconButton label="Refresh Announcement Queue" onClick={focus.refresh}><RefreshCw size={17} aria-hidden="true" /></IconButton>
    </CompactToolbar>
    <p className="event-inspection-scope">Inspection access is separate from Club membership and publishing rights.</p>
    {!read && <p role="status">Loading administrator announcements…</p>}{read?.error && <p role="alert">{read.error}</p>}{read?.data?.length === 0 && <p>No announcements match these filters.</p>}
    <div className="management-record-list">{read?.data?.slice(0, eventPageSize).map(post => <ManagementRecord
      key={post.post_id} title={post.title} to={`/clubs/admin/announcements/${post.post_id}`}
      meta={`${post.club_name} · ${post.author_name || 'Name unavailable'} · ${post.visibility} · Updated ${malaysiaDate(post.updated_at)}`}
      status={<StatusBadge state={post.is_deleted ? 'deleted' : post.is_archived ? 'archived' : 'active'}>{post.is_deleted ? 'Deleted' : post.is_archived ? 'Archived' : 'Unarchived'}</StatusBadge>} />)}
    </div>
<EventPages page={page} more={(read?.data?.length ?? 0) > eventPageSize} busy={!read} change={setPage} />
  </section>
}
function Announcement({ userId, postId }: { userId: string; postId: string }) {
  const focus = usePostRefresh()
  const [commentPage, setCommentPage] = useState(0), [historyPage, setHistoryPage] = useState(0)
  const [target, setTarget] = useState<{ archive: boolean; version: number } | null>(null), [reason, setReason] = useState('')
  const refresh = () => { notifyAnnouncementModeration(); focus.refresh() }
  const write = useAdminEventWrite(refresh)
  const load = useCallback(async (signal: AbortSignal) => {
    const post = await getModerationPost(postId, signal)
    if (post.post_id !== id('post')(postId)) throw { code: 'EVENT_CONTRACT' }
    const [comments, history] = await Promise.all([getModerationComments(postId, eventPage(commentPage), signal), getPostModerationHistory(postId, eventPage(historyPage), signal)])
    return { post, comments, history }
  }, [postId, commentPage, historyPage])
  const read = useAdminEventRead(userId, load, focus.revision)
  const data = !write.revoked ? read?.data : undefined
  // Discard retained moderation input after any confirmed access failure.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (read?.error || write.revoked) { setTarget(null); setReason('') } }, [read?.error, write.revoked])
  return <section className="event-student-page"><h2>Administrator Announcement Inspection</h2><Link to="/clubs/admin/announcements">Back to Announcement Moderation</Link><button className="clubs-secondary" disabled={write.busy} onClick={refresh}>Reload Announcement Inspection</button>
    {write.notice && <p role="status">{write.notice}</p>}{write.error && <p role="alert">{write.error} No automatic retry was made.</p>}{!read && <p role="status">Loading protected announcement…</p>}{read?.error && <p role="alert">{read.error}</p>}
    {data && <>
      {write.blocked && <p>Check the reloaded post, version and history before another attempt. <button disabled={write.busy} onClick={() => { setTarget(null); setReason(''); write.acknowledge() }}>I have checked the authoritative post</button></p>}
      <article className="clubs-card"><h3>{data.post.title}</h3><p>{data.post.club_name} · Club {data.post.club_status} · Author {data.post.author_name || 'Name unavailable'}</p><p>Original audience: {data.post.visibility} · {data.post.is_deleted ? 'Deleted' : data.post.is_archived ? 'Archived' : 'Unarchived'} · Version {data.post.version}</p><p>Created {malaysiaDate(data.post.created_at)} · Updated {malaysiaDate(data.post.updated_at)}</p><RichPostText text={data.post.body} /><div className="post-images">{data.post.images.map((image, index) => <PrivatePostImage key={`${userId}:${data.post.post_id}:${data.post.version}:${image.image_id}`} path={image.path} alt={`Administrator-inspected attachment ${index + 1}`} />)}</div><p>{data.post.like_count} likes · {data.post.comment_count} non-deleted comments</p>
        {data.post.is_deleted ? <p>Deleted announcements cannot be restored. Image files may already have been cleaned up.</p> : <button className="clubs-secondary" disabled={write.busy || write.blocked} onClick={() => { setTarget({ archive: !data.post.is_archived, version: data.post.version }); setReason(''); write.setNotice('') }}>{data.post.is_archived ? 'Unarchive Announcement' : 'Archive Announcement'}</button>}
        <p>Archiving hides the announcement from ordinary readers, authors and Leaders. Unarchiving preserves its original audience and does not reveal posts in inactive Clubs.</p>
      </article>
      {target && !data.post.is_deleted && <form className="auth-form" onSubmit={e => {
        e.preventDefault(); if (!reason.trim() || reason.trim().length > 2000) return
        const snapshot = target
        if (!window.confirm(snapshot.archive ? 'Archive this announcement? It will be hidden from ordinary students, authors and Club Leaders.' : 'Unarchive this announcement with its original audience? Inactive-Club restrictions remain in force.')) return
        void write.run(async signal => {
          const latest = await getModerationPost(postId, signal)
          if (signal.aborted || latest.post_id !== data.post.post_id || latest.version !== snapshot.version || latest.is_archived === snapshot.archive) throw { code: 'PT409' }
          if (latest.is_deleted) throw { code: 'PT422' }
          return moderatePost(postId, snapshot.version, snapshot.archive, reason.trim())
        }, result => { setTarget(null); setReason(''); write.setNotice(result.is_archived ? 'Supabase confirmed announcement archival.' : 'Supabase confirmed unarchiving. Original audience restrictions are preserved.'); refresh() })
      }}><h3>{target.archive ? 'Archive' : 'Unarchive'} announcement</h3><label>Moderation reason<textarea required maxLength={2000} disabled={write.busy || write.blocked} value={reason} onChange={e => setReason(e.target.value)} /></label>{target.version !== data.post.version && <p role="alert">The post version changed. Reload before reviewing again.</p>}<div className="clubs-actions"><button className="auth-button" disabled={write.busy || write.blocked || !reason.trim() || target.version !== data.post.version}>Confirm Moderation</button><button type="button" className="clubs-secondary" disabled={write.busy} onClick={() => { setTarget(null); setReason('') }}>Cancel</button></div></form>}
      <section><h3>Administrator Comment Inspection</h3>{!data.comments.length && <p>No comments on this page.</p>}{data.comments.slice(0, eventPageSize).map(comment => <article key={comment.comment_id} className="clubs-card"><p>{comment.author_name || 'Name unavailable'} · {malaysiaDate(comment.created_at)}{comment.is_deleted ? ' · Deleted comment' : ''}</p><RichPostText text={comment.body} />{comment.deleted_at && <p>Deleted {malaysiaDate(comment.deleted_at)}</p>}</article>)}<EventPages page={commentPage} more={data.comments.length > eventPageSize} busy={write.busy} change={setCommentPage} /></section>
      <section><h3>Immutable Moderation History</h3>{!data.history.length && <p>No moderation actions on this page.</p>}{data.history.slice(0, eventPageSize).map((entry, index) => <article key={`${entry.recorded_at}:${index}`} className="clubs-card"><p>{entry.action} · {entry.administrator_name} · {malaysiaDate(entry.recorded_at)}</p><p>{entry.reason}</p><p>Version {entry.previous_version} → {entry.new_version}</p></article>)}<EventPages page={historyPage} more={data.history.length > eventPageSize} busy={write.busy} change={setHistoryPage} /></section>
    </>}
  </section>
}
