# Administrative Event cancellation requests

Implemented locally only. No hosted SQL, real approval/cancellation, deployment or commit was performed.

## Required additive migration

`supabase/migrations/20261129000700_club_event_cancellation_requests.sql`

The complete SQL is in that file. It creates an append-only cancellation-request table and two secure RPCs:

- `request_club_event_cancellation(p_event_id uuid, p_expected_version bigint, p_reason text) returns uuid`
- `get_club_event_cancellation_requests(p_event_id uuid default null, p_club_id uuid default null, p_pending_only boolean default false, p_limit integer default 20, p_offset integer default 0) returns setof jsonb`

It replaces `get_club_leader_event_dashboard` with the same signature and existing return fields plus optional cancellation-request fields. Active notices are classified as Needs Attention before server-side filtering and pagination. Terminal Events still belong to History. Each plan retains one primary category. Effective Event arrangements remain authoritative; pending arrangements are not activated.

## Security and lifecycle decisions

- Only a currently verified platform administrator can issue a request. Auth UUID comes from auth.uid(), not a client argument. Issuance takes club then Event locks, rechecks authorization and Event version, and requires a nonempty reason (max 2000 characters).
- A request is permitted for a stored published Event whose database-time effective state is active, started or frozen. Effectively cancelled and completed Events are rejected.
- Issuance inserts only the notice. Event version/status, freeze fields, arrangement revisions, reservations, registrations, invitations and existing Event audit records remain unchanged.
- The immutable request itself is its audit record: administrator ID/name snapshot, reason, timestamp, Event title, exact effective revision and Event version are preserved. No UPDATE or DELETE is allowed, including by ordinary owner-level data writes through the immutable trigger.
- One immutable request per Event prevents duplicate active notices and repeated writes after uncertain network outcomes. Because terminal Events cannot be revived, there is no need to reopen a historical notice. Request withdrawal or separate Leader acknowledgement was not added.
- Notice status is derived server-side: pending, event_cancelled or event_completed. This includes effective cancellation before maintenance persists a status, and makes no claim that the Leader personally fulfilled a request when cancellation was automatic.
- Readers must be verified and either a current platform administrator or the current Leader of the organizing club. Officers, regular members, unrelated Leaders and unaccepted nominees have no access. During a leadership vacancy only administrators can read. The next accepted Leader inherits access; the outgoing Leader loses it immediately.
- Current Leaders may read their notice history even while their club is inactive. Existing active-club/cancellation RPC checks still govern all actions; this grants no inactive-club mutation rights.
- RLS is enabled with no client-facing table policies or table grants. SECURITY DEFINER RPCs use empty fixed search paths and explicit allowlisted responses. Auth UUIDs for actors are not exposed by the read response.
- Existing Leader-only cancellation remains unchanged. Administrator status alone does not allow cancellation. A dual-role account may cancel only through its actual current Leader authority. Cancellation still releases bookings and preserves cohorts/history through the existing transaction.
- No rescheduling, automatic cancellation, cloning, replacement submission, notification delivery or scheduler was introduced. A replacement date or venue requires a new Event request after cancellation.

## Frontend

Administrator Event Inspection has one compact Administrative actions panel, a focused required-reason confirmation form, pending/history display and explicit refresh. Sending a request never invokes cancellation or reservation APIs. Frozen Events are supported. Errors and uncertain writes block duplicate submission until authoritative refresh.

Leader Event Management displays one private notice card with administrator name, Malaysia-local timestamp, reason and a link to the existing cancellation flow. The lifecycle page also shows the notice without duplicating its cancellation action. Cancelling through the existing flow explains that a replacement date or venue needs a new request.

My Club Events has an authoritative Needs Attention indicator (existence query, not an invented count), server-classified notice rows and a permission-checked Cancel Event link. Cancellation notices do not direct Leaders into rescheduling. Existing Event/announcement/proposal functionality remains available.

