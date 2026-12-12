import { useEffect, useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { IconButton } from '../ui/CompactControls'
import { ActionButton } from '../ui/InteractionControls'
import { messageRoute, openMessage, type Scope, type Thread } from './messagingApi'

export default function MessageAction({ kind, subject, contact, scope = 'student', iconOnly, label }: {
  kind: Thread['kind']; subject: string; contact?: string; scope?: Scope; label: string; iconOnly?: boolean
}) {
  const navigate = useNavigate()
  const mounted = useRef(false)
  useEffect(() => { mounted.current=true; return () => { mounted.current=false } },[])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function open() {
    if (busy) return
    setBusy(true); setError(false)
    try {
      const id = await openMessage(kind, subject, contact)
      if (mounted.current) void navigate(messageRoute(scope, subject) + '?thread=' + encodeURIComponent(id))
    } catch { if (mounted.current) setError(true) }
    finally { if (mounted.current) setBusy(false) }
  }
  const icon = <MessageSquare size={17} aria-hidden="true" />
  return <>{iconOnly ? <IconButton label={label} disabled={busy} onClick={() => void open()}>{icon}</IconButton>
    : <ActionButton disabled={busy} onClick={() => void open()}>{icon}{label}</ActionButton>}
    {error && <small role="alert">Messaging is unavailable. Try again.</small>}</>
}
