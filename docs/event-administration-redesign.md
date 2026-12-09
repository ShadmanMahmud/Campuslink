# Coordinated Event administration redesign — proposed rollout

No hosted SQL, deployment, or commits were performed. The two migrations below
are proposals for independent review, not instructions to apply automatically.

## Available frontend improvements

- Initial review groups overview, arrangements, exact submitted photos, and the
  administrator decision. Native radios replace the decision dropdown.
- External university verification still requires an explicit acknowledgement
  and a reference: both are required by the existing approval RPC.
- Venue creation emphasizes name, optional maximum capacity, and enabled state.
  Optional availability metadata is advanced. A real audit reason is required.
- Published Events needing changes retain Published identity and effective
  arrangements, with separate timing and Action Required feedback.

## Proposed official administration boundary

`20261128000300_official_event_administration_reads.sql` introduces:

- `get_admin_published_club_events`: server-side category/search/club filters and
  pagination. Frozen takes precedence over timing. Cancelled Events are excluded.
- `get_admin_published_club_event`: only an existing published/historical Event.
  It now reads `club_events.effective_revision_id` directly, independently of
  the planning reader. The existing response fields remain, with an additional
  `effective_arrangements` snapshot. Proposed revisions stay in separate reads.
- `get_admin_club_event_review_cases`: New Requests versus Review Responses,
  first versus subsequent official submissions, decisions and cancellation
  records. Actionable responses sort first; this is not unread tracking.
  Stale unreviewed first submissions remain nonactionable history. Venue
  resolution's linked original/resolved revisions produce one review case.
- `get_admin_event_administration_version`: authenticated administrator feature
  detection, not an authorization substitute.

Old broad listing execution is retired. Existing administrator plan/revision/
audit reads are narrowed to official submissions and effective Events, excluding
unsubmitted concepts, mutable drafts and their audit payloads. Administrator
Storage access is similarly restricted to official revision attachments. Actual
Club Leader draft access remains intact.

The frontend enables the new queues only after the version read succeeds. A
missing-function/schema-cache response keeps the current legacy interface;
permission errors fail closed. Therefore the new privacy boundary is NOT active
on the hosted system until this migration is manually reviewed and applied.

Deploy this migration with the prepared frontend as a coordinated release:
older frontend clients use the retired broad listing and will need a refresh.
Review Responses retains links to cancelled official Event history.

## Proposed buffer enforcement

`20261128000400_club_event_venue_buffers.sql` adds administrator-only settings,
version-bound configuration, immutable audit, and a leader-only provisional
availability read returning no conflicting Event identities.

Private enforcement holds use a GiST exclusion constraint for venue plus the
half-open schedule expanded by preparation/cleanup minutes. Existing approval
and revision RPCs keep their signatures and mandatory external verification.
Reservation triggers enforce buffers atomically during their existing booking
transactions. Failed approvals/configuration updates roll back completely.

Closed reservation history remains immutable. Supersession releases the old
enforcement hold atomically; cancellation deletes the released booking's hold;
completion retains its finite cleanup window. A later schedule beyond that
window is available without a scheduler or rewriting historical bookings.

Lock order remains club → Event/plan → venue → booking. Buffer configuration
locks venue then active bookings with `FOR UPDATE NOWAIT`, never an Event.
It fails atomically with PT409 if a booking is changing, avoiding a wait on a
booking while holding its venue. Cancellation/completion hold Event/booking
locks and acquire no venue lock in the new closure triggers. Replacement
approvals lock the destination venue before closing the old booking; settings
must therefore retain the NOWAIT rule, including for different source/destination
venues. Native concurrent-session testing is still necessary.

Compatibility defaults are explicitly zero preparation and cleanup minutes.
Existing venues are initialized under a migration table lock; an internal
AFTER INSERT trigger initializes every new venue, enabled or disabled. This is
a CampusLink scheduling default, not external availability verification.
An enabled, conflict-free venue is available to request immediately. The read
and booking trigger use the same zero fallback if settings are absent. Default
initialization does not fabricate an administrator reason or change audit;
subsequent custom settings require an actual reason and optimistic version.
Proposed limits are
0–1440 elapsed minutes for each buffer; review these limits before deployment.
Settings changes apply to active bookings only, preserving closed snapshots.
The conflict check can conservatively reject a mixed preparation/cleanup change
while updating several bookings; no booking is silently displaced.

## Deliberately deferred at the backend boundary

Smart venue selection remains deferred. Buffer configuration controls are now
prepared in University Venues under Scheduling & Turnaround for each existing
venue. They read current values and the authoritative venue version using
`get_club_event_venue_buffers`, then save through
`set_club_event_venue_buffers` with a required Reason for change. Both fields
accept whole minutes from 0 to 1440; zero defaults are displayed explicitly.
Create Venue retains its existing simple fields and required audit reason.

Until Migration 004 is independently reviewed, manually applied and verified,
missing RPC/schema-cache responses show an unavailable section with no save
form. No successful save is simulated. PT409 and uncertain writes require a
refresh before retrying; administrator authorization is rechecked and account
changes discard the panel state. Venue creation/editing and external verification
remain independent of this new section. Existing venue selection remains
functional and does not claim university availability.
Frontend integration validation: build and lint PASS; 28/28 frontend tests PASS,
including the new `tests/venue-buffers.test.mjs`. These use mocked RPCs and do
not prove hosted integration. After manually applying Migration 004, verify
both RPCs and schema-cache visibility, then browser-test zero defaults, saved
values, a second-tab version conflict, and administrator revocation. No SQL was
changed or executed for this frontend integration.
A future published-rescheduling availability
read must securely exclude the same Event's current reservation; the proposed
availability RPC currently targets initial planning and does not do that.

