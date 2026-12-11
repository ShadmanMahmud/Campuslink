import { MessageSquare } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function HeaderMessages({ to, unread = false }: { to: string; unread?: boolean }) {
  const label = unread ? 'Messages, unread messages' : 'Messages'
  return <Link className="workspace-icon workspace-messages" aria-label={label} title={label} to={to}>
    <MessageSquare aria-hidden="true" />
    {unread && <span className="workspace-message-unread" aria-hidden="true" />}
  </Link>
}
