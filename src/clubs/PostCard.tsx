import AnnouncementInteractions from './AnnouncementInteractions'
import { useRef, useState } from 'react'
import PostOptions from './PostOptions'
import { deletePostWithImages } from './postImagesApi'
import { notifyAnnouncementModeration } from './usePostRefresh'
import { Building2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { audience, postError, type Actions, type Post } from './postsApi'
import RichPostText from './RichPostText'
import PostImages from './PostImages'
import { ClubPostPeerAvatar } from '../photos/PeerAvatar'

export function StudentPostIdentity({ post, showClub }: { post: Post; showClub: boolean }) {
  const published = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(post.created_at))
  return <div className="student-post-identity">
    <ClubPostPeerAvatar postId={post.post_id} name={post.author_name} />
    <div>
      {showClub && <Link className="post-club-link" to={`/clubs/${post.club_id}`}>{post.club_name || 'Club announcement'}</Link>}
      <strong>{post.author_name || 'Name unavailable'}</strong>
      <div className="student-post-meta">
        <time dateTime={post.created_at}>{published}</time>
        <span className="student-post-audience" data-audience={post.visibility}>{audience[post.visibility] ?? 'Audience unavailable'}</span>
        {post.is_edited && <span>Edited</span>}
      </div>
    </div>
  </div>
}

export default function PostCard({ post, showClub = false, interactive = false, actions, changed, student = false, management = false }: {
  post: Post; showClub?: boolean; interactive?: boolean; actions?: Actions; changed?: (message: string) => void; student?: boolean; management?: boolean
}) {
  const navigate = useNavigate(), lock = useRef(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const published = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(post.created_at))
  const path = '/clubs/' + post.club_id + (management ? '/manage/posts/' : '/posts/') + post.post_id
  // Never turn a URL cut by the preview boundary into a different link target.
  const preview = post.body.length > 600 ? `${post.body.slice(0, 600).replace(/https?:\/\/\S*$/i, '').trimEnd()}…` : post.body
  return <article className={`activity-post-card clubs-card${student ? ' student-club-post' : management ? ' management-post-row' : ''}`}>
    <header className="post-detail-header">{student ? <StudentPostIdentity post={post} showClub={showClub} /> :
      <div className="post-identity"><Building2 className="post-club-icon" size={26} aria-hidden="true" /><div>{showClub && <Link className="post-club-link" to={`/clubs/${post.club_id}`}>{post.club_name || 'Club announcement'}</Link>}<small>{post.author_name || 'Name unavailable'} · <time dateTime={post.created_at}>{published}</time> · {audience[post.visibility]}{post.is_edited ? ' · Edited' : ''}</small></div></div>}
      {interactive && <PostOptions canEdit={actions?.can_edit === true} canDelete={actions?.can_delete === true} busy={busy} edit={() => navigate(path, { state: { editPost: true } })} remove={() => {
        if (lock.current || !window.confirm('Delete this post? It will be hidden from students.')) return
        lock.current = true; setBusy(true); setError('')
        void deletePostWithImages(post.club_id, post.post_id).then(() => changed?.('Post deleted.'), failure => {
          const message = postError(failure); setError(message); changed?.(message)
          if (failure && typeof failure === 'object' && failure.code === '42501') notifyAnnouncementModeration()
        }).finally(() => { lock.current = false; setBusy(false) })
      }} />}
    </header>
    {error && <p role="alert">{error}</p>}
    <h3><Link to={path}>{post.title}</Link></h3>
    {post.body.trim() !== post.title.trim() && <RichPostText text={preview} />}{!management && <PostImages postId={post.post_id} />}
    {interactive && !management ? <AnnouncementInteractions postId={post.post_id} feed commentPath={path} /> : <small>{post.like_count} likes · {post.comment_count} comments</small>}
  </article>
}
