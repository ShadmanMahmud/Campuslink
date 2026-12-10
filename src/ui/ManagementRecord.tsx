import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import './management-record.css'

export function ManagementRecord({ title, to, linkLabel, linkState, identity, meta, status, actions, children, heading: Heading = 'h3' }: {
  title: string
  to?: string
  linkLabel?: string
  linkState?: unknown
  identity?: ReactNode
  meta?: ReactNode
  status?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  heading?: 'h2' | 'h3' | 'h4'
}) {
  const summary = <>{identity}<div className="management-record-text">
    <Heading>{title}</Heading>{meta && <span className="management-record-meta">{meta}</span>}
  </div>{status && <span className="management-record-status">{status}</span>}{to && <ChevronRight className="management-record-arrow" size={16} aria-hidden="true" />}</>
  return <article className="management-record">
    <div className="management-record-row">
      {to ? <Link className="management-record-summary" to={to} state={linkState} aria-label={linkLabel}>{summary}</Link> :
        <div className="management-record-summary">{summary}</div>}
      {actions}
    </div>
    {children && <div className="management-record-detail">{children}</div>}
  </article>
}
