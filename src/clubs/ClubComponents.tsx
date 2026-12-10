import type { ReactNode } from 'react'
import { clubsPageSize, type ClubApplication } from './clubsApi'
import { StudentClubStatus } from './StudentClubVisuals'

const dateFormat = new Intl.DateTimeFormat('en-MY', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kuala_Lumpur',
})

export function ClubDateTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>
}

export function ApplicationCard({ application, children, student = false }: {
  application: ClubApplication
  children?: ReactNode
  student?: boolean
}) {
  return (
    <article className={`section-card clubs-card${student ? ' student-club-application-card' : ''}`}>
      <div className="clubs-card-heading">
        <h3>{application.name}</h3>
        {student ? <StudentClubStatus status={application.status} /> :
          <span className="clubs-status" data-status={application.status}>{application.status}</span>}
      </div>
      <p className="clubs-description">{application.description}</p>
      <p>Submitted <ClubDateTime value={application.submitted_at} /></p>
      {application.reviewed_at && (
        <p>Reviewed <ClubDateTime value={application.reviewed_at} /></p>
      )}
      {application.withdrawn_at && (
        <p>Withdrawn <ClubDateTime value={application.withdrawn_at} /></p>
      )}
      {application.rejection_reason && <p><strong>Rejection reason</strong> {application.rejection_reason}</p>}
      {children}
    </article>
  )
}

export function ClubPageControls({ page, count, disabled, onPage }: {
  page: number
  count: number
  disabled?: boolean
  onPage: (page: number) => void
}) {
  if (page === 0 && count <= clubsPageSize) return null
  return (
    <nav className="clubs-actions" aria-label="Page navigation">
      <button className="clubs-secondary" type="button" disabled={disabled || page === 0} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page + 1}</span>
      <button className="clubs-secondary" type="button" disabled={disabled || count <= clubsPageSize} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  )
}

export function ClubLoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="clubs-actions">
      <p className="auth-error" role="alert">{message}</p>
      <button className="clubs-secondary" type="button" onClick={retry}>Try again</button>
    </div>
  )
}
