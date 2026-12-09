# Standalone Events Phase 1 validation

These are disposable local fixtures, not Supabase SQL Editor scripts.
Do not run the regression SQL against production.

Run with a separately installed `@electric-sql/pglite`:

```powershell
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs
# Also verify an already-installed extension outside the usual extensions schema:
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs public
```

The runner creates an in-memory PostgreSQL instance, installs its bundled
`btree_gist` extension, replays migrations through `20261125000100`, and runs
existing officer, post, image and Storage policy regressions plus the new SQL.
Auth and Storage are minimal local stubs; no network connection or credentials
are used. Historical transcript prose in `20261112000400` is extracted without
changing the original file. Existing function/policy definitions are compared
before and after the new migration.

Coverage includes denied table/helper access, deny-by-default RLS, immutable
revision/review/audit records, on-campus approval and booking consistency,
overlapping/adjacent bookings, rejected revisions, atomic approved reservation
replacement, preserved registrations, 12-hour invitation constraints,
pending/confirmed uniqueness, mandatory removal reasons, retained identities,
fixed freeze deadlines and cross-event/student reference integrity. Tests also
cover explicit Leader concept rejection vs proposer cancellation, retained
decision metadata, administrator requests for changes, cancellation-cohort
consistency, voluntary withdrawals vs organizer removals, human/system whole-
event cancellation and unchanged confirmed registration records.
Completion tests require an atomic Event-status/booking transition, retain
immutable closed booking rows, reject active bookings on terminal Events, and
prove a closed historical range does not block another approved reservation.
Freeze-transition tests reject partial/full clearing, clear/refreeze attempts,
administrator-JWT clearing, past-cutoff clearing, and frozen-to-completed or
terminal-to-published shortcuts.

Phase 1 intentionally installs no public RPCs or read policies. No proposed
workflow is usable from the browser. Administrator authorization at approval,
venue capacity/enabled checks, leader endorsement/version validation, temporal
registration limits, capacity accounting, expiry reconciliation, freeze
cancellation, scoped essential reads, notification delivery and organizer
ownership checks must be implemented and tested in later phases before access
is granted. Existing announcement behavior is unchanged in this migration.

PGlite serializes requests. It validates PostgreSQL constraints and transactions
but does not prove independent-session race safety or hosted Storage behavior.
Native PostgreSQL multi-session tests are required when workflow RPCs exist.
The booking exclusion constraint is database-enforced, not a frontend check.

The migration requires project-owner privileges and `btree_gist` availability.
It is transactional and additive, not an idempotent rerun script. Review it
before manually applying it once. Table owners remain trusted and bypass RLS;
future SECURITY DEFINER workflows must enforce actor authorization themselves.

## Concept rejection vs cancellation

`club_event_plans.status = 'rejected'` is a Leader decision, not proposer
cancellation. It requires `concept_decision = 'rejected'`, deciding Leader UUID,
decision timestamp, nonempty rejection reason, and a closing timestamp. The
original proposer UUID/name remain separate. The deciding Leader's name can be
snapshotted. A recorded concept decision and proposer identity cannot be
rewritten. Rejected concepts are terminal history; resubmission creates a new
plan. An accepted concept may proceed to arrangements, publication or later
cancellation. `concept_rejected` audit entries require a reason.

No decision RPC exists yet. The later RPC must lock the club and plan, verify
the current verified Leader and active club, compare the expected version,
derive the deciding UUID from `auth.uid()`, update the plan and append the audit
entry atomically. Stored UUIDs alone are not proof of authorization.

## Administrator-authorized frozen rescheduling (deferred, not blocked forever)

The current Phase 1 trigger intentionally rejects ALL in-place changes to an
existing freeze episode/deadline, INCLUDING setting either/both fields to NULL.
There is no admin bypass and no browser API.
This is temporary fail-closed behavior, not a final prohibition on approved
administrator rescheduling.

Before granting the future rescheduling RPC, a NEW additive migration must:

1. Introduce append-only authorization records bound to the event, freeze
   episode, expected Event version, old/new deadlines and exact approved
   arrangement revision/review. Record the acting administrator, reason and
   authorization/application timestamps. Browser roles receive no writes.
2. Replace `guard_club_event_freeze_deadline()` with a guard permitting a change
   ONLY when the Event update references that exact authorization, the actor
   from `auth.uid()` is a currently authorized administrator, the expected
   old state/version match, and the authorization cannot be replayed. A Leader
   cannot set a bypass flag. Do not trust custom GUCs, frontend flags, or a
   caller-supplied administrator UUID. Record the matching private audit and
   sanitized status notice in the transaction. An authorized unfreeze needs its
   own event/episode/version-bound operation authorization; a rescheduling
   authorization must not implicitly authorize clearing freeze metadata.
3. Implement the narrowly scoped SECURITY DEFINER RPC with a fixed empty
   search_path. Lock club -> event -> revision/authorization/booking records
   in the documented order, recheck administrator privileges and Leader
   endorsement as applicable, verify the club is active and the OLD freeze
   cutoff has not been reached, enforce on-campus approval and venue capacity/
   conflict checks, then atomically swap reservations, activate the revision,
   apply the authorized deadline, consume the authorization, and enqueue
   affected-student notifications. Preserve registrations without reconfirming.