Account-keyed components, abortable reads, existing authorization checks and refresh hooks discard private notices on account change or confirmed access loss. Same-account Event mutations immediately refresh notice status. Other sessions update on focus, manual reload or the existing timed refresh; no realtime delivery is claimed. Missing RPCs show an unavailable/error state, never a successful send.

## Changed files

- supabase/migrations/20261129000700_club_event_cancellation_requests.sql (new)
- supabase/tests/club_event_cancellation_requests.sql (new)
- supabase/tests/run_club_home.cjs
- src/clubs/events/eventCancellationRequestsApi.ts (new)
- src/clubs/events/EventCancellationRequests.tsx (new)
- src/clubs/events/AdminEventInspection.tsx
- src/clubs/events/EventManagementPage.tsx
- src/clubs/events/EventLifecyclePage.tsx
- src/clubs/events/LeaderEventDashboard.tsx
- src/clubs/events/eventDashboardApi.ts
- src/clubs/events/events.css
- tests/event-cancellation-requests.test.mjs (new)
- tests/event-dashboard.test.mjs
- tests/helpers/sqlSourceInventory.mjs
- tests/sql-contract-source.test.mjs
- package.json (frontend test command only)
- docs/administrative-event-cancellation-requests.md (this document)

## Validation

- npm run build: PASS.
- npm run lint: PASS.
- npm run test:frontend: PASS, 32 tests including the new mounted/API regression file.
- Relevant full run_club_home SQL suites and targeted cancellation tests: PASS in both supported btree_gist locations (extensions/public).
- SQL coverage includes verified admin/Leader/Officer/student permissions, unverified administrator denial, direct table denial, immutable records, duplicate/stale/empty requests, frozen Events, unchanged Event/booking snapshots, existing cancellation/booking release, fault rollback, leadership vacancy/replacement and administrator revocation.
- Queued duplicate requests: one winner, one PT409, one record, unchanged Event. PGlite serializes requests: this is not a native multi-session deadlock proof.
- Frontend coverage includes exact RPC parameters and response scoping, form validation, frozen requests, pending/history display, Leader cancellation links, dashboard indicator/classification/actions, authorization revocation, stale/uncertain write recovery, mutation refresh and account isolation.
- The SQL contract inventory now validates all 57 integrated Event wrappers.

Commands for local SQL:

Set CAMPUSLINK_TEST_EVENT_ADMIN_REDESIGN=1, CAMPUSLINK_TEST_VENUE_CALENDAR=1, CAMPUSLINK_TEST_EVENT_DASHBOARD=1 and CAMPUSLINK_TEST_CANCELLATION_REQUESTS=1. Run `node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs`, then repeat with final argument `public`.

## Manual rollout and remaining checks

1. Independently review the new migration and apply it manually to an approved staging database. Do not alter applied migrations. It relies on the existing Phase 1-6 lifecycle/read infrastructure and installed Leader dashboard. No new service or scheduler is required.
2. Independently verify the earlier deferred-validator permission correction (Migration 006) if the hosted PostgreSQL version still requires it. This migration does not silently install or replace that separate correction.
3. With approved disposable published/frozen Events, verify administrator send/history, Leader notice and Needs Attention navigation. Compare Event/booking state before and after send; only a request should be new.
4. Check Officer/student/unrelated Leader accounts cannot read the private notice. Test leadership replacement, vacancies, administrator revocation and account switching.
5. Have the actual Leader deliberately use the existing cancellation flow on disposable data. Confirm released booking, preserved registration/invitation history, historical request status and new-request explanation.
6. Verify desktop/mobile spacing, keyboard operation and long reasons in the real browser. Mounted DOM tests and responsive CSS were checked, but no authenticated live or visual browser success is claimed.
7. Run independent-session concurrency tests in staging (two sends; send racing cancellation). SQL lock ordering is club then Event; uniqueness also protects duplicates. No hosted concurrency test was performed locally.
