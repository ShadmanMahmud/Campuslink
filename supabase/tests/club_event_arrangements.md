# Events Phase 3: initial arrangements, review and publication

Migration: `20261126000200_club_event_arrangements_and_publication.sql`.
Apply manually after independent review, as project owner, after Phases 1/2.
No Supabase connection, frontend changes or previously applied migration edits
are part of this work.

## Workflow and API contracts

1. An accepted Officer concept already has plan status `arrangements`. The
   current Leader can also call `create_leader_event_plan(...)`, which records
   a Leader-origin accepted concept. Original proposer identity/name and concept
   decisions remain unchanged throughout later planning/publication.
2. `save_club_event_arrangements(plan_id, expected_version, ...)` saves a separate
   mutable draft and increments the plan version. Content includes title/body,
   audience, campus classification, schedule, venue/location, expected attendance,
   capacity, admission mode and MYR fee. Save clears the current submission
   pointer; prior submitted snapshots/reviews remain immutable history.
3. `submit_club_event_arrangements(plan_id, expected_version)` accepts on-campus
   drafts only. It creates an immutable numbered revision with the current
   Leader/leadership revision, updates the pointer and increments plan version.
   A submission/alternative does NOT reserve a venue.
4. `review_club_event_arrangements(revision_id, expected_version, decision, reason,
   availability_reference=NULL, availability_confirmed=false,
   alternative_venue_id=NULL, alternative_starts_at=NULL,
   alternative_ends_at=NULL)` requires an existing authorized administrator.
   Decisions are `approved`, `rejected`, `changes_requested`; all require reasons.
   Alternatives are allowed only for changes_requested and do not book anything.
   Rejection/changes_requested retain the accepted concept in arrangements and
   increment its version. The Leader saves/resubmits using the new version.
5. Approval requires exact latest submission/version and current Leader epoch,
   active club and confirmed current Leader. Approval records manual external
   availability verification, creates the Event, creates its active reservation,
   closes the plan as published and writes audits/status history atomically.
6. `publish_off_campus_club_event(plan_id, expected_version)` instead creates a
   snapshot and publishes without University review or a university booking.
   On-campus drafts cannot use this pathway. No published Event can use any of
   these initial-planning mutation RPCs.

All actual SQL parameter names have the `p_` prefix. Creation returns a plan UUID;
save returns the new plan version; submission returns a revision UUID; publish
returns an Event UUID. Review returns the Event UUID for approval, or the review
UUID for rejection/changes_requested. Clients know the decision they submitted.
No approval result should be treated as a new membership/payment transaction.

`published_by` records the actor actually publishing: administrator for approved
on-campus Events, Leader for direct off-campus publication. The responsible
Leader is separately captured on the immutable revision; the original proposer
remains on the plan. Origin is `officer` for existing/Phase 2 plans and `leader`
for the new Leader initiation RPC, and cannot be rewritten.

## Venues and administrative scope

`save_club_event_venue(...)` creates/updates records using expected venue versions
and mandatory audit reasons. Creation uses `availability_source = manual`.
There is no invented university inventory connector or room-availability API.
Disabling a venue prevents new submission/approval without cancelling existing
Events. Known capacity cannot be reduced below an active approved Event capacity.

For this phase, University review uses the EXISTING
`campuslink_private.is_platform_administrator()` assignment/verification model.
No new administrator roles/assignments or student self-assignment are introduced.
Existing administrators must be verified Taylor's accounts. If University staff
accounts require a separate authorization model, approve that separately before
rollout; do not weaken the existing helper or treat frontend role labels as roles.

Approval requires `availability_confirmed=true` and a nonempty external check
reference. Timestamp is server-derived. This is an authorized human attestation,
not programmatic verification of the University's actual booking system. When
venue capacity is NULL it stays unknown; there is no invented numeric capacity.
The administrator must externally resolve suitability before confirming approval.
PostgreSQL prevents overlapping ACTIVE reservations for the SAME managed venue
across all clubs; it cannot detect bookings outside CampusLink. Half-open ranges
allow adjacent events. No private planning data is included in the public venue
directory; external availability reference text is administrator-only.

## Secure reads

- `get_club_event_arrangements(plan_id)`: current verified Leader of an active
  club only, including publication metadata and the current draft. Officers and
  administrators do not receive unsubmitted arrangement drafts through this API.
- `get_club_event_submission(revision_id)`: exact immutable revision and review,
  current plan version and current-submission flag. Current Leader can view own
  club's history; administrators can view on-campus submissions only.
- `get_club_event_submissions(plan_id, limit=20, offset=0)`: same boundaries,
  paginated newest-revision first. Admins do not get off-campus revisions.
- `get_club_event_review_queue(limit=20, offset=0)`: administrator-only latest
  unreviewed on-campus submissions, oldest-first, with server-computed can_review.
  Includes expected attendance, requested maximum participant capacity (`capacity`),
  requested venue ID/name, current known venue capacity, start/end times and the
  existing club/Event identifiers, title, submission time and plan version.
  Vacant/inactive/stale-leadership requests may remain visible for oversight,
  but cannot be reviewed until a valid new endorsement is submitted.
