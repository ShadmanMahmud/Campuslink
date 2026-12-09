# CampusLink Stage 9A — local source audit

Date: 2026-11-27 (Asia/Kuala_Lumpur).

Scope: local source inspection, static SQL-contract checks and offline automated tests only. No browser automation, credentials, authenticated Supabase requests, SQL execution, schema changes, data mutations, scheduler, deployment or commit. Migration files are read as text. Nothing here proves the deployed database matches the repository.

## Route inventory

All paths below are inside `RequireStudent` (`src/App.tsx:42`, protected route entries at lines 148 and 154). `/clubs/*` and `/events/*` remount on authenticated user ID changes. Route wiring is in `src/clubs/Clubs.tsx`; route metadata is in `src/clubs/events/eventRoutes.ts`.

| Route | Component / workflow | Additional boundary |
|---|---|---|
| `/events` | ActivityHub → EventDiscoveryPage | Authorized discovery RPC |
| `/events/announcements` | ActivityHub → PostsFeed | Ordinary announcement audience rules |
| `/clubs/events` | EventDiscoveryPage | Authorized discovery RPC |
| `/clubs/:clubId/events` | EventDiscoveryPage | Server Club/audience filter |
| `/clubs/:clubId/events/:eventId` | EventDetailsPage | Participation details + capabilities |
| `/clubs/my-events` | StudentEventLists.MyEventsPage | Current-account registration read |
| `/clubs/event-updates` | StudentEventLists.EventUpdatesPage | Current-account outbox-derived read |
| `/clubs/invitations#event-invitations` | ClubInvitations → StudentEventLists | Account-bound invitations, separate from memberships/leadership |
| `/clubs/:clubId/event-proposals` | EventProposals | Leader or currently eligible Officer; Officer sees own records |
| `/clubs/:clubId/event-proposals/new` | EventProposals | Officer-only submission, active Club with Leader |
| `/clubs/:clubId/event-proposals/:planId` | EventProposals | Proposal read/ownership + returned action flags |
| `/clubs/:clubId/event-plans/new` | EventArrangements.NewPlan | Current Leader; active Club |
| `/clubs/:clubId/event-plans/:planId/arrangements` | EventArrangements.Arrangements | Secure Leader arrangements read; exact plan/Club checks |
| `/clubs/:clubId/events/:eventId/manage` | EventManagementPage | Organizer capabilities + invitation/participant record flags |
| `/clubs/:clubId/events/:eventId/lifecycle` | EventLifecyclePage | Current Leader; backend lifecycle/version rules |
| `/clubs/admin` | Existing ClubsAdmin | Administrator guard, existing Club tools preserved |
| `/clubs/admin/events` | AdminEventInspection queue | Administrator-only RPCs |
| `/clubs/admin/events/plans/:planId` | AdminEventInspection details | Administrator-only concept/draft/revision/audit reads |
| `/clubs/admin/events/reviews` | AdminEventReviews queue; `?revision=` initial review | Administrator + exact immutable submission/version |
| `/clubs/admin/events/requests/:requestId` | AdminEventReviews published revision | Server-actionable request + exact Event version |
| `/clubs/admin/events/:eventId/lifecycle?plan=:planId` | EventLifecyclePage administrator mode | Administrator status; plan/Event association verified |
| `/clubs/admin/event-venues` | AdminEventVenues | Administrator status; secure venue/bookings RPCs |
| `/clubs/admin/announcements` | AdminAnnouncements queue | Administrator-only projections |
| `/clubs/admin/announcements/:postId` | AdminAnnouncements inspection/moderation | Administrator status + captured post version |

No active Event route remains wired to a Stage 1 placeholder. Administrator routes are explicit and outrank dynamic Club paths; the protected `admin/*` fallback does not grant access. The old unused shell files are not active workflows.

## Authorization, privacy and lifecycle findings

