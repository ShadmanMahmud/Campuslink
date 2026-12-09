# University venue reclamation and direct administrator cancellation

## State transitions

| Operation | Required state and authority | Result |
|---|---|---|
| Freeze | Verified university administrator and current Event version | Existing freeze and deadline rules apply. An upcoming Event retains its booking. An Event whose deadline is already due follows existing automatic cancellation rules. |
| Reclaim Venue | Verified administrator, effectively frozen Event, current version and exact active booking | CampusLink releases the reservation and buffer hold. The Event stays published in storage and frozen in lifecycle, with replacement arrangements required. |
| Submit or reject replacement | Existing current Leader and administrator review permissions | Reclamation stays in effect. The existing revision queue preserves the proposed revision and its decision. |
| Approve replacement | Existing version, Leader endorsement, explicit frozen reschedule authorization, capacity, external availability and booking checks | The exact revision becomes effective. Approval installs an active booking where required. The Event stays frozen with its original deadline. A title/photo-only revision cannot restore a booking. |
| Resume | Verified administrator, approved replacement, active club, and time before the preserved deadline and replacement start | Existing unfreeze audit and Event Update apply. A venue-less reclaimed Event cannot resume. |
| Cancel | Existing current Leader with cancellation authority, verified administrator using immediate cancellation, or existing deadline maintenance | CampusLink releases active bookings, retains historical bookings and registrations, closes pending invitations and pending cancellation requests, and records cancellation. |

The immutable reclamation table ties each release to the exact reservation, effective revision, Event version, freeze episode, administrator, reason and venue name at release. Existing published/frozen/terminal states remain authoritative. The deferred Event constraint allows a missing active booking only while the exact reclaimed on-campus revision is frozen and the matching released record is intact. It still requires approved revisions, correct active replacements and historical bookings for terminal Events.

A replacement may have a later start. Administrator resumption must still occur before the original freeze deadline. Repeated revisions during the same freeze episode preserve that deadline. If the deadline passes first, the existing automatic cancellation wins. A different policy that gives the Leader more time would need separate approval.

## Booking, privacy and notifications

Reclamation locks club, Event, venue, then the current reservation. It rechecks authorization and database time after waiting. Booking release, removal of the mutable preparation and cleanup hold, audit, and notice commit together. Existing reservation and buffer exclusions still govern new bookings. CampusLink availability and external university availability are separate checks. The released reservation and original buffers remain readable in authorized booking history. Direct cancellation uses the established Event cancellation transaction, including cancellation cohorts and existing reservation buffer cleanup.

The existing discovery RPC excludes all frozen Events before pagination. Authorized participants and invitees retain the existing participation-detail scope and see a reclaimed-location label for the released revision. Current Leaders and administrators get the private reasons through Lifecycle; administrators can also inspect the immutable audit. The Leader dashboard puts affected Events in Needs Attention and withholds them from Published until authorized resumption succeeds. Published overlap continues for unrelated attention items, and timestamp-derived terminal Events still go to History. Officers and students receive no private reasons or administrative mutation permissions.

The reclamation notice uses the existing confirmed participant and pending invitee outbox logic, with the verified current Leader added as a deduplicated recipient. A former or inactive Leader with an existing recipient row gets a generic reclamation notice with no current Event status or detail link if their detail authorization no longer holds. Freeze, replacement activation, resume, Leader cancellation, administrator cancellation and deadline cancellation use the authoritative history/outbox. No outbound delivery or scheduler has been added.

## Migration and verification

1. Confirm the already-installed Phase 1–6, venue buffer and integrity-context migrations, cancellation requests, Published-view correction and cancellation-request lifecycle migration. The new workflow does not require replaying any of them or running their historical backfill.
2. Review and manually stage `20261204000200_club_event_venue_reclamation.sql`. The transaction creates one private-to-clients RLS-enabled table, adds audit/status vocabulary and replaces targeted functions with their existing signatures. The project-owner role must be able to replace the existing internal functions. Schema DDL briefly locks the audit and status-history tables while PostgreSQL validates the new checks. No existing Event is rewritten.
3. After schema reload, run `supabase/diagnostics/verify_club_event_venue_reclamation.sql` once in the project-owner SQL editor. All checks should return true. It checks RPC ownership and permissions, private helper grants, RLS, history protections, and booking/deadline consistency. Open the matching frontend with verified administrator, Leader, Officer/member and student accounts in staging. Use disposable data and genuine external availability checks where required.
4. In staging, test a reclaimed slot in the venue calendar and Booking History, approval of a replacement, authorized resumption before the cutoff, and both cancellation paths. Check Event Updates under affected and unrelated student accounts. Use independent PostgreSQL sessions for reclamation versus unfreeze, approval and new booking, and for cancellation versus withdrawal and deadline transitions.

## Local tests

The SQL regressions ran against disposable PGlite data in both supported btree_gist schema placements. They verify release and buffered slot reuse, rejection and conflicting replacement rollback, approval requirements, original deadline retention, discovery and details scope, notification recipients including Leader access loss, immutability, stale actions, Leader cancellation, administrator cancellation and deadline cancellation. Baseline suites include current cancellation-request outcomes, dashboard overlap, venue hours, booking rollback and authorization. Build and lint passed, and all 38 frontend tests passed. The mounted frontend lifecycle and dashboard tests exercise the new controls and cancellation confirmation, private reasons and Leader actions. PGlite is serialized. Hosted behavior, actual browser layout and native independent-session contention require staging verification.


## Changed files

- Migration and SQL coverage: `supabase/migrations/20261204000200_club_event_venue_reclamation.sql`, `supabase/tests/club_event_venue_reclamation.sql`, `supabase/tests/run_club_home.cjs`.
- Administration and Leader views in `src/clubs/events`: `EventLifecycleWorkspace.tsx`, `LeaderEventDashboard.tsx`, `EventManagementPage.tsx`, `AdminEventReviewForm.tsx`, `AdminEventReviews.tsx`.
- API contracts and student views in `src/clubs/events`: `eventTypes.ts`, `eventLifecycleApi.ts`, `eventDashboardApi.ts`, `EventDetailsPage.tsx`, `StudentEventComponents.tsx`, `EventUpdateCard.tsx`.
- Frontend coverage: `tests/event-lifecycle.test.mjs`, `tests/event-dashboard.test.mjs`, `tests/sql-contract-source.test.mjs`.
- Documentation: this workflow, `docs/ui-redesign-progress.md` and `docs/event-cancellation-request-investigation.md`.

## Final pre-installation review

The dashboard distinguishes replacement required, awaiting approval, and approved awaiting administrator resumption. Each stage belongs in Needs Attention while the freeze episode is active. Authorized resumption clears the reclamation attention and restores Published eligibility. Effective cancellation takes priority and moves the Event to History. A normal freeze or a separate cancellation request retains the existing Published overlap.

The approved replacement supplies the effective schedule and venue for the waiting state. The private notice retains the original release reason, venue and deadline. The same server-time predicate controls resumption eligibility in the read RPC, write RPC and Event trigger. Repeated approvals retain the original deadline. Both the replacement start and original deadline are exclusive cutoffs for resumption. Deadline maintenance releases any replacement booking and buffer hold through the existing cancellation path.

Local verification compares existing function owners, execution grants, definer flags and search paths before and after installation with the integrity-context prerequisite installed. The read-only verification script is reusable after staging installation. Independent PostgreSQL session races and hosted browser behavior remain staging checks.
