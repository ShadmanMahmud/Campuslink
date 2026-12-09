# University venue calendar redesign — local implementation

## Routes and page responsibilities

- /clubs/admin/event-venues: Create Venue and View All Venues only.
- /new: essential venue fields plus the existing mandatory administrator reason.
- /all: server-searched, paginated directory.
- /:venueId: venue overview, actual buffers, policy and legacy conflicts.
- /:venueId/edit: existing version-protected venue editing.
- /:venueId/scheduling: existing buffer settings and mandatory reason.
- /:venueId/bookings: day/week/month calendar, date/period navigation and paginated records.
- /:venueId/bookings/history: closed booking history.
- /:venueId/bookings/:bookingId: authorized booking detail.
- /clubs/admin/events/reviews/:revisionId/alternative: initial-submission alternative scheduling.

All venue routes above use the /clubs/admin/event-venues prefix. Existing administrative guards remain authoritative only as UI checks; every privileged RPC independently verifies administrator status.

## Database installation — manual review required

The following NEW migrations are local and unapplied:
1. 20261129000200_university_venue_calendar_reads.sql
2. 20261129000300_university_venue_operating_hours.sql

Review the complete SQL files and install in this order in a controlled environment. Applied migrations 003/004/005 have not been edited. No hosted SQL, deployment or commit was performed.

New administrator reads: get_university_venue_policy, get_admin_university_venues, get_admin_university_venue, get_admin_venue_calendar, get_admin_venue_booking, get_admin_venue_options, get_admin_venue_hours_conflicts. The second migration preserves the existing get_club_event_venue_availability signature and adds authoritative occupancy checks plus a reservation trigger.

Until reads exist, calendar/search/booking details clearly report unavailable. Existing authorized venue listing remains paginated without simulated search; dedicated venue lookup can scan authorized pages solely to resolve its exact ID. Suggestions cannot be selected until authoritative policy enforcement reports installed. Buffer configuration still uses deployed Migration 004 RPCs.

## Calendar and alternative suggestions

Confirmed bookings, registered-venue pending requests, preparation and cleanup are distinct. Pending requests do not reserve space. Retained cleanup holds remain visible after completion. Month view has a contained horizontal scroll on phones; timetable has its own scroll and keyboard focus. Fifty-record calendar pages warn that omitted records make empty space unsuitable for availability inference. Empty space never promises external university availability.

Unresolved typed venue names are not matched to registered venues by guessing. Suggestions use exact revision/version and account-scoped navigation state, then recheck the selected venue through the read RPC on return. They neither approve nor reserve. The Leader receives suggestions through the existing changes-requested review fields. Published-revision review RPCs do not support these alternative fields; this flow deliberately covers initial submissions only. Manual optional suggestions remain available for compatibility; final approval always independently verifies authoritative buffers, external availability and booking conflicts.

## Operating hours

Full occupancy, including prep/cleanup, must fit 08:00 through next-day 00:00 in Asia/Kuala_Lumpur. Exact midnight is permitted only when cleanup also fits. No off-campus policy change. Reservation insert/update enforcement covers initial approval, replacement and buffer changes via the established reservation writes. Availability uses the same predicate. Existing reservations are not rewritten or cancelled; active legacy conflicts have a paginated administrator report. Closures remain possible. Global hours are intentionally simple; a later venue-specific override could use an administrator-managed policy row with audit/version checks and the same single predicate.

## Administrator access-error findings

Source-confirmed defects: getClubsAdminStatus erased error codes; requireEventAdmin treated transient check failures as authorization loss; record-level 42501 was latched as global revocation. Errors now preserve safe codes and independently recheck platform eligibility. A still-authorized administrator sees record unavailable; temporary verification failure blocks writes and offers retry without revoking previously verified same-account workspace state. Actual false eligibility or confirmed authentication loss clears protected access. Account/auth changes invalidate scoped state. Every write rechecks authorization and uncertain writes require refresh before another attempt. These are confirmed local mechanisms; the precise original hosted request has not been reproduced or diagnosed live.

## Validation

