import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { audience, postError, rpc, type Post } from './postsApi'
import { LocalImagePreview, PrivatePostImage } from './PostImages'
import { getPostImages, savePostWithImages, validatePostImages, type PostImage } from './postImagesApi'
export default function PostEditor({ clubId, post: initialPost, done, cancel }: { clubId: string; post?: Post; done: (warning?: string) => void; cancel: () => void }) {
  // A background read must not replace an unfinished draft or its expected version.
  const [post] = useState(initialPost)
  const [commenting, setCommenting] = useState(true)
  const [commentFeature, setCommentFeature] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        if (await rpc<boolean>('get_club_announcement_features', {}, controller.signal) !== true) return
        const value = post ? await rpc<{ comments_enabled: boolean }>('get_club_post_interactions', { p_post_id: post.post_id }, controller.signal) : { comments_enabled: true }
        if (!controller.signal.aborted && typeof value.comments_enabled === 'boolean') { setCommenting(value.comments_enabled); setCommentFeature(true) }
      } catch { /* Existing deployments keep their existing comment policy. */ }
    })()
    return () => controller.abort()
  }, [post])
  const form = useRef<HTMLFormElement>(null)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { form.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus() }, [])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    const guardLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return
      const next = new URL(link.href, window.location.href)
      if (next.pathname === window.location.pathname && next.search === window.location.search) return
      if (busy || !window.confirm('Discard your unsaved post changes?')) { event.preventDefault(); event.stopPropagation() }
    }
    window.addEventListener('beforeunload', warn)
    const switchClub = (event: Event) => { if (busy || !window.confirm('Discard your unsaved post changes?')) event.preventDefault() }
    document.addEventListener('click', guardLink, true)
    document.addEventListener('campuslink:before-management-navigation', switchClub)
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', guardLink, true); document.removeEventListener('campuslink:before-management-navigation', switchClub) }
  }, [dirty, busy])
  const [error, setError] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [retained, setRetained] = useState<PostImage[]>([])
  const [ready, setReady] = useState(!post)
  const [validating, setValidating] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const selection = useRef(0)
  const selecting = useRef(false)
  const imageInputId = useId()
  useEffect(() => () => { selection.current++ }, [])
  useEffect(() => {
    if (!post) return
    const controller = new AbortController()
    getPostImages(post.post_id, controller.signal).then(images => { if (!controller.signal.aborted) { setRetained(images); setReady(true) } }, () => { if (!controller.signal.aborted) setError('Could not load existing attachments. Close and reopen the editor before saving.') })
    return () => controller.abort()
  }, [post])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !ready || selecting.current) return
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const warning = await savePostWithImages({
        ...(post ? { p_post_id: post.post_id, p_expected_version: post.version } : { p_club_id: clubId }),
        p_title: String(data.get('title')).trim(), p_body: String(data.get('body')), p_visibility: data.get('visibility'), ...(commentFeature ? { p_comments_enabled: commenting } : {}),
      }, clubId, post?.post_id, files, retained)
      done(warning)
    } catch (failure) { setError(postError(failure)) } finally { setBusy(false) }
  }
  return <form ref={form} className="auth-form post-editor" onChangeCapture={() => setDirty(true)} onSubmit={submit}>
    <h3>{post ? 'Edit Post' : 'Create Post'}</h3>
    <label>Title<input name="title" required maxLength={160} defaultValue={post?.title} disabled={busy} /></label>
    <label>Body<textarea name="body" required maxLength={10000} rows={5} defaultValue={post?.body} disabled={busy} /></label>
    <div className="post-editor-settings"><label>Audience<select name="visibility" defaultValue={post?.visibility ?? 'public'} disabled={busy}>{Object.entries(audience).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label className="post-editor-comment-setting"><input type="checkbox" checked={commenting} disabled={busy || !commentFeature} onChange={e => setCommenting(e.target.checked)} />Allow comments</label></div>
    {!commentFeature && <p>Comment settings require the announcement interactions database update. The existing backend comment policy remains in effect.</p>}
    <details className="post-editor-help"><summary>Audience guidance</summary><p>Public: verified students. Club-only: members and leadership. Officer-only: eligible officers and the leader.</p></details>
    {post && <p>Existing comments prevent changing to a broader audience. Reload before retrying a conflicting edit.</p>}
    <div>
      <label htmlFor={imageInputId}>Pictures (optional, up to 5)</label>
      <input ref={input} id={imageInputId} hidden type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || !ready || validating} onChange={async event => {
        const selected = Array.from(event.currentTarget.files ?? [])
        // React state owns the full selection; resetting permits reselecting a removed file.
        event.currentTarget.value = ''
        if (!selected.length || selecting.current) return
        const request = ++selection.current
        selecting.current = true; setValidating(true); setError('')
        try {
          await validatePostImages(selected, retained.length + files.length)
          if (selection.current === request) setFiles(current => [...current, ...selected])
        } catch (failure) {
          if (selection.current === request) setError(failure instanceof Error ? failure.message : 'Choose valid images.')
        } finally {
          if (selection.current === request) { selecting.current = false; setValidating(false) }
        }
      }} />
      <button type="button" className="clubs-secondary" disabled={busy || !ready || validating} onClick={() => input.current?.click()}>Choose images</button>
      <p role="status">{validating ? 'Checking selected images…' : `${retained.length + files.length} of 5 images selected`}</p>
    </div>
    {!ready && <p role="status">Loading attachments…</p>}
    <div className="post-images">{retained.map(image => <div key={image.image_id}><PrivatePostImage path={image.path} alt="Existing post attachment" /><button className="clubs-secondary" type="button" disabled={busy || validating} onClick={() => { setDirty(true); setRetained(current => current.filter(item => item.image_id !== image.image_id)) }}>Remove image</button></div>)}
      {files.map((file, index) => <div key={index}><LocalImagePreview file={file} /><small>{file.name}</small><button className="clubs-secondary" type="button" aria-label={`Remove ${file.name}`} disabled={busy || validating} onClick={() => { setDirty(true); setFiles(current => current.filter((_, item) => item !== index)) }}>Remove image</button></div>)}
    </div>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <div className="clubs-actions"><button className="auth-button" disabled={busy || !ready || validating}>{busy ? 'Saving…' : post ? 'Save' : 'Publish'}</button><button className="clubs-secondary" type="button" disabled={busy} onClick={() => { if (!dirty || window.confirm('Discard your unsaved post changes?')) cancel() }}>Cancel</button></div>
  </form>
}