- Verified student access checks the exact Taylor's student domain and confirmed email (`src/auth/studentEmail.ts`, `src/App.tsx`). The client check is UX only. Private SQL helpers verify Auth users and platform administrator assignments; metadata supplied by a browser cannot grant roles.
- Administrator visibility uses the existing boolean RPC, `Clubs.tsx:38` and `events/useAdminEvent.ts`. Administrator status is not treated as Club membership, an Officer appointment or Leader authority.
- Event role helpers use the current Leader or an accepted Officer with current membership. They do not require Club membership-management permission. Proposal reads/mutations use their own ownership/role boundary; vacancies permit eligible Officers' existing edits/cancellations but not new submissions/reviews.
- Student participation preflight checks current capabilities and account-bound IDs (`studentEventActions.ts`). Organizer cancellation additionally re-reads the selected invitation's `can_cancel`; removal rechecks `can_remove` (`EventManagementPage.tsx`). Hidden buttons are never treated as database authorization.
- `useEventRead` scopes callback identity to the account; `useAsyncLoad` aborts and discards obsolete requests. Event reads do not retain previous private responses while revalidating. Page keys clear per-account editors and action state; aborted preflights cannot continue a write after navigation/account changes.
- Ordinary announcement details preserve editors across successful background checks but discard cached content after failed checks (`ClubPosts.tsx`, `useAsyncLoad.ts`). Authenticated image downloads use no-store, abort signals and revoked object URLs (`PostImages.tsx`, `postImagesApi.ts`). No public/signed image URL is introduced.
- `usePostRefresh.ts` broadcasts only an invalidation marker, with listener/channel cleanup. Other devices and unsupported browsers depend on focus and the existing 60-second polling. Event mutation invalidation is same-tab/account-scoped; cross-tab Event state rechecks through focus/polling. This is not a notification delivery service.
- Initial plan versions, Event lifecycle versions and post versions remain distinct. Immutable submitted revisions are rendered separately from the effective revision. No frontend merges a pending revision into effective arrangements before backend confirmation (`EventArrangements.tsx`, `EventLifecyclePage.tsx`, `AdminEventReviews.tsx`).
- Effective Event status comes from database-time RPCs, not the browser clock. At the exact start/end or freeze deadline, SQL uses `<=`; invitation validity requires `expires_at > database_time`. Current Leader cancellation intentionally remains available for started Events where Phase 5 permits it. Admin freezing of an already-started published Event can cause immediate effective cancellation and is warned about.
- Phase 5's effective cancellation read does not depend on persisted reconciliation. Cancellation cohort/outbox/history persistence can lag until an authorized operation/maintenance runs; the UI labels this rather than claiming no affected participants. No maintenance RPC is invoked by a page.
- Venue availability is distinguished from CampusLink reservations. Local SQL contains a half-open `[start,end)` exclusion constraint on active bookings, event-level participation locks, immutable history and atomic notices/outbox inserts. This audit did not execute those mechanisms or prove concurrency/rollback.
- CSS has responsive grids, wrapping filters, minimum button sizes and mobile navigation rules. Happy DOM tests exercise roles/labels/keyboard behavior, but cannot prove visual layout or assistive-technology behavior.

## Confirmed defects and repairs

All three defects were reproduced by new failing assertions before source corrections. No existing assertions were removed or weakened to obtain a pass.

| ID / severity | Root cause and specific location | Repair / regression |
|---|---|---|
| F1 — P2 availability | `src/lib/useAsyncLoad.ts:19`: `load(signal).then(...)` assumed a Promise; synchronous UUID/input validation escaped the rejection handler. A malformed discovery URL could crash the React effect. | Invoke the loader inside a promise boundary, skip aborted work and use the existing safe error path. `tests/local-audit.test.mjs` tests a synchronous throw and `/clubs/invalid/events` without any RPC. |
| F2 — P3 navigation | `src/clubs/events/EventProposals.tsx:39`: `status` initialized from the query but the view key ignored same-path query changes. Navigating to `?status=arrangements` while mounted could retain `pending_concept`. | Include the query in the scoped view key. `tests/event-proposals.test.mjs` drives same-path router navigation and checks the actual requested status. |
| F3 — P2 data consistency | `src/clubs/events/arrangementPresentation.ts:12`: truncating dates to minutes dropped seconds/fractions. A title/body-only edit could inadvertently alter an approved schedule, triggering rescheduling or frozen review. Related input: `ArrangementForm.tsx:26`; lifecycle conversion: `EventLifecyclePage.tsx:163`. | Preserve seconds/milliseconds in local inputs, allow matching input precision, round-trip validate dates, and retain exact original SQL timestamps (including microseconds) when unchanged. `tests/local-audit.test.mjs` and the mounted lifecycle regression assert exact unchanged timestamps sent to the RPC. |

## RPC contract audit

See [the complete RPC inventory](stage9a-rpc-inventory.md) for every Event wrapper, exact named parameters, return kind and defining migration/line.