Do not substitute client filtering or inferred availability for these reads.

## Validation and staging checklist

### Final correction review

The prior legacy plan reader already sorted the effective revision first; the
reported newer-revision selection was not reproduced. Explicit foreign-key
selection now makes both readers unambiguous, and published inspection no longer
delegates to a planning reader. The legacy response fields, RPC signatures and
pagination contracts remain compatible with initial reviews, lifecycle pages,
inspection and exact-revision image readers. The new snapshot field is additive.
No frontend files were changed in this correction pass.

Correction-pass files: the two unapplied migrations;
`supabase/tests/event_administration_redesign.sql`;
`supabase/tests/event_venue_buffer_backfill.sql`;
`supabase/tests/run_club_home.cjs`;
`tests/helpers/validateOfficialAdminContracts.mjs`; and this document.
Both SQL extension configurations passed, including the existing targeted venue
request/photo suites before the intentional read-boundary upgrade. Additional
tests cover exact effective details while newer requests are pending/rejected,
superseded requests without stale action flags, stale initial submission history,
typed-venue resolution without duplicate cases, existing-booking initialization,
enabled/disabled defaults, preparation plus cleanup boundaries, real approval
and replacement conflicts, rollback of reviews/notices, automatic cancellation,
and completion cleanup retention. Actual local SQL JSON is passed through the
existing frontend plan/revision/audit and new official-read validators.
Build/lint and all 27 frontend tests also passed after the correction pass.

The local runtime has no available `psql`, `postgres`, `initdb`, `pg_ctl` or
Docker executable. Native multi-session tests are BLOCKED; queued PGlite tests
are serialized and do not satisfy that requirement. Before production rollout,
run these in a disposable native PostgreSQL staging database with real RPCs:

| Transactions in separate sessions | Required result |
| --- | --- |
| Two approvals from different Clubs, same buffered venue/time | One commits; the other waits then receives PT409; no extra review/Event/booking |
| Hold an active booking row lock; change its buffer settings | Prompt PT409 from NOWAIT; settings, venue version and audit unchanged |
| Approval/rescheduling versus buffer settings | Serial result or prompt PT409; no overlapping holds or partial approval |
| Cancellation/completion versus settings | Serial result or prompt PT409; immutable booking retained; cancellation frees hold; completion retains bounded cleanup |
| Two cross-venue replacements plus settings changes | No deadlock; conflict/stale operations roll back atomically |

Migration 003 is suitable for controlled staging review. Migration 004 is suitable
for controlled staging concurrency validation; native contention and hosted
Storage checks remain prerequisites to claiming production readiness.

Local results for this change: `npm run build` PASS; `npm run lint` PASS;
`npm run test:frontend` 27/27 PASS. Both extension configurations passed the
existing SQL harness and new targeted regression suite. Tests cover official
read privacy, administrator-only access, exact submitted photos, initial and
resubmitted review cases, cancellation history, buffer boundary conflicts,
approval/configuration rollback, cancellation release and completed-booking
cleanup retention. Frontend tests use mocked RPCs, not hosted Supabase.

Frontend files changed: `AdminEventReviewForm.tsx`, `AdminEventReviews.tsx`,
`AdminEventVenues.tsx`, `AdminEventInspection.tsx`, `LeaderEventDashboard.tsx`,
`moderationApi.ts`, `events.css`; new `officialAdminApi.ts` and
`OfficialAdminQueues.tsx`, all under `src/clubs/events`.
Updated tests: `admin-events.test.mjs`, `admin-moderation.test.mjs`,
`event-routes.test.mjs`, `event-dashboard.test.mjs`; new
`supabase/tests/event_administration_redesign.sql` and opt-in harness wiring in
`supabase/tests/run_club_home.cjs`. Routes themselves are unchanged.

Local SQL: use `CAMPUSLINK_TEST_EVENT_ADMIN_REDESIGN=1` with
`supabase/tests/run_club_home.cjs` and the existing PGlite runtime, once with the
default extension schema and once with the `public` argument. The harness runs
the existing Club Home/Event suites, then both proposals and targeted tests.
PGlite serializes requests: queued contention tests do not prove native locking.

Before hosted rollout, independently inspect both SQL files and their ownership
assumptions (same trusted migration owner as existing SECURITY DEFINER routines).
Then verify using disposable authorized staging accounts:

1. Ordinary students cannot call any administrator read; Leaders retain drafts.
2. Unsubmitted proposals/drafts and their photos are inaccessible to admin reads.
3. Published filters, Frozen precedence, and cancellation history links work.
4. Initial submission, correction, resubmission, venue resolution, decision
   history, and exact revision photos remain correctly associated.
5. Account switching and administrator revocation clear all protected content.
6. Configure a venue explicitly; test turnaround/preparation boundaries, capacity,
   cancellation, completion, replacement approval and failed-write rollback.
7. In two native PostgreSQL sessions, race approvals/configuration/cancellation;
   confirm no overbooking and review lock waits/deadlocks.
8. Check hosted authenticated Storage, desktop/mobile layouts and keyboard use.

No live integration, native-session contention, or visual browser validation is
claimed by the local automated tests.
