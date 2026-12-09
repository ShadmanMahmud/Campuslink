import { Link, useParams } from 'react-router-dom'

export default function EventShell({ title, description, administrator = false }: { title: string; description: string; administrator?: boolean }) {
  const { clubId } = useParams()
  const clubPath = clubId ? `/clubs/${encodeURIComponent(clubId)}` : null
  return <section className="section-card clubs-card" aria-label={title}>
    <h2>{title}</h2>
    <p>{description}</p>
    <p role="status">Coming soon. This page does not load records or submit actions yet.</p>
    <nav className="clubs-actions" aria-label={`${title} navigation`}>
      {administrator ? <Link to="/clubs/admin">Back to Admin Dashboard</Link> : <>
        {clubPath && <Link to={clubPath}>Back to club</Link>}
        {clubPath && <Link to={`${clubPath}/events`}>Club Events</Link>}
      </>}
    </nav>
  </section>
}
