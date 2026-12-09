import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadStudentProfileName } from './studentProfile'
import { getMyEvents, getMyEventInvitations } from '../clubs/events/eventParticipationApi'
import { getEventNotifications } from '../clubs/events/eventLifecycleApi'
import { eventLink } from '../clubs/events/studentEventPresentation'
import { getInvitations } from '../clubs/invitationsApi'
import { getMyTerms } from '../clubs/membershipApi'
import { loadPosts } from '../clubs/postsApi'
import useEventRead from '../clubs/events/useEventRead'
import { ResultState } from '../ui/InteractionControls'
import './student.css'

const zone = 'Asia/Kuala_Lumpur'
const schedule = new Intl.DateTimeFormat('en-MY', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
const page = { limit: 12 }

async function campusPosts(signal: AbortSignal) {
  const [publicPosts, memberships] = await Promise.allSettled([loadPosts(undefined, 0, signal), getMyTerms(0, false, signal)])
  signal.throwIfAborted()
  if (publicPosts.status === 'rejected') throw publicPosts.reason
  const clubs = memberships.status === 'fulfilled'
    ? [...new Set(memberships.value.terms.filter(term => term.clubs?.status === 'active' && Date.parse(term.started_at) <= memberships.value.asOf).map(term => term.club_id))].slice(0, 2)
    : []
  const clubPosts = await Promise.allSettled(clubs.map(id => loadPosts(id, 0, signal)))
  const joined = clubPosts.flatMap(result => result.status === 'fulfilled' ? result.value : [])
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  return [...new Map([...publicPosts.value, ...joined].map(post => [post.post_id, post])).values()]
    .sort((a, b) => Number(clubs.includes(b.club_id)) - Number(clubs.includes(a.club_id)) || Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 3)
}

export default function StudentHome({ userId }: { userId: string }) {
  const [revision, refresh] = useState(0)
  const loadName = useCallback((signal: AbortSignal) => loadStudentProfileName(userId, signal), [userId])
  const loadClubInvites = useCallback((signal: AbortSignal) => getInvitations(userId, 0, signal), [userId])
  const name = useEventRead(userId, loadName, revision)
  const registrations = useEventRead(userId, readRegistrations, revision)
  const eventInvites = useEventRead(userId, readInvites, revision)
  const clubInvites = useEventRead(userId, loadClubInvites, revision)
  const updates = useEventRead(userId, readUpdates, revision)
  const posts = useEventRead(userId, campusPosts, revision)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const timer = window.setInterval(tick, 30_000)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [])
  const reads = [registrations, eventInvites, clubInvites, updates, posts]
  const loading = reads.some(result => !result)
  const failed = reads.some(result => result?.error)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now))
  const events = registrations?.data?.flatMap(({ registration_status, event }) =>
    registration_status === 'confirmed' && event.status === 'active' && !event.historical_details_unavailable &&
      !event.essential_only && event.club_status === 'active' && Date.parse(event.starts_at) > now.getTime() ? [event] : [],
  ).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, 3) ?? []
  const pending = eventInvites?.data?.filter(invite => invite.can_respond && Date.parse(invite.expires_at) > now.getTime()).slice(0, 3) ?? []
  const clubPending = clubInvites?.data
  const hasClubInvitation = clubPending?.invitations.some(invite => invite.status === 'pending' && invite.clubs?.status === 'active' && Date.parse(invite.expires_at) > clubPending.asOf)
  return <main className="container student-page">
    <header><small>{now.toLocaleDateString('en-MY', { timeZone: zone, dateStyle: 'full' })}</small>
      <h1>Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}{name?.data && ', ' + name.data}</h1>
    </header>
    {loading && <ResultState kind="loading">Loading your campus activity…</ResultState>}
    {failed && <ResultState kind="error" retry={() => refresh(value => value + 1)}>Some campus activity could not be loaded.</ResultState>}
    {!!(pending.length || hasClubInvitation) && <section><h2>Needs your attention</h2>
      {pending.map(invite => <Link key={invite.invitation_id} to="/clubs/invitations#event-invitations">Respond to invitation · {invite.event.title}</Link>)}
      {hasClubInvitation && <Link to="/clubs/invitations#club-invitations">Review your Club invitations</Link>}
    </section>}
    {events.length > 0 && <section><h2>Upcoming Events</h2>
      {events.map(event => <Link key={event.event_id} to={eventLink(event)}>{event.title}
        <small>Confirmed · Scheduled {schedule.format(new Date(event.starts_at))} · {event.location}</small>
      </Link>)}
    </section>}
    {!!(updates?.data?.length || posts?.data?.length) && <section><h2>Campus updates</h2>
      {updates?.data?.slice(0, 3).map(update => <Link key={update.notification_id} to={update.event.current_status_unavailable ? '/clubs/event-updates' : eventLink(update.event)}>
        {update.event.title}<small>{update.notice}</small>
      </Link>)}
      {posts?.data?.map(post => <Link key={post.post_id} to={'/clubs/' + post.club_id + '/posts/' + post.post_id}>
        {post.title}<small>{post.club_name} · Announcement</small>
      </Link>)}
    </section>}
    {!loading && !failed && !pending.length && !hasClubInvitation && !events.length && !posts?.data?.length && !updates?.data?.length &&
      <section><h2>Find your first campus activity</h2><Link to="/clubs/events">Explore Club Events</Link></section>}
  </main>
}

const readRegistrations = (signal: AbortSignal) => getMyEvents(page, signal)
const readInvites = (signal: AbortSignal) => getMyEventInvitations(page, signal)
const readUpdates = (signal: AbortSignal) => getEventNotifications(page, signal)
