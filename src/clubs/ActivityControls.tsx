import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { IconButton } from '../ui/CompactControls'
export { IconButton, CompactSearch, CompactPages, CompactToolbar } from '../ui/CompactControls'
import './activity.css'

export function CommentComposer({ label = 'Write a comment', busy, disabled, send }: { label?: string; busy: boolean; disabled?: boolean; send: (body: string) => Promise<boolean> }) {
  const [body, setBody] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (input.current) { input.current.style.height = 'auto'; input.current.style.height = `${Math.min(input.current.scrollHeight || 36, 128)}px` } }, [body])
  return <form className="activity-composer" onSubmit={event => { event.preventDefault(); if (!body.trim() || body.length > 2000 || busy || disabled) return; void send(body).then(saved => { if (saved) setBody('') }) }}><label className="activity-composer-label"><span className="activity-sr-only">{label}</span><textarea ref={input} required maxLength={2000} rows={1} value={body} placeholder={`${label}…`} disabled={busy || disabled} onChange={event => setBody(event.target.value)} /></label><IconButton type="submit" label={label === 'Write a reply' ? 'Send Reply' : 'Post Comment'} disabled={busy || disabled || !body.trim()}><Send size={18} aria-hidden="true" /></IconButton></form>
}
