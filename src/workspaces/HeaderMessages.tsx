import { useCallback } from 'react'
import { MessageSquare } from 'lucide-react'
import { Link } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { inbox, useMessageRevision, type Scope } from '../messaging/messagingApi'

export default function HeaderMessages({ to, scope, clubId }: { to: string; scope: Scope; clubId?: string }) {
  const revision = useMessageRevision()
  const load = useCallback((signal: AbortSignal) => inbox(scope,clubId,'','unread',0,signal),[scope,clubId])
  const data = useAsyncLoad(load,'Unread information unavailable.',revision,0,undefined,true,false)
  const unread = data?.data?.unread === true
  const label = unread ? 'Messages, unread messages' : 'Messages'
  return <Link className="workspace-icon workspace-messages" aria-label={label} title={label} to={to}>
    <MessageSquare aria-hidden="true" />
    {unread && <span className="workspace-message-unread" aria-hidden="true" />}
  </Link>
}
