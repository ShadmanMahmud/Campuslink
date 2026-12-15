import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { TabNavigation } from '../ui/InteractionControls'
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
import ClubManagementWorkspace, { type ManagementPreviews } from './ClubManagementWorkspace'
import { MyInvitations, PendingInvitations } from './ClubInvitations'
import { getClubsAdminStatus } from './clubsApi'
import ClubActivityNavigation from './ClubActivityNavigation'
import ClubsDrawer from './ClubsDrawer'
import { clubManagementRoute, hasCompactClubContext, individualClubId } from './clubRoute'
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
const AdminInspection = lazy(() => import('../admin/AdminInspection'))
const ReportsModeration = lazy(() => import('../admin/ReportsModeration'))
const UniversityAnnouncements = lazy(() => import('../announcements/UniversityAnnouncements'))
const Messaging = lazy(() => import('../messaging/Messaging'))
const AcademicForums = lazy(() => import('../forums/AcademicForums'))
const EventDiscoveryPage = lazy(() => import('./events/EventDiscoveryPage'))
const EventDetailsPage = lazy(() => import('./events/EventDetailsPage'))
const MyEventsPage = lazy(() => import('./events/StudentEventLists').then(module => ({ default: module.MyEventsPage })))
const EventUpdatesPage = lazy(() => import('./events/StudentEventLists').then(module => ({ default: module.EventUpdatesPage })))

function ClubsContent({ userId, managementPreviews }: { userId: string; managementPreviews?: ManagementPreviews }) {
  const { pathname, hash } = useLocation()
  const individual = individualClubId(pathname)
  const route = workspacePathname(pathname)
  const management = clubManagementRoute(route)
  const compactContext = individual && hasCompactClubContext(route.slice(`/clubs/${individual}`.length).replace(/^\//, ''))
  const coverPage = route === '/clubs' || compactContext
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

  const content = <Routes key={userId + ':' + pathname}>
        <Route index element={<ExploreClubs userId={userId} />} />
        <Route path="mine" element={<MyClubs userId={userId} />} />
        <Route path="invitations" element={<MyInvitations userId={userId} />} />
        <Route path="applications" element={<ClubApplications userId={userId} />} />
        <Route path="admin" element={administratorView(hash === '#manage-clubs' ? <Navigate replace to="/clubs/admin/clubs?tab=manage-clubs#manage-clubs" /> : <AdminOverview />)} />
        <Route path="admin/clubs" element={administratorView(<ClubsAdmin userId={userId} recheckAccess={recheckAccess} />)} />
        <Route path="admin/students/*" element={administratorView(<AdminInspection kind="students" />)} />
        <Route path="admin/marketplace/*" element={administratorView(<AdminInspection kind="marketplace" />)} />
        <Route path="admin/audit/*" element={administratorView(<AdminInspection kind="audit" />)} />
        <Route path="admin/reports/*" element={administratorView(<ReportsModeration />)} />
        <Route path="admin/university-announcements/*" element={administratorView(<UniversityAnnouncements admin />)} />
        <Route path="admin/messages" element={administratorView(<Messaging scope="administrator" userId={userId} />)} />
        <Route path="admin/academic-forums/*" element={administratorView(<AcademicForums userId={userId} admin />)} />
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
        <Route path=":clubId/manage" element={null} />
        <Route path=":clubId/manage/messages" element={null} />
        <Route path=":clubId/manage/events" element={null} />
        <Route path=":clubId/manage/members" element={<ClubMembers userId={userId} management />} />
        <Route path=":clubId/manage/members/:memberId" element={<ClubMembers userId={userId} management />} />
        <Route path=":clubId/manage/posts" element={<PostsFeed management />} />
        <Route path=":clubId/manage/posts/:postId" element={<PostDetails management />} />
        <Route path=":clubId" element={<ClubDetails userId={userId} />} />
        <Route path=":clubId/about" element={<ClubDetails userId={userId} about />} />
        <Route path=":clubId/members" element={<ClubMembers userId={userId} />} />
        <Route path=":clubId/members/:memberId" element={<ClubMembers userId={userId} />} />
        <Route path=":clubId/posts" element={<PostsFeed />} />
        <Route path=":clubId/posts/:postId" element={<PostDetails />} />
        <Route path=":clubId/officers" element={<ClubOfficerPage userId={userId} />} />
        <Route path=":clubId/settings" element={<ClubManagementPage userId={userId} kind="settings" preview={managementPreviews?.settings} />} />
        <Route path=":clubId/invitations" element={<ClubManagementPage userId={userId} kind="invitations" />} />
        <Route path=":clubId/invitations/pending" element={<PendingInvitations />} />
        <Route path="*" element={<p>This Clubs &amp; Societies page is unavailable.</p>} />
      </Routes>

  if (management) return <ClubManagementWorkspace userId={userId} {...management} previews={managementPreviews} legacyNavigation={<ClubActivityNavigation />}>
    <div className="clubs management-route">{content}</div>
  </ClubManagementWorkspace>

  if (adminWorkspace) return <main className="clubs admin-workspace-content">
    {route !== '/clubs/admin/clubs' && route !== '/clubs/admin/messages' && !['students','marketplace','audit','university-announcements'].some(section=>route.startsWith('/clubs/admin/'+section)) && !route.startsWith('/clubs/admin/academic-forums') && <h1 className={route === '/clubs/admin' ? undefined : 'activity-sr-only'}>{route === '/clubs/admin' ? 'University Administration' : route.startsWith('/clubs/admin/events') ? 'Events' : route.startsWith('/clubs/admin/event-venues') ? 'Venues' : route.startsWith('/clubs/admin/announcements') ? 'Moderation' : 'University Administration'}</h1>}
    {isAdmin && route.startsWith('/clubs/admin/events') && <TabNavigation className="admin-section-tabs" aria-label="Event administration sections">
      <Link to="/clubs/admin/events/reviews" aria-current={/\/events\/(reviews|requests)(\/|$)/.test(route) ? 'page' : undefined}>Event Review Queue</Link>
      <Link to="/clubs/admin/events" aria-current={!/\/events\/(reviews|requests)(\/|$)/.test(route) ? 'page' : undefined}>Event Inspection</Link>
    </TabNavigation>}
    {content}
  </main>

  return (
    <main className={adminWorkspace ? 'container clubs' : `container clubs clubs-student-shell${compactContext ? ' clubs-compact-context' : ''}`}>
      {route !== '/clubs/admin/clubs' && <h1 className={coverPage ? 'activity-sr-only' : undefined}>{adminWorkspace ? 'University Administration' : 'Clubs & Societies'}</h1>}
      {!individual && !adminWorkspace && <ClubsDrawer />}
      {!adminWorkspace && <ClubActivityNavigation />}
      {content}
    </main>
  )
}

export default function Clubs({ userId, managementPreviews }: { userId: string; managementPreviews?: ManagementPreviews }) {
  const { pathname } = useLocation()
  return <ClubsContent key={userId + ':' + (clubManagementRoute(pathname) ? 'club-management' : pathname)} userId={userId} managementPreviews={managementPreviews} />
}
