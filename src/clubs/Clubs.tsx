import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { isAdministratorPath, workspacePathname } from '../workspaces/workspacePreference'
import { useWorkspaceAccess } from '../workspaces/workspaceAccess'
import AdminOverview from './AdminOverview'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubLoadError } from './ClubComponents'
import { ClubApplications, ClubDetails, ExploreClubs, MyClubs } from './ClubStudentPages'
import ClubsAdmin from './ClubsAdmin'
import ClubMembers from './ClubMembers'
import { PostsFeed, PostDetails } from './ClubPosts'
import ClubOfficerPage from './ClubOfficers'
import ClubManagementPage from './ClubManagementPages'
import { MyInvitations, PendingInvitations } from './ClubInvitations'
import { getClubsAdminStatus } from './clubsApi'
import ClubActivityNavigation from './ClubActivityNavigation'
import { individualClubId } from './clubRoute'
import useClubRefresh from './useClubRefresh'
import { temporaryAdminFailure } from './events/eventErrors'
import { adminEventRoutes, eventRoutes } from './events/eventRoutes'
import './clubs.css'
import './club-management.css'
import './events/events.css'

const EventLifecyclePage = lazy(() => import('./events/EventLifecyclePage'))
const AdminEventInspection = lazy(() => import('./events/AdminEventInspection'))
const AdminAnnouncements = lazy(() => import('./events/AdminAnnouncements'))
const EventManagementPage = lazy(() => import('./events/EventManagementPage'))
const EventArrangements = lazy(() => import('./events/EventArrangements'))
const LeaderEventDashboard = lazy(() => import('./events/LeaderEventDashboard'))
const EventProposals = lazy(() => import('./events/EventProposals'))
const EventShell = lazy(() => import('./events/EventShell'))
const AdminEventReviews = lazy(() => import('./events/AdminEventReviews'))
const VenueAlternativePage = lazy(() => import('./events/VenueAlternativePage'))
const AdminEventVenues = lazy(() => import('./events/AdminEventVenues'))
const EventDiscoveryPage = lazy(() => import('./events/EventDiscoveryPage'))
const EventDetailsPage = lazy(() => import('./events/EventDetailsPage'))
const MyEventsPage = lazy(() => import('./events/StudentEventLists').then(module => ({ default: module.MyEventsPage })))
const EventUpdatesPage = lazy(() => import('./events/StudentEventLists').then(module => ({ default: module.EventUpdatesPage })))