- All 54 Event wrappers resolve to local definitions. Existing API tests exercise all 54 against in-memory responses and check argument names/default requirements against SQL text.
- New source checks cover explicit JSON projection keys, typed table/composite fields and table-backed model fields. Phase 5 overrides of participation/status helpers and Stage 0 capability/discovery/queue projections were included. No Event RPC name, parameter or expected-field mismatch was found.
- This is syntactic/static compatibility plus mocked runtime validation, not SQL execution or deployed-schema verification. The scanner records functions by name; overloaded legacy helpers require manual inspection, not a claim that name matching alone verifies overloads.
- Legacy source gap: `src/marketplace/marketplaceApi.ts:53` expects `get_marketplace_sellers()` returning `id`, `full_name`, `university`, but no definition exists in local migrations. Its behavior and grants cannot be verified offline. Record as **NOT VERIFIED**, not a demonstrated live failure. Obtain a sanitized definition from the project owner during later authorized review; no SQL or Marketplace change was made.
- No backend SQL change is proposed by this audit. Existing limitations remain: paginated queue scans for single actionable requests, no aggregate historical-participation flag or participant totals, and some inspection reads provide venue references rather than joined names.

## Local test matrix

PASS means source/offline verification only. The live column is intentionally NOT RUN for this local-only task.

| Area | Local result / evidence | Real Supabase |
|---|---|---|
| Verified/unverified/wrong-domain/anonymous route guards | PASS — event-routes | NOT RUN |
| Route resolution and administrator denial/revocation | PASS — event-routes, admin-events, admin-moderation | NOT RUN |
| Discovery title/period/sort/pagination and essential-only reads | PASS — student-events, event-api | NOT RUN |
| Registration, account-bound acceptance/decline and withdrawal | PASS — student-events; in-memory RPC responses | NOT RUN |
| Twelve-hour expiry and state boundaries | PASS for frontend handling of server timestamps/flags — student-events, event-management, lifecycle; SQL source reviewed | NOT RUN; actual database clock behavior unproven |
| Proposal ownership, Officer/Leader roles and vacancies | PASS — event-proposals | NOT RUN |
| Arrangements, plan origin, submission and off-campus publication | PASS — event-arrangements | NOT RUN |
| University approval, revisions, external verification and venues | PASS — admin-events | NOT RUN |
| Invitation ownership, ambiguity and participant removal | PASS — event-management | NOT RUN |
| Leader revision/cancellation and administrator freeze/unfreeze | PASS — event-lifecycle | NOT RUN |
| Effective versus pending arrangements; terminal/deadline handling | PASS — event-lifecycle, admin-events | NOT RUN |
| Private administrator content and archive/audience restoration | PASS — admin-moderation | NOT RUN |
| Account switching, access loss, URLs and stale async responses | PASS — route/student/management/moderation/image suites | NOT RUN |
| Image transport uses current session and rejects failed downloads | PASS — real SDK with fake fetch; posts/image/Storage suites | NOT RUN; live Storage/RLS unproven |
| Cross-tab invalidation marker and channel cleanup | PASS — local-audit simulated BroadcastChannel | NOT RUN in real browsers |
| Stale versions and uncertain writes | PASS — all role workflow suites, API tests | NOT RUN for real races/rollback |
| Capacity contention and venue exclusion | Source-reviewed only; mocks do not prove database serialization | NOT RUN |
| Cancellation cohorts and outbox generation | PASS for frontend projections/labels; SQL insertion source reviewed | NOT RUN for actual persistence/delivery |
| Marketplace/Profile/Club navigation and announcement regressions | PASS for existing route/announcement tests; no complete dedicated Marketplace/Profile business-flow suite | NOT RUN |
| Mobile rendering, native keyboard focus and screen readers | Static CSS/ARIA inspection only | NOT RUN |

## Quality commands and limits

- `npm run build`: PASS.
- `npm run lint`: PASS, no warnings in the final run.
- `npm run test:frontend`: PASS — 20 test cases across 14 frontend test files, including new local audit and SQL-source-contract tests.
- Additional targeted runs: local audit, proposal navigation, lifecycle precision and SQL-source tests passed.
- Existing `supabase/tests/run_club_events.cjs`, `run_club_posts.cjs` and `.sql` suites: **NOT RUN** because they execute SQL, even though they can use disposable local WASM PostgreSQL. The user prohibited SQL execution in this task.
- No Playwright/Cypress or other credential-free browser E2E command is configured. No browser was opened, and no new browser/test dependencies were installed.
- No authenticated request was made. Source/mocked passes cannot establish live RLS, Storage authorization, deployment grants, locking, notification persistence or production readiness.

The local-only Stage 9A work is ready for review after these corrections. Full authenticated integration acceptance remains pending the [manual checklist](stage9a-manual-testing.md). Stage 9B scheduling/delivery and Stage 9C deployment preparation were not started.