4. Reject attempts to resurrect effectively cancelled events after the old
   cutoff. Test revoked administrator privileges, stale versions, expired
   freezes, authorization reuse, wrong events/revisions, races and rollback.

The existing guard must stay in place until this replacement and the complete
authorization workflow are reviewed and installed together. Phase 1 table ACLs
and RLS prevent ordinary users, Leaders and administrators using browser roles
from making any direct deadline changes. Owners remain trusted SQL operators.
The guard is structural and is not, by itself, a complete freeze state machine.
It now prevents clearing/refreezing even through an owner-executing future RPC
unless that guard has been deliberately replaced. Marking a frozen Event
completed is blocked, while cancellation can retain the freeze metadata.
Cancelled/completed Event status and effective revision cannot be rewritten.

Before exposing ANY unfreeze, freeze, completion, publication, invitation or
registration RPC, the later workflow migration must additionally enforce:

- Under the club/Event locks, derive current time from PostgreSQL and evaluate
  the OLD stored freeze cutoff before changing any metadata or schedule. At or
  after the cutoff, treat the Event as cancelled, never resumed/completed. A
  scheduled job is not the authorization boundary.
- Only a CURRENT authorized administrator may unfreeze before that cutoff.
  Check authorization after locking and bind the operation to the expected
  version and exact episode; Leaders, officers, browser writes, client flags
  and custom GUCs cannot authorize unfreeze. Do not infer authorization from
  the database role of a SECURITY DEFINER function.
- Save the closed freeze episode and old cutoff in immutable moderation/audit
  history before an authorized unfreeze clears the current metadata. Record
  the sanitized resumed notice and notification outbox rows atomically.
- A later freeze is a new audited episode, not a way to erase the old deadline.
  Never permit resuming a terminal/effectively cancelled Event by temporarily
  clearing metadata or changing status, schedule or effective revision first.
- Cancellation/reconciliation retains freeze evidence, releases the booking,
  preserves registrations, captures both cancellation cohorts at effective
  time and writes audit/notices in one transaction. Materialization and API
  responses must not rely on a raised exception committing partial changes.

These RPCs do not exist in Phase 1, so legitimate browser unfreeze and
administrator-authorized deadline changes are intentionally unavailable until
the replacement guard and workflows are reviewed together.

## Whole-event cancellation is not a student withdrawal

`club_event_registrations.status = 'cancelled'` continues to mean the student
voluntarily withdrew; `ended_by` must equal that student. `removed` means an
organizer removal with a mandatory actor and reason. Cancelling an Event does
neither: keep confirmed registrations unchanged, set the parent Event's
cancellation metadata, and insert immutable as-of rows into
`club_event_cancellation_cohort` for confirmed participants and a DISTINCT
`pending_invitee` category. Original invitation issuer/timestamps remain on the
referenced invitation. Naturally expired invitations are not pending invitees
at cancellation. Automatic freeze cancellation uses
`cancelled_by_system = true`, no fabricated human UUID, and a reason.

Deferred constraints require every stored cohort to reference a cancelled Event
at its exact cancellation timestamp. They permit booking release, cancellation
and cohort insertion in one transaction. They do not populate or prove the
completeness of the cohort. The future cancellation RPC/reconciler must capture
everyone as of the effective cutoff, close pending invitations, audit, notify
and commit atomically. Delayed materialization must use effective time rather
than execution time, and must not classify pending invitees as participants.

## Referential integrity and trigger compatibility

Effective revisions must belong to the Event's plan. On-campus effective
revisions require an immutable approved review. Published Events require a
matching ACTIVE booking; completed/cancelled Events require a matching RELEASED
effective booking and may have no active booking. Superseded reservations
continue to record earlier arrangements. Completion/cancellation and release
of the effective booking must happen in the same transaction; deferred checks
reject either half committed alone. Changing a terminal Event back to published
or changing its effective historical revision is blocked.
Booking venue and times must exactly match that revision, and active booking
ranges cannot overlap. Supersede/release old booking rows and insert new ones;
do not rewrite booking identity columns. No booking may be deleted, and a
closed/superseded booking cannot be updated/reactivated. The venue overlap
constraint applies only to ACTIVE reservations, so historical rows do not block
new bookings. The later completion RPC must check the actual end time under
locks, reject effective freeze cancellation, close only the active booking and
write status/audit history atomically. Phase 1's owner fixtures model structural
completion only; they do not implement time-driven completion.
Rejected/changes-requested revisions
remain recorded and cannot become effective. Creating a proposed revision or
alternative review does not create a booking. Historic approvals are not
revalidated against a former reviewer's CURRENT role on every Event update;
the later approval RPC checks authorization at decision time.

The generic owner-run fixtures simulate these structural transactions only;
they do not implement or assert authorization of unimplemented RPCs. Known
venue capacity, current Leader endorsement, live administrator eligibility,
capacity accounting and temporal operation rules remain later-phase checks.
No public API, existing RLS policy, frontend behavior, Auth account or existing
SQL function is changed. The local runner compares existing function code,
owners and execution grants plus policy definitions before/after Phase 1.