function ClubsContent({ userId }: { userId: string }) {
  const { pathname, hash } = useLocation()
  const studentNavigation = useRef<HTMLElement>(null)
  useEffect(() => { studentNavigation.current?.querySelector<HTMLElement>('[aria-current=page]')?.scrollIntoView?.({ block:'nearest', inline:'nearest' }) }, [pathname])
  const individual = individualClubId(pathname)
  const route = workspacePathname(pathname)
  const coverPage = route === '/clubs' || (individual && [`/clubs/${individual}`, `/clubs/${individual}/about`].includes(route))
  const adminWorkspace = isAdministratorPath(pathname)
  const workspaceAccess = useWorkspaceAccess()
  const [revision, setRevision] = useState(0)
  const focus = useClubRefresh()
  // ClubsContent is keyed by account + route. Keep the last verified result
  // only during same-scope background checks; never retain it after an error.
  // Otherwise confirmation-dialog focus can cancel a save before its RPC.
  const access = useAsyncLoad(getClubsAdminStatus, 'Could not verify administrator access.', revision + focus.revision, 0, undefined, true, temporaryAdminFailure)
  const recheckAccess = () => { setRevision((value) => value + 1); workspaceAccess?.recheck() }
  const isAdmin = access?.data === true
  const denyWorkspace = workspaceAccess?.deny
  useEffect(() => {
    if (adminWorkspace && access && access.data !== true && (access.error || access.data === false)) denyWorkspace?.()
  }, [adminWorkspace, access, denyWorkspace])
  function administratorView(children: ReactNode) {
    if (!access) return <p role="status">Checking administrator access…</p>
    if (access.error && access.data !== true) return <ClubLoadError message={access.error} retry={recheckAccess} />
    if (!isAdmin) return <p role="alert">This page is available only to CampusLink administrators.</p>
    return <Suspense fallback={<p role="status">Loading administrator page…</p>}>{children}</Suspense>
  }

  return (
    <main className={adminWorkspace ? 'container clubs' : 'container clubs clubs-student-shell'}>
      {route !== '/clubs/admin/clubs' && <h1 className={coverPage ? 'activity-sr-only' : undefined}>{adminWorkspace ? 'University Administration' : 'Clubs & Societies'}</h1>}
      {!individual && !adminWorkspace && <nav ref={studentNavigation} className="clubs-nav clubs-primary-nav student-club-nav" aria-label="Clubs and Societies">
        <NavLink end to="/clubs">Explore Clubs</NavLink>
        <NavLink to="/clubs/mine">My Clubs</NavLink>
        <NavLink to="/clubs/events">Club Events</NavLink>
        <NavLink to="/clubs/my-events">My Events</NavLink>
        <NavLink to="/clubs/event-updates">Event Updates</NavLink>
        <NavLink to="/clubs/invitations">My Invitations</NavLink>
        <NavLink to="/clubs/applications">My Applications</NavLink>
      </nav>}
      {!adminWorkspace && <ClubActivityNavigation />}
      <Routes>
        <Route index element={<ExploreClubs />} />
        <Route path="mine" element={<MyClubs userId={userId} />} />
        <Route path="invitations" element={<MyInvitations userId={userId} />} />
        <Route path="applications" element={<ClubApplications userId={userId} />} />
        <Route path="admin" element={administratorView(hash === '#manage-clubs' ? <Navigate replace to="/clubs/admin/clubs?tab=manage-clubs#manage-clubs" /> : <AdminOverview />)} />
        <Route path="admin/clubs" element={administratorView(<ClubsAdmin recheckAccess={recheckAccess} />)} />
        {adminEventRoutes.map(route => <Route key={route.path} path={`admin/${route.path}`} element={administratorView(route.path === 'events' || route.path === 'events/plans/:planId' ? <AdminEventInspection userId={userId} /> : route.path === 'announcements' || route.path === 'announcements/:postId' ? <AdminAnnouncements userId={userId} /> : route.path === 'events/:eventId/lifecycle' ? <EventLifecyclePage userId={userId} administrator /> : route.path === 'events/reviews/:revisionId/alternative' ? <VenueAlternativePage userId={userId} /> : route.path === 'events/reviews' || route.path === 'events/requests/:requestId' ? <AdminEventReviews userId={userId} /> : route.path.startsWith('event-venues') ? <AdminEventVenues userId={userId} /> : <p>Administrator page unavailable.</p>)} />)}
        <Route path="admin/*" element={administratorView(<p>This administrator page is unavailable.</p>)} />
        {[
          { path: ':clubId/my-events', element: <LeaderEventDashboard userId={userId} /> },
          { path: ':clubId/events/:eventId/lifecycle', element: <EventLifecyclePage userId={userId} /> },
          { path: ':clubId/events/:eventId/manage', element: <EventManagementPage userId={userId} /> },
          { path: ':clubId/event-plans/new', element: <EventArrangements userId={userId} /> },
          { path: ':clubId/event-plans/:planId/arrangements/history', element: <EventArrangements userId={userId} /> },
          { path: ':clubId/event-plans/:planId/arrangements', element: <EventArrangements userId={userId} /> },
          { path: ':clubId/event-proposals', element: <EventProposals userId={userId} /> },
          { path: ':clubId/event-proposals/new', element: <EventProposals userId={userId} /> },
          { path: ':clubId/event-proposals/:planId', element: <EventProposals userId={userId} /> },
          { path: 'events', element: <EventDiscoveryPage userId={userId} /> },
          { path: 'my-events', element: <MyEventsPage userId={userId} /> },
          { path: 'event-updates', element: <EventUpdatesPage userId={userId} /> },
          { path: ':clubId/events', element: <EventDiscoveryPage userId={userId} /> },
          { path: ':clubId/events/:eventId', element: <EventDetailsPage userId={userId} /> },
        ].map(route => <Route key={route.path} path={route.path} element={<Suspense fallback={<p role="status">Loading Events…</p>}>{route.element}</Suspense>} />)}
        {eventRoutes.filter(route => ![':clubId/events/:eventId/lifecycle', ':clubId/events/:eventId/manage', ':clubId/event-plans/new', ':clubId/event-plans/:planId/arrangements', ':clubId/event-plans/:planId/arrangements/history', ':clubId/event-proposals', ':clubId/event-proposals/new', ':clubId/event-proposals/:planId', 'events', 'my-events', 'event-updates', ':clubId/events', ':clubId/events/:eventId'].includes(route.path)).map(route => <Route key={route.path} path={route.path} element={
          <Suspense fallback={<p role="status">Loading Event page…</p>}><EventShell {...route} /></Suspense>
        } />)}
        <Route path=":clubId" element={<ClubDetails userId={userId} />} />
        <Route path=":clubId/about" element={<ClubDetails userId={userId} about />} />
        <Route path=":clubId/members" element={<ClubMembers userId={userId} />} />
        <Route path=":clubId/posts" element={<PostsFeed />} />
        <Route path=":clubId/posts/:postId" element={<PostDetails />} />
        <Route path=":clubId/officers" element={<ClubOfficerPage userId={userId} />} />
        <Route path=":clubId/settings" element={<ClubManagementPage userId={userId} kind="settings" />} />
        <Route path=":clubId/invitations" element={<ClubManagementPage userId={userId} kind="invitations" />} />
        <Route path=":clubId/invitations/pending" element={<PendingInvitations />} />
        <Route path="*" element={<p>This Clubs &amp; Societies page is unavailable.</p>} />
      </Routes>
    </main>
  )
}

export default function Clubs({ userId }: { userId: string }) {
  const { pathname } = useLocation()
  return <ClubsContent key={`${userId}:${pathname}`} userId={userId} />
}
