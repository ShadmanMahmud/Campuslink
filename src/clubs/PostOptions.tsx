import { useRef } from 'react'
import { Ellipsis } from 'lucide-react'
export default function PostOptions({ canEdit, canDelete, busy, edit, remove }: { canEdit: boolean; canDelete: boolean; busy: boolean; edit: () => void; remove: () => void }) {
  const menu = useRef<HTMLDetailsElement>(null)
  if (!canEdit && !canDelete) return null
  const close = () => { if (menu.current) menu.current.open = false }
  return <details ref={menu} className="post-options" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close() }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close(); menu.current?.querySelector('summary')?.focus() } }}><summary className="activity-icon-button" aria-label="More options" title="More options"><Ellipsis size={18} aria-hidden="true" /></summary><div className="post-options-panel" role="group" aria-label="Post actions">{canEdit && <button type="button" disabled={busy} onClick={() => { close(); edit() }}>Edit Post</button>}{canDelete && <button type="button" disabled={busy} onClick={() => { close(); remove() }}>Delete Post</button>}</div></details>
}