- `get_club_event_venues(include_disabled=false, limit=20, offset=0)`: current
  active-club Leaders or administrators; only administrators may include disabled
  venues or receive internal availability references.
- `get_club_event_venue_bookings(venue_id, range_start, range_end, limit=20,
  offset=0, include_history=false)`: administrators ONLY, across clubs and
  audiences. Ordinary students, Officers and Leaders do not gain access through
  club ownership. Returns reservation/Event/club/venue IDs and names, title,
  approved start/end times, expected attendance, approved participant capacity,
  CURRENT venue capacity and explicit reservation/Event states. No student
  identities, registrations, invitations, descriptions or internal review notes
  are returned. Requires an approved review for the exact booked revision.

Booking ranges are finite, nonempty, at most 366 days, and use half-open overlap
(`booking_start < range_end AND booking_end > range_start`). Default reads show
only active reservations. Explicit include_history adds released/superseded
bookings with their states, so historical approvals do not appear as occupied
slots. Historical titles/attendance/participant capacities come from the booked
immutable revision; venue names/capacities are current inventory metadata. The
booking query has deterministic start/ID ordering, bounded pagination and a
venue/start index. An unknown venue or a range without matches returns no rows.
Administrator authorization is checked before range validation.

No existing RPC supplied this approved venue/date-range view: the venue directory
is inventory, the review queue is pending submissions, and submission reads are
individual planning history. This read-only RPC does not change the existing
GiST booking exclusion constraint or reserve anything. An empty CampusLink
booking result is NOT evidence that a University room is available; external
availability verification remains mandatory at approval.

Read pagination limits are 1–50, offsets 0–1,000,000. Auth UUIDs are omitted from
the new JSON read projections; names are snapshotted. Private audit tables remain
inaccessible to browsers. Administrator moderation/inspection of off-campus
published content is deferred to the moderation phase, not silently granted here.

## Security and concurrency

All public functions use SECURITY DEFINER, `search_path = ''`, qualified object
names, actors from auth.uid(), and authenticated-only EXECUTE. Private helper
execution is revoked from all API roles. New draft/venue-audit tables have RLS
and no browser grants or read policies. Existing grants, functions and RLS
policies are preserved. The migration extends the audit action constraint with
arrangements_saved and adds origin/version metadata through additive DDL.

Mutation lock order: club -> plan -> draft -> venue (where approval needs it).
Revisions are immutable and need no update lock. Venue management locks its venue
only; it does not acquire a club lock, so it cannot invert the club/venue order.
All approval/venue-capacity updates share the venue row lock; the GiST exclusion
constraint is the final booking-conflict protection. Leadership/status changes
share the existing club lock. Caller/Leader/administrator authorization is
rechecked after the relevant waits. Any leadership revision change requires a
fresh Leader submission, even if the same person later becomes Leader again.

Version/state checks reject stale or repeated publication/review. The plan lock
serializes review versus draft save/resubmission. Reviews are bound to exact
immutable revisions. Conflicts roll back the review, Event, booking and audit.
No rescheduling, invitation, registration, freeze or announcement-archival APIs
are installed, and none of the Phase 1 freeze/history protections are loosened.

## Local tests and limits

```powershell
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs public
```

The runner replays all migrations through Phase 3 and all existing SQL suites.
New tests cover Officer and Leader origins, permissions/private drafts, manual
availability confirmation, known/unknown/disabled venue capacity, alternatives,
rejection/resubmission, immutable/stale revisions, cross-club conflicts, adjacent
bookings, duplicate publication, actual nomination/vacancy/succession RPCs, stale
Leader endorsement, unverified Leaders, revoked administrator access, inactive
clubs and a forced LATE publication failure proving transaction rollback.
The administrator read regressions additionally cover queue attendance/venue
fields, cross-club approved booking visibility, half-open range boundaries,
pagination, wrong-venue exclusion, active/history filtering, metadata-only
projection, invalid ranges and authorization revocation. Anonymous callers
cannot execute the new booking RPC. Leaders, Officers and ordinary students
cannot inspect it even when a matching reservation belongs to their own club.

PGlite serializes requests and uses local Auth/Storage stubs. It is NOT hosted
Supabase or native two-session race validation. Before production concurrency
sign-off, test review versus save, simultaneous same-venue approvals from different
clubs, Leader nomination versus approval, and venue capacity updates versus
approval using native PostgreSQL sessions. No such server is provisioned or
contacted automatically. No frontend/browser success is claimed.

Creating plans or venues has no idempotency key; after a lost response, clients
must inspect existing records instead of blindly retrying. Publication and review
are version/state protected. There are no affected participants to notify during
initial publication; post-publication notifications/reapproval are later work.