- npm run build: PASS.
- npm run lint: PASS.
- npm run test:frontend: 31 tests PASS, no failures (mocked API/component integration plus source/contract tests).
- Existing Club Home/Event SQL suites and new university_venue_calendar.sql: PASS in extensions-schema and public-schema configurations using local PGlite.
- Boundaries, pending requests, initial and revised approval rollback, buffer rollback, unauthorized reads, unchanged legacy reservation fingerprint and post-completion cleanup visibility tested.
- Rendered actual components in Edge with local mock-only data: landing, directory navigation, overview, desktop week calendar, mobile week/month/day transitions. No Supabase requests. Mobile timetable scroll is contained. Final month-grid scroll refinement covered by build/component regression; recheck in final deployed layout.
- PGlite serializes execution. Its queued contention checks do not prove independent-session native PostgreSQL locking.

## Controlled staging checklist

1. Review/install both new migrations manually; confirm grants and PostgREST schema reload.
2. With a verified administrator, test create, directory search/page, overview/edit/version conflict, buffers and refresh/deep links.
3. Check real pending registered requests, confirmed bookings, retained cleanup, closed history and booking detail; verify typed unresolved requests are not falsely assigned.
4. Request an alternative, compare venues, inspect calendar, return and submit changes with a real explanation. Verify no reservation/publication occurred.
5. Test exact 08:00/midnight and prep/cleanup violations for initial and revised approvals. Verify failed writes leave approvals/reservations unchanged.
6. Review grandfathered conflicts without altering history. Reconcile completed records only via existing authorized maintenance.
7. Use separate admin/student sessions to verify denial, revocation, account switch, temporary offline checks, stale/already-reviewed records and uncertain-write recovery.
8. Run native multi-session conflicting approvals, buffer updates, replacements and cancellation races. Verify atomic rollback and exclusion protection.
9. Inspect desktop/mobile within the full workspace, keyboard focus, date selector, contained scrolling, pagination and screen-reader labels.

No scheduler, notifications service, private participant read or new administrator privilege was introduced.

## Migration 006 targeted typed-request correction

Confirmed that typed venue requests use requested_venue with venue_id NULL. Administrator approval creates a new resolved immutable revision; it never infers an assignment from text. The venue-specific calendar intentionally remains limited to explicit registered venue IDs.

Migration 006 now also provides get_admin_unresolved_venue_requests(p_from, p_to, p_search default '', p_limit default 50, p_offset default 0). This administrator-only read returns current actionable initial on-campus requests with explicit assignment_state=unassigned, kind=unresolved_request and NULL venue_id/booking_id. Empty search includes all unresolved names; case-insensitive literal partial search can discover LT20 without any registered-name mapping. Dates are overlap-filtered and limited to 42 days, pagination is server-side and ordering is stable. It does not expose participant/profile data, reserve space, check external availability or alter approval rules. Reviewed, stale, inactive-club and obsolete-leadership submissions are excluded. Published rescheduling retains its existing registered-venue rules.

Frontend dependency: add a distinct Unresolved Venue Requests inbox/panel using this RPC, with request text and links to exact initial review revisions. Do not place these records in a specific venue's occupancy grid. The subsequent frontend integration adds /clubs/admin/event-venues/unassigned, linked from All University Venues. It uses the separate read, exact review links, server-side search/pagination and inclusive Malaysia-local date ranges (maximum 42 days). Until Migration 006 is installed it displays unavailable; no fabricated records or venue assignment is shown. Migration 007 remains unapplied and unchanged.

Regression coverage includes typed LT20, exact registered-name text, unknown venue, existing registered requests, case/literal search, pagination, administrator access to private proposals, ordinary-student/Leader denial, explicit resolution/history preservation, rejection and superseded drafts, plus invalid search/range validation.
`nTargeted review validation: both extensions-schema and public-schema local SQL regression runs PASS. No frontend files changed in this review; frontend build/lint were not rerun. Local PGlite concurrency remains serialized.

Frontend unassigned-request integration validation: build and lint PASS; all 31 frontend tests PASS with mocked transport. Tests cover route access, literal search parameters, Malaysia date bounds, invalid ranges, offset/reset behavior, refresh, empty/missing RPC/error states and protected-data clearing. Live Supabase browser verification remains pending manual Migration 006 installation.
